// "Continue with Google": Navras collects a person's bills, statements, receipts, bookings and orders
// (read-only Gmail) and their main Google Calendar (read-only) itself, instead of a script inside
// their Google account. Google's own account picker handles people signed in to several accounts.
//
// • Scopes: gmail.readonly, calendar.readonly, openid, email. Navras cannot send, delete or change
//   anything in the person's Google account.
// • The refresh key Google issues is stored encrypted (AES-GCM, TOKEN_KEY secret) and only used here,
//   every few minutes, to look for new mail and calendar changes. Disconnect revokes it at Google.
// • Collected mail is sealed to the person's phone key and stored exactly like forwarded mail.

import { sha256Hex, randomToken } from './crypto';
import { senderKey } from './sender';

export interface GoogleEnv {
  ALIASES: KVNamespace;
  BLOBS: R2Bucket;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TOKEN_KEY?: string;
  MAX_MAIL_BYTES: string;
}

export const REDIRECT = 'https://relay.navras.org/v1/google/callback';
export const APP = 'https://navras.org';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.readonly'];
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly', CAL_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

// The same searches as the Gmail filter in the app (app/src/lib/filters.ts; a test keeps them equal).
const EXCL = '-subject:(OTP OR "one time password" OR "verification code" OR "security code" OR "login code" OR "sign-in" OR "password reset" OR "reset your password" OR "do not share")';
const NOT_BULK = ' -category:promotions -category:social -category:forums';
export const QUERIES = [
  `{statement invoice receipt "payment due" "amount due" "due date" renewal subscription "auto-debit" mandate premium EMI booking "e-ticket" itinerary PNR reservation "boarding pass" "tax invoice" "contract note" folio NAV "order confirmation" shipped dispatched shipment "out for delivery" delivered "on its way" "on the way" "order placed" order tracking arriving appointment "lab report" prescription bill} ${EXCL}${NOT_BULK}`,
  `has:attachment filename:pdf ${EXCL}${NOT_BULK}`,
  `{"out for delivery" delivered shipped dispatched shipment "on its way" "on the way" "order placed" "arriving today" "your order" "your package"} -subject:("sign-in" OR "sign in" OR password OR "verification code" OR "login code" OR "new device")${NOT_BULK}`
];
const ALWAYS = ' -in:sent -in:chats -in:spam -in:trash -from:me -to:navras.org';
// New connection: the last 14 days only. Then Gmail is checked every minute.
const BACKFILL_DAYS = 14, MAX_PER_RUN = 25, KEEP_IDS = 5000, EVERY_MIN = 1, CAL_EVERY_MIN = 15;
const CAL_PAST_DAYS = 1, CAL_AHEAD_DAYS = 120;

export interface Conn {
  alias: string; email: string; token: string /* encrypted refresh token */; scopes: string[];
  since: number; done: string[]; skipped?: number; lastRun?: number; lastCount?: number; error?: string; createdAt: string;
  calHash?: string; calSoon?: string; calAt?: number;
}

export const enabled = (env: GoogleEnv) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_KEY);

// ---------------------------------------------------------------- token encryption

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function tokenKey(env: GoogleEnv) { return crypto.subtle.importKey('raw', unb64(env.TOKEN_KEY!), 'AES-GCM', false, ['encrypt', 'decrypt']); }
export async function sealToken(env: GoogleEnv, t: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), new TextEncoder().encode(t)));
  return `${b64(iv)}.${b64(ct)}`;
}
async function openToken(env: GoogleEnv, s: string) {
  const [iv, ct] = s.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await tokenKey(env), unb64(ct)));
}

// ---------------------------------------------------------------- connect / disconnect

/** Step 1 (phone, authorised with its address token): a short-lived ticket, so no secret is in the URL. */
export async function newTicket(env: GoogleEnv, alias: string, hint?: string): Promise<string> {
  const t = randomToken().slice(0, 24);
  await env.ALIASES.put(`gtk:${t}`, JSON.stringify({ alias, hint: (hint ?? '').slice(0, 200) }), { expirationTtl: 900 });
  return `https://relay.navras.org/v1/google/start?t=${t}`;
}

/** Step 2: to Google's account picker (works with several signed-in accounts). */
export async function start(env: GoogleEnv, ticket: string): Promise<Response> {
  const tk = await env.ALIASES.get<{ alias: string; hint: string }>(`gtk:${ticket}`, 'json');
  if (!tk) return page('This link has expired', 'Open Navras and tap <b>Continue with Google</b> again.');
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'true', state: ticket
  });
  if (tk.hint) q.set('login_hint', tk.hint);
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, 302);
}

/** Step 3: Google sends the person back here. */
export async function callback(env: GoogleEnv, url: URL): Promise<Response> {
  const ticket = url.searchParams.get('state') ?? '';
  const tk = await env.ALIASES.get<{ alias: string; hint: string }>(`gtk:${ticket}`, 'json');
  if (!tk) return page('This link has expired', 'Open Navras and tap <b>Continue with Google</b> again.');
  await env.ALIASES.delete(`gtk:${ticket}`);
  if (url.searchParams.get('error')) return page('Not connected', 'Google access wasn’t allowed, so nothing was connected. You can try again from Navras at any time.', `${APP}/`);
  const code = url.searchParams.get('code');
  if (!code) return page('Not connected', 'Something went wrong. Please try again from Navras.');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: REDIRECT, grant_type: 'authorization_code' })
  });
  const j = await r.json<any>().catch(() => ({}));
  if (!r.ok || !j.refresh_token) return page('Not connected', 'Google didn’t complete the connection. Please try again from Navras.');
  const scopes = String(j.scope ?? '').split(' ');
  if (!scopes.includes(GMAIL_SCOPE)) { await revoke(j.refresh_token); return page('Gmail access is needed', 'Navras needs to see your bills and statements. Try again and leave <b>Gmail</b> ticked.'); }
  const email = emailOf(j.id_token) ?? tk.hint;
  const prev = await env.ALIASES.get<Conn>(`gconn:${tk.alias}`, 'json');
  if (prev?.token) await revoke(await openToken(env, prev.token).catch(() => '')).catch(() => {});
  // The same Gmail connected before from another Navras (a new phone, or this phone set up again):
  // mail moves to the new one (the old one can't open it any more), and a longer stretch of past
  // mail is read so the new Navras is rebuilt with what the old one had.
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  for (const a of idx) {
    if (a === tk.alias) continue;
    const o = await env.ALIASES.get<Conn>(`gconn:${a}`, 'json');
    if (!o || o.email.toLowerCase() !== email.toLowerCase()) continue;
    // Taken over only when nobody collects that inbox any more (its mail sits unread for hours):
    // someone else's Navras that also reads this Gmail keeps working.
    if (!(await inboxAbandoned(env, a, 2))) continue;
    await env.ALIASES.delete(`gconn:${a}`);       // its Google grant is the same one: not revoked
    await removeFromIndex(env, a);
  }
  const days = BACKFILL_DAYS;
  const conn: Conn = { alias: tk.alias, email, token: await sealToken(env, j.refresh_token), scopes, since: Math.floor(Date.now() / 1000) - days * 86400, done: prev?.email === email ? prev.done : [], createdAt: new Date().toISOString() };
  await env.ALIASES.put(`gconn:${tk.alias}`, JSON.stringify(conn));
  await addToIndex(env, tk.alias);
  const back = `${APP}/?gmail=connected&to=${encodeURIComponent(tk.alias + '@navras.org')}&account=${encodeURIComponent(email)}${scopes.includes(CAL_SCOPE) ? '&calendar=1' : ''}`;
  return page('Connected ✓', `<b>${esc(email)}</b> is connected. Your recent bills and statements arrive in Navras in a minute or two${scopes.includes(CAL_SCOPE) ? ', with your calendar' : ''}.`, back, true);
}

export async function status(env: GoogleEnv, alias: string) {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  return c ? { connected: !c.error, email: c.email, calendar: c.scopes.includes(CAL_SCOPE), lastRun: c.lastRun, error: c.error } : { connected: false };
}

/** The phone asks for recent mail again (after it forgot some as "read" so better readers can redo
 *  them). Mail it has already read is skipped on the phone; nothing is read twice there. */
export async function recollect(env: GoogleEnv, alias: string, days: number) {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  if (!c) return false;
  c.since = Math.min(c.since, Math.floor(Date.now() / 1000) - Math.max(1, Math.min(BACKFILL_DAYS, days)) * 86400);
  c.done = [];
  await env.ALIASES.put(`gconn:${alias}`, JSON.stringify(c));
  return true;
}

export async function disconnect(env: GoogleEnv, alias: string) {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  if (c) await revoke(await openToken(env, c.token).catch(() => '')).catch(() => {});
  await env.ALIASES.delete(`gconn:${alias}`);
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  await env.ALIASES.put('gconn:index', JSON.stringify(idx.filter(a => a !== alias)));
}

/** True when the inbox's oldest waiting mail is older than `hours`: its phone no longer collects it. */
export async function inboxAbandoned(env: GoogleEnv, alias: string, hours: number): Promise<boolean> {
  const l = await env.BLOBS.list({ prefix: `inbox/${alias}/`, limit: 1 });
  const o = l.objects[0];
  return !!o && Date.now() - o.uploaded.getTime() > hours * 3600e3;
}

async function removeFromIndex(env: GoogleEnv, alias: string) {
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  await env.ALIASES.put('gconn:index', JSON.stringify(idx.filter(a => a !== alias)));
}
async function addToIndex(env: GoogleEnv, alias: string) {
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  if (!idx.includes(alias)) await env.ALIASES.put('gconn:index', JSON.stringify([...idx, alias]));
}
async function revoke(token: string) { if (token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }); }
function emailOf(idToken?: string): string | undefined {
  try { return JSON.parse(atob(String(idToken).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email?.toLowerCase(); } catch { return undefined; }
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function page(title: string, body: string, back = `${APP}/`, auto = false): Response {
  return new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Navras</title>${auto ? `<meta http-equiv="refresh" content="2;url=${esc(back)}">` : ''}
<style>body{margin:0;font-family:-apple-system,system-ui,Segoe UI,Roboto,sans-serif;background:#F6F1EC;color:#191714;display:grid;place-items:center;min-height:100vh}.c{max-width:380px;margin:24px;background:#fff;border-radius:24px;padding:28px;box-shadow:0 18px 40px -30px rgba(60,40,20,.6)}h1{font-size:22px;margin:0 0 10px}p{font-size:15px;line-height:1.5;color:#4a433b}a{display:block;margin-top:18px;text-align:center;background:#191714;color:#fff;text-decoration:none;border-radius:14px;padding:13px;font-weight:700}</style></head>
<body><div class="c"><h1>${esc(title)}</h1><p>${body}</p><a href="${esc(back)}">Back to Navras</a></div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// ---------------------------------------------------------------- collecting (cron)

async function accessToken(env: GoogleEnv, c: Conn): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, refresh_token: await openToken(env, c.token), grant_type: 'refresh_token' })
  });
  const j = await r.json<any>().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `token ${r.status}`), { revoked: j.error === 'invalid_grant' });
  return j.access_token;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
const slot = (alias: string, every: number) => { let h = 0; for (const ch of alias) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) % every; };

/** Every minute: each connected address is looked at every 5 minutes (spread over the minutes). */
export async function collectAll(env: GoogleEnv, now: number, deliver: (alias: string, raw: Uint8Array, quiet: boolean) => Promise<boolean>) {
  if (!enabled(env)) return;
  const minute = Math.floor(now / 60000);
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  for (const alias of idx) {
    if ((minute + slot(alias, EVERY_MIN)) % EVERY_MIN !== 0) continue;
    const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
    if (!c || c.error === 'revoked') continue;
    // Its phone hasn't collected anything for 3 days: pause (nothing is lost — Gmail still has it, and
    // collection resumes from the same point once the phone collects again).
    if (await inboxAbandoned(env, alias, 72)) continue;
    try {
      const at = await accessToken(env, c);
      c.lastCount = await collectMail(env, c, at, deliver, () => env.ALIASES.put(`gconn:${alias}`, JSON.stringify(c)));
      if (c.scopes.includes(CAL_SCOPE) && (!c.calAt || now - c.calAt >= CAL_EVERY_MIN * 60000)) await collectCalendar(c, at, now, deliver).catch(() => {});
      c.error = undefined;
    } catch (e: any) {
      c.error = e?.revoked ? 'revoked' : String(e?.message ?? e).slice(0, 120);
    }
    c.lastRun = now;
    await env.ALIASES.put(`gconn:${alias}`, JSON.stringify(c));
  }
}

// Per run: at most this much mail by size, and no single mail above the cap (a run that ran out of
// memory or time on a huge mail used to die before saving, then re-sent the same mail forever).
const MAIL_CAP = 10_000_000, RUN_BUDGET = 16_000_000;

async function collectMail(env: GoogleEnv, c: Conn, at: string, deliver: (alias: string, raw: Uint8Array, quiet: boolean) => Promise<boolean>, save: () => Promise<unknown>): Promise<number> {
  const h = { authorization: `Bearer ${at}` };
  const seen = new Set(c.done);
  const ids: string[] = [];
  const startedAt = Math.floor(Date.now() / 1000);
  let truncated = false;
  for (const q of QUERIES) {
    let page: string | undefined;
    do {
      const u = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
      u.searchParams.set('q', `${q}${ALWAYS} after:${c.since - 3600}`);
      u.searchParams.set('maxResults', '100');
      if (page) u.searchParams.set('pageToken', page);
      const r = await fetch(u, { headers: h });
      if (!r.ok) throw new Error(`gmail list ${r.status}`);
      const j = await r.json<any>();
      for (const m of j.messages ?? []) if (!seen.has(m.id) && !ids.includes(m.id)) ids.push(m.id);
      page = j.nextPageToken;
    } while (page && ids.length < 300);
    if (page) truncated = true;          // more older mail than listed: don't move the start date past it
  }
  ids.reverse();       // oldest first, so a long catch-up arrives in order across runs
  let sent = 0, finished = true, bytes = 0;
  for (const id of ids) {
    if (sent >= MAX_PER_RUN) { finished = false; break; }
    // Size first (cheap): too big is skipped for good; too big for what's left of this run waits for the next.
    const meta = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=minimal&fields=sizeEstimate`, { headers: h });
    if (meta.status === 404) { c.done.push(id); continue; }
    if (!meta.ok) { finished = false; break; }
    const size = Number((await meta.json<any>()).sizeEstimate ?? 0);
    if (size > Math.min(MAIL_CAP, Number(env.MAX_MAIL_BYTES))) { c.done.push(id); c.skipped = (c.skipped ?? 0) + 1; await save(); continue; }
    if (sent > 0 && bytes + size > RUN_BUDGET) { finished = false; break; }
    bytes += size;
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=raw`, { headers: h });
    // Marked done only once it is safely in the phone's inbox (or Gmail says it no longer exists).
    // Anything else (Gmail busy, storage full) stops this run and is tried again next time.
    if (r.status === 404) { c.done.push(id); continue; }
    if (!r.ok) { finished = false; break; }
    const raw = b64url((await r.json<any>()).raw ?? '');
    if (raw.length && raw.length <= Number(env.MAX_MAIL_BYTES)) {
      if (!(await deliver(c.alias, raw, false))) { finished = false; break; }
      sent++;
    }
    c.done.push(id);
    c.done = c.done.slice(-KEEP_IDS);
    await save();          // progress kept mail by mail: a run cut short never re-sends what it delivered
  }
  c.done = c.done.slice(-KEEP_IDS);
  if (finished && !truncated) c.since = startedAt - 600;
  return sent;
}

// ---------------------------------------------------------------- calendar

async function collectCalendar(c: Conn, at: string, now: number, deliver: (alias: string, raw: Uint8Array, quiet: boolean) => Promise<boolean>) {
  const from = new Date(now - CAL_PAST_DAYS * 864e5), until = new Date(now + CAL_AHEAD_DAYS * 864e5);
  let items: any[] = [], page: string | undefined, j: any;
  do {
    const u = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    for (const [k, v] of Object.entries({ timeMin: from.toISOString(), timeMax: until.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' })) u.searchParams.set(k, v);
    if (page) u.searchParams.set('pageToken', page);
    const r = await fetch(u, { headers: { authorization: `Bearer ${at}` } });
    if (!r.ok) throw new Error(`calendar ${r.status}`);
    j = await r.json<any>();
    items = items.concat(j.items ?? []);
    page = j.nextPageToken;
  } while (page && items.length < 400);
  c.calAt = now;
  const defaults = (j?.defaultReminders ?? []).filter((r: any) => r.method === 'popup');
  const ics = calendarIcs(items, from.toISOString().slice(0, 10), until.toISOString().slice(0, 10), defaults.length ? defaults[0].minutes : null);
  const hash = await sha256Hex(ics);
  if (hash === c.calHash) return;
  // Ping the phone only when something in the next 36 hours is new or changed.
  const soon = items.filter(e => { const s = Date.parse(e.start?.dateTime ?? e.start?.date ?? ''); return s && s - now < 36 * 3600e3; }).map(e => `${e.id}/${e.updated}/${e.status}`).join('|');
  const quiet = !!c.calHash && soon === c.calSoon;
  if (!(await deliver(c.alias, new TextEncoder().encode(calendarMail(c.email, `${c.alias}@navras.org`, ics, hash)), quiet))) return;   // retried next run
  c.calHash = hash; c.calSoon = soon;
}

const icsText = (s: unknown) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsUtc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Calendar API events → one .ics with the window it covers (same format as the Gmail script). */
export function calendarIcs(items: any[], fromDay: string, toDay: string, defaultMins: number | null): string {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Navras//Google//EN', 'METHOD:PUBLISH', `X-NAVRAS-SYNC:${fromDay}/${toDay}`, 'X-NAVRAS-ORIGIN:google'];
  for (const e of items) {
    if (!e || e.status === 'cancelled' || e.eventType === 'workingLocation') continue;
    const self = (e.attendees ?? []).find((a: any) => a.self);
    if (self?.responseStatus === 'declined') continue;
    out.push('BEGIN:VEVENT', `UID:${e.iCalUID ?? e.id}`, `X-NAVRAS-KEY:${e.id}`, `SUMMARY:${icsText(e.summary ?? '(No title)')}`);
    if (e.start?.date) { out.push(`DTSTART;VALUE=DATE:${e.start.date.replace(/-/g, '')}`); if (e.end?.date) out.push(`DTEND;VALUE=DATE:${e.end.date.replace(/-/g, '')}`); }
    else if (e.start?.dateTime) { out.push(`DTSTART:${icsUtc(e.start.dateTime)}`); if (e.end?.dateTime) out.push(`DTEND:${icsUtc(e.end.dateTime)}`); }
    if (e.location) out.push(`LOCATION:${icsText(e.location)}`);
    if (e.description) out.push(`DESCRIPTION:${icsText(String(e.description).replace(/<[^>]+>/g, ' ').slice(0, 1500))}`);
    const video = e.hangoutLink ?? (e.conferenceData?.entryPoints ?? []).find((p: any) => p.entryPointType === 'video')?.uri;
    if (video) out.push(`URL:${video}`);
    if (e.organizer && !e.organizer.self) out.push(`ORGANIZER;CN=${icsText(e.organizer.displayName ?? e.organizer.email)}:mailto:${e.organizer.email}`);
    out.push(`X-NAVRAS-RESPONSE:${self ? self.responseStatus : 'accepted'}`);
    if (e.eventType && e.eventType !== 'default') out.push(`X-NAVRAS-TYPE:${e.eventType}`);
    out.push(`STATUS:${e.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED'}`);
    const rem = e.reminders ?? {};
    const popup = rem.useDefault ? defaultMins : (rem.overrides ?? []).find((r: any) => r.method === 'popup')?.minutes;
    if (popup != null) out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-PT${popup}M`, 'END:VALARM');
    out.push('END:VEVENT');
  }
  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

/** The calendar file as a mail from the person's own address (the phone only accepts a calendar
 *  sync that comes from an address it has linked). */
export function calendarMail(from: string, to: string, ics: string, hash: string): string {
  const b = `navras-cal-${hash.slice(0, 12)}`;
  const body = btoa(unescape(encodeURIComponent(ics))).match(/.{1,76}/g) ?? [];
  return [`From: ${from}`, `To: ${to}`, 'Subject: Navras calendar sync', `Message-ID: <cal-${hash.slice(0, 24)}@navras.org>`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'X-Navras-Connect: calendar',
    `Content-Type: multipart/mixed; boundary="${b}"`, '', `--${b}`, 'Content-Type: text/plain; charset=UTF-8', '', 'Your Google Calendar for Navras (read-only).', `--${b}`,
    'Content-Type: text/calendar; charset=UTF-8; method=PUBLISH; name="navras-calendar.ics"', 'Content-Disposition: attachment; filename="navras-calendar.ics"', 'Content-Transfer-Encoding: base64', '', body.join('\r\n'), `--${b}--`, ''].join('\r\n');
}

/** Who the mail is from (for the "ignored sender" ping check), read from the raw headers. */
export function fromOf(raw: Uint8Array): string | undefined {
  const head = new TextDecoder().decode(raw.slice(0, 20000)).split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
  return senderKey(head.match(/^from:\s*(.*)$/im)?.[1]);
}
