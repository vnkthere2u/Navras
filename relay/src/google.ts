// "Continue with Google": the person's phone reads their Gmail and main Google Calendar itself
// (read-only), with a short-lived pass this relay hands it. Mail never passes through or waits here.
//
// • Scopes: gmail.readonly, calendar.readonly, openid, email. Nothing can be sent, deleted or changed.
// • The refresh key Google issues is stored encrypted (AES-GCM, TOKEN_KEY secret). It is used only to
//   mint a pass for the phone (about an hour, cached encrypted) and, a few times an hour, to see whether
//   new mail arrived so the phone can be told ("new email"). Disconnect revokes it at Google.
//
// Built for Cloudflare's free plan: each run stays far below 50 outside requests, and nothing writes
// to KV more than on connect / disconnect (KV allows 1,000 writes a day).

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

const NOTIFY_PER_RUN = 5;              // Gmail accounts looked at per minute for the "new email" alert

export interface Conn {
  alias: string; email: string; token: string /* encrypted refresh token */; scopes: string[]; error?: string; createdAt: string;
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
  // the old connection is dropped once that Navras no longer uses it.
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  for (const a of idx) {
    if (a === tk.alias) continue;
    const o = await env.ALIASES.get<Conn>(`gconn:${a}`, 'json');
    if (!o || o.email.toLowerCase() !== email.toLowerCase()) continue;
    // Only when that Navras hasn't asked for a pass for 6 hours: someone else's Navras that also reads
    // this Gmail keeps working.
    if (!(await unused(env, a, 6))) continue;
    await env.ALIASES.delete(`gconn:${a}`);       // its Google grant is the same one: not revoked
    await removeFromIndex(env, a);
  }
  const conn: Conn = { alias: tk.alias, email, token: await sealToken(env, j.refresh_token), scopes, createdAt: new Date().toISOString() };
  await env.BLOBS.delete(`gtok/${tk.alias}`).catch(() => {});
  await env.ALIASES.put(`gconn:${tk.alias}`, JSON.stringify(conn));
  await addToIndex(env, tk.alias);
  const back = `${APP}/?gmail=connected&to=${encodeURIComponent(tk.alias + '@navras.org')}&account=${encodeURIComponent(email)}${scopes.includes(CAL_SCOPE) ? '&calendar=1' : ''}`;
  return page('Connected ✓', `<b>${esc(email)}</b> is connected. You can close this page and go back to the Navras app: your recent bills and statements come in there${scopes.includes(CAL_SCOPE) ? ', with your calendar' : ''}.`, back, true);
}

export async function status(env: GoogleEnv, alias: string) {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  return c ? { connected: !c.error, email: c.email, calendar: c.scopes.includes(CAL_SCOPE), error: c.error } : { connected: false };
}

export async function disconnect(env: GoogleEnv, alias: string) {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  if (c) await revoke(await openToken(env, c.token).catch(() => '')).catch(() => {});
  await env.ALIASES.delete(`gconn:${alias}`);
  await env.BLOBS.delete([`gtok/${alias}`, `gnote/${alias}`, `guse/${alias}`]).catch(() => {});
  await removeFromIndex(env, alias);
}

/** True when no pass was asked for this address for `hours` (its Navras is gone). */
async function unused(env: GoogleEnv, alias: string, hours: number): Promise<boolean> {
  const o = await env.BLOBS.head(`guse/${alias}`);
  return !o || Date.now() - o.uploaded.getTime() > hours * 3600e3;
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

function page(title: string, body: string, back = `${APP}/`, done = false): Response {
  // Done: this window was opened by the app for Google's sign-in. It closes itself, so the person is
  // back in the app (which sees the connection). It never loads the app inside this browser window
  // (on a phone that is a separate browser without the person's Navras: it looked like "not linked").
  const close = done ? `<script>setTimeout(function(){try{window.close()}catch(e){}},1500)</script>` : '';
  return new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Navras</title>${close}
<style>body{margin:0;font-family:-apple-system,system-ui,Segoe UI,Roboto,sans-serif;background:#F6F1EC;color:#191714;display:grid;place-items:center;min-height:100vh}.c{max-width:380px;margin:24px;background:#fff;border-radius:24px;padding:28px;box-shadow:0 18px 40px -30px rgba(60,40,20,.6)}h1{font-size:22px;margin:0 0 10px}p{font-size:15px;line-height:1.5;color:#4a433b}a{display:block;margin-top:18px;text-align:center;background:#191714;color:#fff;text-decoration:none;border-radius:14px;padding:13px;font-weight:700}</style></head>
<body><div class="c"><h1>${esc(title)}</h1><p>${body}</p><a href="${esc(back)}">Back to Navras</a></div></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// ---------------------------------------------------------------- passes for the phone

interface Cached { t: string /* encrypted access token */; exp: number }

async function refresh(env: GoogleEnv, c: Conn): Promise<{ token: string; exp: number }> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, refresh_token: await openToken(env, c.token), grant_type: 'refresh_token' })
  });
  const j = await r.json<any>().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `token ${r.status}`), { revoked: j.error === 'invalid_grant' });
  return { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
}

/** A current access token for this address: the cached one (encrypted in R2) or a fresh one. */
async function access(env: GoogleEnv, alias: string, conn?: Conn): Promise<{ token: string; exp: number; conn?: Conn }> {
  const o = await env.BLOBS.get(`gtok/${alias}`);
  const cached = o ? await o.json<Cached>().catch(() => undefined) : undefined;
  if (cached && cached.exp - Date.now() > 5 * 60e3) return { token: await openToken(env, cached.t), exp: cached.exp, conn };
  const c = conn ?? (await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json')) ?? undefined;
  if (!c) throw Object.assign(new Error('not_connected'), { status: 404 });
  try {
    const fresh = await refresh(env, c);
    await env.BLOBS.put(`gtok/${alias}`, JSON.stringify({ t: await sealToken(env, fresh.token), exp: fresh.exp } satisfies Cached));
    if (c.error) { c.error = undefined; await env.ALIASES.put(`gconn:${alias}`, JSON.stringify(c)); }
    return { ...fresh, conn: c };
  } catch (e: any) {
    if (e?.revoked && c.error !== 'revoked') { c.error = 'revoked'; await env.ALIASES.put(`gconn:${alias}`, JSON.stringify(c)); }
    throw e;
  }
}

/** POST /v1/google/token/:alias — a read-only pass for the phone that owns this address. */
export async function pass(env: GoogleEnv, alias: string): Promise<Response> {
  const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
  if (!c) return Response.json({ error: 'not_connected' }, { status: 404 });
  if (c.error === 'revoked') return Response.json({ error: 'revoked' }, { status: 401 });
  try {
    const a = await access(env, alias, c);
    // "This Navras is in use" (see unused()), noted at most hourly.
    const used = await env.BLOBS.head(`guse/${alias}`);
    if (!used || Date.now() - used.uploaded.getTime() > 86400e3) await env.BLOBS.put(`guse/${alias}`, '1');   // daily is enough (unused connections are swept after 30 days)
    return Response.json({ access_token: a.token, expires_at: a.exp, email: c.email, calendar: c.scopes.includes(CAL_SCOPE) });
  } catch (e: any) {
    return Response.json({ error: e?.revoked ? 'revoked' : 'google_unavailable' }, { status: e?.revoked ? 401 : 503 });
  }
}

// ---------------------------------------------------------------- "new email" alerts (cron, every minute)

const NOISE_LABEL = /^(CATEGORY_PROMOTIONS|CATEGORY_SOCIAL|CATEGORY_FORUMS|SPAM|SENT|CHAT|TRASH|DRAFT)$/;

/** A few connected Gmail accounts per minute, in turn: has anything arrived since last time? Then the
 *  phone is told, so Navras reads it as soon as it is opened. Mail itself is not fetched here. */
export async function checkNewMail(env: GoogleEnv, now: number, ping: (alias: string) => Promise<unknown>, budget = 40) {
  if (!enabled(env)) return;
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  if (!idx.length) return;
  const minute = Math.floor(now / 60000);
  const start = (minute * NOTIFY_PER_RUN) % idx.length;
  // About 9 outside requests per account at most (state, pass, Gmail, alert): as many as the budget allows.
  const pick = Array.from({ length: Math.min(NOTIFY_PER_RUN, idx.length, Math.floor(budget / 9)) }, (_, i) => idx[(start + i) % idx.length]);
  for (const alias of pick) {
    try {
      const st = await env.BLOBS.get(`gnote/${alias}`);
      const last = st ? (await st.json<{ h?: string }>().catch(() => ({} as { h?: string }))).h : undefined;
      const { token } = await access(env, alias);
      const h = { authorization: `Bearer ${token}` };
      let next: string | undefined, fresh = false;
      if (last) {
        const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/history?startHistoryId=${last}&historyTypes=messageAdded&labelId=INBOX&maxResults=50`, { headers: h });
        if (r.ok) {
          const j = await r.json<any>();
          next = j.historyId;
          fresh = (j.history ?? []).some((x: any) => (x.messagesAdded ?? []).some((m: any) => !(m.message?.labelIds ?? []).some((l: string) => NOISE_LABEL.test(l))));
        }
      }
      if (!next) {
        const p = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: h });
        if (p.ok) next = (await p.json<any>()).historyId;
      }
      if (fresh) await ping(alias);
      if (next && next !== last) await env.BLOBS.put(`gnote/${alias}`, JSON.stringify({ h: next }));
    } catch { /* this one next round */ }
  }
}

/** Hourly, a few at a time: a Gmail connection whose Navras has not asked for a pass in 30 days (the app
 *  was deleted without "Erase") is disconnected and revoked at Google: nothing is kept for nobody. */
export async function sweepUnused(env: GoogleEnv, now: number) {
  if (!enabled(env)) return;
  const idx = (await env.ALIASES.get<string[]>('gconn:index', 'json')) ?? [];
  const hour = Math.floor(now / 3600e3);
  for (let i = 0; i < Math.min(4, idx.length); i++) {
    const alias = idx[(hour * 4 + i) % idx.length];
    const c = await env.ALIASES.get<Conn>(`gconn:${alias}`, 'json');
    if (c && Date.now() - Date.parse(c.createdAt) > 30 * 864e5 && (await unused(env, alias, 30 * 24))) await disconnect(env, alias).catch(() => {});
  }
}
