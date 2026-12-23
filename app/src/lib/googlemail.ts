// This phone reads Gmail and Google Calendar itself (read-only), with a short-lived pass from the relay.
// Mail never passes through or waits on a server; the relay only holds the encrypted Google refresh key.
import { gmailQuery, gmailPdfQuery, gmailOrdersQuery } from './filters';

const ALWAYS = ' -in:sent -in:chats -in:spam -in:trash -from:me -to:navras.org';
// Mail you send to yourself (a ticket or bill forwarded from this same Gmail) is a request to file it:
// read whatever it is. Your mail to other people is never read.
const TO_SELF = 'from:me to:me -in:chats -in:spam -in:trash';
export const BACKFILL_DAYS = 7;          // a new connection reads the last week; after that only new mail
/** Bumped whenever the searches change: the phone then looks back over the start window once more. */
export const QUERY_V = 2;
const MAX_MAIL = 20_000_000;
export const QUERIES = () => [gmailQuery(), gmailPdfQuery(), gmailOrdersQuery()];

export interface GooglePass { access_token: string; expires_at: number; email: string; calendar: boolean }
const passes = new Map<string, GooglePass>();

/** A read-only Google pass for this inbox (about an hour), from the relay. Kept in memory only. */
export async function googlePass(relay: string, alias: string, token: string): Promise<GooglePass> {
  const local = alias.split('@')[0].toLowerCase();
  const have = passes.get(local);
  if (have && have.expires_at - Date.now() > 120e3) return have;
  const r = await fetch(`${relay.replace(/\/$/, '')}/v1/google/token/${encodeURIComponent(local)}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({})) as any;
  if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error ?? `Google pass ${r.status}`), { revoked: j.error === 'revoked' || j.error === 'not_connected' });
  passes.set(local, j);
  return j;
}

/** A step of reading Gmail, reported to the relay (counts and status codes only: never mail content). */
export function diag(relay: string, alias: string, token: string, step: string, status = 0, n = 0, note = '') {
  fetch(`${relay.replace(/\/$/, '')}/v1/diag/mail/${encodeURIComponent(alias.split('@')[0].toLowerCase())}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ step, status, n, note }) }).catch(() => {});
}
export class GmailError extends Error { constructor(public step: string, public status: number) { super(`Gmail ${step} ${status}`); } }

const api = (at: string, path: string) => fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { authorization: `Bearer ${at}` } });

/** Message ids to read since `since` (seconds), oldest first, minus those already read. */
export async function listNew(at: string, since: number, done: Set<string>): Promise<{ ids: string[]; complete: boolean }> {
  const ids: string[] = [];
  let complete = true;
  for (const q of [...QUERIES().map(x => `${x}${ALWAYS}`), TO_SELF]) {
    let page: string | undefined;
    do {
      // Mail you send yourself is rare: it is always looked for over the whole start window, so a forward
      // that arrived while the look-back was elsewhere is never missed (already-read ids are skipped).
      const from = q === TO_SELF ? Math.min(since, Math.floor(Date.now() / 1000) - BACKFILL_DAYS * 86400) : since;
      const u = new URLSearchParams({ q: `${q} after:${from - 3600}`, maxResults: '100' });
      if (page) u.set('pageToken', page);
      const r = await api(at, `messages?${u}`);
      if (!r.ok) throw new GmailError('list', r.status);
      const j = await r.json() as any;
      for (const m of j.messages ?? []) if (!done.has(m.id) && !ids.includes(m.id)) ids.push(m.id);
      page = j.nextPageToken;
    } while (page && ids.length < 500);
    if (page) complete = false;
  }
  return { ids: ids.reverse(), complete };
}

const b64url = (s: string) => { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/** One mail as it was sent (null: gone, or too big to read). */
/** Message ids for one search (a one-time re-read), newest first, at most 100. */
export async function listQuery(at: string, q: string, days: number): Promise<string[]> {
  const after = Math.floor(Date.now() / 1000) - days * 86400;
  const r = await api(at, `messages?${new URLSearchParams({ q: `${q} after:${after} -in:spam -in:trash`, maxResults: '100' })}`);
  if (!r.ok) throw new GmailError('list', r.status);
  return ((await r.json() as any).messages ?? []).map((m: any) => m.id);
}

/** A mail's Message-ID header only (a few hundred bytes), to skip mail already read before downloading it. */
export async function messageIdOf(at: string, id: string): Promise<string | undefined> {
  const r = await api(at, `messages/${id}?format=metadata&metadataHeaders=Message-ID&fields=payload/headers`);
  if (!r.ok) return undefined;
  const h = ((await r.json() as any).payload?.headers ?? []).find((x: any) => /^message-id$/i.test(x.name));
  return h?.value ? String(h.value).toLowerCase() : undefined;
}

export async function fetchRaw(at: string, id: string): Promise<Uint8Array | null> {
  const meta = await api(at, `messages/${id}?format=minimal&fields=sizeEstimate`);
  if (meta.status === 404) return null;
  if (!meta.ok) throw new GmailError('size', meta.status);
  if (Number((await meta.json() as any).sizeEstimate ?? 0) > MAX_MAIL) return null;
  const r = await api(at, `messages/${id}?format=raw`);
  if (r.status === 404) return null;
  if (!r.ok) throw new GmailError('fetch', r.status);
  return b64url((await r.json() as any).raw ?? '');
}

const CAL_PAST_DAYS = 1, CAL_AHEAD_DAYS = 120;
/** Every calendar the person has switched on in Google Calendar (their own, family, shared, holidays,
 *  birthdays…) for the coming months, as the calendar mail the app already reads. */
export async function calendarRaw(at: string, email: string, alias: string): Promise<{ raw: Uint8Array; hash: string; events: number; calendars: number }> {
  const now = Date.now();
  const from = new Date(now - CAL_PAST_DAYS * 864e5), until = new Date(now + CAL_AHEAD_DAYS * 864e5);
  const h = { authorization: `Bearer ${at}` };
  const lr = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=50', { headers: h });
  if (!lr.ok) throw new GmailError('calendars', lr.status);
  const cals = ((await lr.json() as any).items ?? []).filter((c: any) => c.selected !== false && !c.hidden && !c.deleted).slice(0, 12);
  if (!cals.length) cals.push({ id: 'primary', primary: true });
  let items: any[] = [];
  let defaultMins: number | null = null;
  const seen = new Set<string>();
  for (const c of cals) {
    let page: string | undefined, j: any;
    do {
      const u = new URLSearchParams({ timeMin: from.toISOString(), timeMax: until.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
      if (page) u.set('pageToken', page);
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${u}`, { headers: h });
      if (!r.ok) { if (c.primary) throw new GmailError('calendar', r.status); break; }   // one shared calendar failing never stops the rest
      j = await r.json();
      for (const e of j.items ?? []) {
        // The same meeting in two calendars (yours and a shared one) is one event.
        const k = `${e.iCalUID ?? e.id}|${e.start?.dateTime ?? e.start?.date}`;
        if (seen.has(k)) continue;
        seen.add(k); items.push(e);
      }
      page = j.nextPageToken;
    } while (page && items.length < 800);
    if (c.primary && defaultMins == null) defaultMins = (c.defaultReminders ?? j?.defaultReminders ?? []).find((r: any) => r.method === 'popup')?.minutes ?? null;
  }
  const defaults = defaultMins != null ? [{ minutes: defaultMins }] : [];
  const ics = calendarIcs(items, from.toISOString().slice(0, 10), until.toISOString().slice(0, 10), defaults.length ? defaults[0].minutes : null);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ics)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { raw: new TextEncoder().encode(calendarMail(email, alias.includes('@') ? alias : `${alias}@navras.org`, ics, hash)), hash, events: items.length, calendars: cals.length };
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
    // Which repeating event an occurrence belongs to, and when it was made / last changed in Google
    // (so an old event entering the window isn't announced as new).
    if (e.recurringEventId) out.push(`X-NAVRAS-SERIES:${e.recurringEventId}`);
    if (e.created) out.push(`X-NAVRAS-CREATED:${e.created}`);
    if (e.updated) out.push(`X-NAVRAS-UPDATED:${e.updated}`);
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

