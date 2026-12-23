// Calendar events: meeting invites (.ics in an email or shared file) and the read-only Google Calendar
// sync sent by Navras Connect. Everything is read here, on the phone.
//
// • Times are kept as UTC instants and shown in the phone's own time zone, like Google Calendar does.
//   Invites from Outlook name Windows time zones ("GMT Standard Time") and carry their rules in a
//   VTIMEZONE block; both are understood.
// • One event per UID (+ RECURRENCE-ID for a changed single occurrence). A later SEQUENCE wins;
//   METHOD:CANCEL removes it. The same meeting from Google and from an invite email is kept once.
// • Birthdays and anniversaries go to People instead of the calendar.
import type { CalEvent, Person, SourceRef, VaultData } from './types';
import { birthdayName } from './ingest/ics';
import { randomId } from './crypto';

export interface IcsDraft {
  uid: string;
  recurrenceId?: string;      // UTC instant (or date) of the occurrence this one replaces
  key?: string;               // X-NAVRAS-KEY: Google's own id for this occurrence
  title: string;
  start: string;              // ISO UTC instant, or YYYY-MM-DD for all-day
  end?: string;
  allDay: boolean;
  location?: string;
  description?: string;
  link?: string;
  organizer?: string;
  attendees: { email: string; status?: string }[];
  response?: CalEvent['response'];
  status: CalEvent['status'];
  seq: number;
  alarmMins?: number;
  rrule?: string;
  exdates: string[];
  kind?: string;              // X-NAVRAS-TYPE (Google eventType: birthday, outOfOffice…)
  series?: string;            // X-NAVRAS-SERIES: the repeating event this occurrence belongs to
  created?: string;           // X-NAVRAS-CREATED / UPDATED: when it was made / last changed in Google
  updated?: string;
}
export interface ParsedCalendar { method?: string; sync?: { from: string; to: string; origin: string }; events: IcsDraft[] }

// ---------------------------------------------------------------- reading .ics

interface Prop { name: string; params: Record<string, string>; value: string }

function parseLine(line: string): Prop | null {
  // NAME;PARAM=a;PARAM="quoted:with:colons":value
  let i = 0, inQ = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ':' && !inQ) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i), value = line.slice(i + 1);
  const parts: string[] = [];
  let cur = ''; inQ = false;
  for (const c of head) {
    if (c === '"') inQ = !inQ;
    if (c === ';' && !inQ) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
  return { name: parts[0].toUpperCase(), params, value };
}

const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** Windows zone names used by Outlook/Exchange, to IANA. */
const WINDOWS_TZ: Record<string, string> = {
  'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'UTC': 'UTC', 'Coordinated Universal Time': 'UTC',
  'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'Arabic Standard Time': 'Asia/Baghdad',
  'India Standard Time': 'Asia/Kolkata', 'Singapore Standard Time': 'Asia/Singapore', 'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest', 'E. Europe Standard Time': 'Europe/Chisinau', 'GTB Standard Time': 'Europe/Bucharest',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles', 'AUS Eastern Standard Time': 'Australia/Sydney', 'Pakistan Standard Time': 'Asia/Karachi',
  'Nepal Standard Time': 'Asia/Kathmandu', 'Bangladesh Standard Time': 'Asia/Dhaka', 'Sri Lanka Standard Time': 'Asia/Colombo',
  'Egypt Standard Time': 'Africa/Cairo', 'South Africa Standard Time': 'Africa/Johannesburg', 'Russian Standard Time': 'Europe/Moscow',
  'Turkey Standard Time': 'Europe/Istanbul', 'Israel Standard Time': 'Asia/Jerusalem', 'Iran Standard Time': 'Asia/Tehran',
  'Afghanistan Standard Time': 'Asia/Kabul', 'West Asia Standard Time': 'Asia/Tashkent', 'SE Asia Standard Time': 'Asia/Bangkok',
  'Korea Standard Time': 'Asia/Seoul', 'New Zealand Standard Time': 'Pacific/Auckland', 'Hawaiian Standard Time': 'Pacific/Honolulu'
};

/** Offset (minutes east of UTC) of an IANA zone at a UTC instant. */
function ianaOffset(zone: string, utcMs: number): number | undefined {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return Math.round((asUtc - utcMs) / 60000);
  } catch { return undefined; }
}

interface TzRule { offsetTo: number; dtstart: string; rrule?: string }
const offsetMins = (s: string) => { const m = s.match(/^([+-])(\d{2})(\d{2})/); return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0; };
const WEEKDAY: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/** Local wall-clock (as a UTC-based number) when a VTIMEZONE rule starts in `year`. */
function onset(rule: TzRule, year: number): number | undefined {
  const t = rule.dtstart.match(/T(\d{2})(\d{2})(\d{2})/);
  const hh = t ? +t[1] : 0, mm = t ? +t[2] : 0;
  if (!rule.rrule) {
    const d = rule.dtstart.match(/^(\d{4})(\d{2})(\d{2})/);
    return d ? Date.UTC(+d[1], +d[2] - 1, +d[3], hh, mm) : undefined;
  }
  const month = Number(rule.rrule.match(/BYMONTH=(\d+)/)?.[1]);
  const by = rule.rrule.match(/BYDAY=(-?\d)?([A-Z]{2})/);
  if (!month || !by) return undefined;
  const n = Number(by[1] ?? 1), wd = WEEKDAY[by[2]];
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const day = 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
    return Date.UTC(year, month - 1, day, hh, mm);
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastWd = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay();
  const day = lastDay - ((lastWd - wd + 7) % 7) + (n + 1) * 7;
  return Date.UTC(year, month - 1, day, hh, mm);
}

function vtzOffset(rules: TzRule[], wall: number): number | undefined {
  const y = new Date(wall).getUTCFullYear();
  let best: { at: number; off: number } | undefined;
  for (const r of rules) for (const yy of [y - 1, y]) {
    const at = onset(r, yy);
    if (at != null && at <= wall && (!best || at > best.at)) best = { at, off: r.offsetTo };
  }
  return best?.off ?? rules[0]?.offsetTo;
}

/** A DTSTART/DTEND value to an ISO UTC instant (or YYYY-MM-DD for a date). */
function toInstant(p: Prop, zones: Record<string, TzRule[]>): { iso: string; allDay: boolean } | undefined {
  const v = p.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return undefined;
  if (!m[4] || p.params.VALUE === 'DATE') return { iso: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  if (m[7]) return { iso: new Date(wall).toISOString(), allDay: false };
  const tzid = p.params.TZID?.replace(/^\/+/, '');
  let off: number | undefined;
  if (tzid && zones[tzid]?.length) off = vtzOffset(zones[tzid], wall);
  const iana = tzid ? (tzid.includes('/') || tzid === 'UTC' ? tzid : WINDOWS_TZ[tzid]) : undefined;
  if (off == null && iana) {
    // The zone's offset at that wall time (two passes settle around DST changes).
    let guess = ianaOffset(iana, wall) ?? 0;
    guess = ianaOffset(iana, wall - guess * 60000) ?? guess;
    off = guess;
  }
  if (off == null) {
    // Floating time: the phone's own zone.
    const local = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
    return { iso: local.toISOString(), allDay: false };
  }
  return { iso: new Date(wall - off * 60000).toISOString(), allDay: false };
}

const durationMs = (d: string) => {
  const m = d.match(/^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  return ((+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 86400 + +(m[3] ?? 0) * 3600 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0)) * 1000;
};

const LINK = /https?:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|zoom\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|gotomeeting\.com|meet\.jit\.si|chime\.aws)\/[^\s<>"')\]]+/i;
const email = (v?: string) => v?.replace(/^mailto:/i, '').trim().toLowerCase();

export function parseCalendar(text: string): ParsedCalendar {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: ParsedCalendar = { events: [] };
  const zones: Record<string, TzRule[]> = {};
  // First pass: time zones (they can come after the events that use them).
  let tz: string | undefined, rule: Partial<TzRule> | undefined;
  for (const l of lines) {
    const p = parseLine(l);
    if (!p) continue;
    if (p.name === 'BEGIN' && p.value === 'VTIMEZONE') tz = '';
    else if (p.name === 'END' && p.value === 'VTIMEZONE') tz = undefined;
    else if (tz !== undefined) {
      if (p.name === 'TZID') { tz = p.value.replace(/^\/+/, ''); zones[tz] = []; }
      else if (p.name === 'BEGIN' && (p.value === 'STANDARD' || p.value === 'DAYLIGHT')) rule = {};
      else if (p.name === 'END' && rule) { if (tz && rule.offsetTo != null) zones[tz].push({ offsetTo: rule.offsetTo, dtstart: rule.dtstart ?? '19700101T000000', rrule: rule.rrule }); rule = undefined; }
      else if (rule && p.name === 'TZOFFSETTO') rule.offsetTo = offsetMins(p.value);
      else if (rule && p.name === 'DTSTART') rule.dtstart = p.value;
      else if (rule && p.name === 'RRULE') rule.rrule = p.value;
    }
  }
  let ev: (Partial<IcsDraft> & { _start?: Prop; _end?: Prop; _dur?: string; _recur?: Prop; _ex: Prop[] }) | undefined;
  let inAlarm = false, depth = 0;
  for (const l of lines) {
    const p = parseLine(l);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (p.value === 'VEVENT') { ev = { attendees: [], _ex: [], exdates: [] }; depth = 0; continue; }
      if (ev && p.value === 'VALARM') inAlarm = true;
      else if (ev) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (p.value === 'VALARM') { inAlarm = false; continue; }
      if (p.value !== 'VEVENT' || !ev) { if (ev && depth) depth--; continue; }
      const s = ev._start ? toInstant(ev._start, zones) : undefined;
      if (s && ev.uid) {
        let end = ev._end ? toInstant(ev._end, zones)?.iso : undefined;
        if (!end && ev._dur) end = s.allDay ? undefined : new Date(Date.parse(s.iso) + durationMs(ev._dur)).toISOString();
        const recur = ev._recur ? toInstant(ev._recur, zones)?.iso : undefined;
        const exdates = ev._ex.flatMap(x => x.value.split(',').map(v => toInstant({ ...x, value: v }, zones)?.iso).filter(Boolean) as string[]);
        const link = ev.link ?? (`${ev.location ?? ''}\n${ev.description ?? ''}`.match(LINK)?.[0]);
        out.events.push({
          uid: ev.uid, recurrenceId: recur, key: ev.key, title: ev.title || 'Event', start: s.iso, end, allDay: s.allDay,
          location: ev.location, description: ev.description, link, organizer: ev.organizer, attendees: ev.attendees ?? [],
          response: ev.response, status: ev.status ?? 'confirmed', seq: ev.seq ?? 0, alarmMins: ev.alarmMins, rrule: ev.rrule, exdates, kind: ev.kind, series: ev.series, created: ev.created, updated: ev.updated
        });
      }
      ev = undefined;
      continue;
    }
    if (!ev) {
      if (p.name === 'METHOD') out.method = p.value.trim().toUpperCase();
      if (p.name === 'X-NAVRAS-SYNC') { const [from, to] = p.value.split('/'); out.sync = { from, to, origin: out.sync?.origin ?? 'google' }; }
      if (p.name === 'X-NAVRAS-ORIGIN' && out.sync) out.sync.origin = p.value.trim();
      continue;
    }
    if (inAlarm) {
      if (p.name === 'TRIGGER' && ev.alarmMins == null && !p.params.VALUE) { const ms = durationMs(p.value.trim()); if (p.value.trim().startsWith('-') && ms) ev.alarmMins = ms / 60000; else if (ms === 0) ev.alarmMins = 0; }
      continue;
    }
    if (depth) continue;
    switch (p.name) {
      case 'UID': ev.uid = p.value.trim(); break;
      case 'SUMMARY': ev.title = unescape(p.value); break;
      case 'LOCATION': ev.location = unescape(p.value) || undefined; break;
      case 'DESCRIPTION': ev.description = unescape(p.value) || undefined; break;
      case 'DTSTART': ev._start = p; break;
      case 'DTEND': ev._end = p; break;
      case 'DURATION': ev._dur = p.value.trim(); break;
      case 'RECURRENCE-ID': ev._recur = p; break;
      case 'RRULE': ev.rrule = p.value.trim(); break;
      case 'EXDATE': ev._ex.push(p); break;
      case 'SEQUENCE': ev.seq = Number(p.value) || 0; break;
      case 'STATUS': ev.status = /CANCEL/i.test(p.value) ? 'cancelled' : /TENTATIVE/i.test(p.value) ? 'tentative' : 'confirmed'; break;
      case 'URL': if (/^https?:/i.test(p.value)) ev.link = p.value.trim(); break;
      case 'X-MICROSOFT-SKYPETEAMSMEETINGURL': case 'X-GOOGLE-CONFERENCE': if (/^https?:/i.test(p.value.trim())) ev.link = p.value.trim(); break;
      case 'ORGANIZER': ev.organizer = p.params.CN ?? email(p.value); break;
      case 'ATTENDEE': ev.attendees!.push({ email: email(p.value) ?? '', status: p.params.PARTSTAT?.toLowerCase() }); break;
      case 'X-NAVRAS-KEY': ev.key = p.value.trim(); break;
      case 'X-NAVRAS-SERIES': ev.series = p.value.trim(); break;
      case 'X-NAVRAS-CREATED': ev.created = p.value.trim(); break;
      case 'X-NAVRAS-UPDATED': ev.updated = p.value.trim(); break;
      case 'X-NAVRAS-TYPE': ev.kind = p.value.trim(); break;
      case 'X-NAVRAS-RESPONSE': ev.response = respOf(p.value); break;
    }
  }
  return out;
}

function respOf(s?: string): CalEvent['response'] {
  const v = (s ?? '').toLowerCase().replace(/[-_\s]/g, '');
  return v === 'accepted' || v === 'yes' || v === 'owner' ? 'accepted' : v === 'declined' || v === 'no' ? 'declined' : v === 'tentative' || v === 'maybe' ? 'tentative' : v ? 'needs-action' : undefined;
}

// ---------------------------------------------------------------- showing events

/** Local date (YYYY-MM-DD) and time (HH:MM) of an event start on this phone. */
export function localParts(iso: string): { date: string; time?: string } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { date: iso };
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

const DAY = 86400000;
/** Occurrence starts (ISO, same form as `start`) between two local dates, inclusive. Repeating invites
 *  (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY) are expanded; skipped dates removed. */
export function eventOccurrences(e: CalEvent, from: string, to: string, max = 60): string[] {
  const inside = (iso: string) => { const d = localParts(iso).date; return d >= from && d <= to; };
  if (!e.rrule) return inside(e.start) ? [e.start] : [];
  const r = Object.fromEntries(e.rrule.split(';').map(x => x.split('=')).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = r.FREQ, interval = Math.max(1, Number(r.INTERVAL) || 1), count = Number(r.COUNT) || Infinity;
  const until = r.UNTIL ? (r.UNTIL.length >= 15 ? `${r.UNTIL.slice(0, 4)}-${r.UNTIL.slice(4, 6)}-${r.UNTIL.slice(6, 8)}T${r.UNTIL.slice(9, 11)}:${r.UNTIL.slice(11, 13)}:${r.UNTIL.slice(13, 15)}Z` : `${r.UNTIL.slice(0, 4)}-${r.UNTIL.slice(4, 6)}-${r.UNTIL.slice(6, 8)}`) : undefined;
  const skip = new Set(e.exdates ?? []);
  const base = e.allDay ? Date.parse(`${e.start}T00:00:00Z`) : Date.parse(e.start);
  const fmt = (ms: number) => (e.allDay ? new Date(ms).toISOString().slice(0, 10) : new Date(ms).toISOString());
  const days = r.BYDAY ? r.BYDAY.split(',').map((d: string) => WEEKDAY[d.replace(/^[-+]?\d+/, '')]).filter((d: number | undefined) => d != null) : [];
  const out: string[] = [];
  let n = 0;
  const take = (ms: number) => {
    const iso = fmt(ms);
    if (until && iso > until) return false;
    if (++n > count) return false;
    if (!skip.has(iso) && inside(iso)) out.push(iso);
    return localParts(iso).date <= to && out.length < max;
  };
  if (freq === 'DAILY') { for (let k = 0; k < 3660; k++) if (!take(base + k * interval * DAY)) break; }
  else if (freq === 'WEEKLY') {
    const startWd = new Date(base).getUTCDay();
    const list = (days.length ? days : [startWd]).sort((a: number, b: number) => ((a - startWd + 7) % 7) - ((b - startWd + 7) % 7));
    outer: for (let w = 0; w < 1000; w++) for (const wd of list) { const ms = base + (w * 7 * interval + ((wd - startWd + 7) % 7)) * DAY; if (!take(ms)) break outer; }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const d = new Date(base);
    for (let k = 0; k < 600; k++) {
      const months = (freq === 'MONTHLY' ? interval : 12 * interval) * k;
      const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()));
      if (t.getUTCDate() !== d.getUTCDate()) continue;   // e.g. the 31st in a 30-day month
      if (!take(+t)) break;
    }
  } else if (inside(e.start)) out.push(e.start);
  return out;
}

/** Shown on Today / calendar / reminders: not cancelled and not declined. */
export const liveEvent = (e: CalEvent) => e.status !== 'cancelled' && e.response !== 'declined' && !e.hidden;

export const fmtTimeRange = (e: CalEvent, startIso = e.start) => {
  if (e.allDay) return 'All day';
  const s = localParts(startIso).time!;
  const dur = e.end ? Date.parse(e.end) - Date.parse(e.start) : 0;
  const end = dur > 0 ? localParts(new Date(Date.parse(startIso) + dur).toISOString()).time : undefined;
  const ap = (t: string) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  return end ? `${ap(s)} – ${ap(end)}` : ap(s);
};

// ---------------------------------------------------------------- saving

/** The useful part of an invite's description: legal footers and Teams/Zoom boilerplate removed. */
export function cleanNotes(s?: string): string | undefined {
  if (!s) return undefined;
  const cut = s.search(/(^|\n)\s*(disclaimer\b|this (e-?mail|message) (and any attachments )?(is|are) confidential|the information contained in this (e-?mail|message)|_{8,}|-{8,}\s*(\n|$))/i);
  const t = (cut >= 0 ? s.slice(0, cut) : s).replace(/\n{3,}/g, '\n\n').trim();
  return t ? t.slice(0, 600) : undefined;
}

const isBirthday = (d: IcsDraft) => d.kind === 'birthday' || (!!birthdayName(d.title) && (d.allDay || /FREQ=YEARLY/i.test(d.rrule ?? '')));
const keyOf = (d: { uid: string; recurrenceId?: string; key?: string }) => d.key ?? (d.recurrenceId ? `${d.uid}|${d.recurrenceId}` : d.uid);

export interface CalendarChange { kind: 'new' | 'changed' | 'cancelled'; title: string; start: string; person?: boolean }

/** Apply a parsed calendar to the vault. `trusted` = a Google sync from this user's own connected
 *  Gmail (it may replace and remove events in its window). Returns what changed, for the Updates feed. */
/** `since`: when this calendar was last read — only events made or changed in Google after it are announced. */
export function applyCalendar(v: VaultData, cal: ParsedCalendar, source: SourceRef, myEmails: string[], trusted: boolean, since?: string): CalendarChange[] {
  const list = (v.events ??= []);
  const changes: CalendarChange[] = [];
  const now = new Date().toISOString();
  const mine = new Set(myEmails.map(x => x.toLowerCase()));
  if (cal.method === 'REPLY' || cal.method === 'COUNTER') return changes;   // someone answering your invite
  const sync = trusted ? cal.sync : undefined;
  const origin: CalEvent['origin'] = sync ? 'google' : 'invite';
  const seen = new Set<string>();

  for (const d of cal.events) {
    if (isBirthday(d)) {
      if (d.status === 'cancelled' || cal.method === 'CANCEL') continue;
      changes.push(...addPerson(v, d, source));
      continue;
    }
    const key = keyOf(d);
    seen.add(key);
    // Removed from Navras by you (that occurrence, or every repeat of it): never brought back by a sync.
    const hiddenSeries = new Set(v.calendarHiddenSeries ?? []);
    if (d.series && hiddenSeries.has(d.series)) { const o = list.find(e => e.key === key); if (o) o.hidden = true; continue; }
    const cancel = cal.method === 'CANCEL' || d.status === 'cancelled';
    // The same meeting already synced from Google Calendar: Google's copy is the one kept.
    if (origin === 'invite' && list.some(e => e.origin === 'google' && e.uid === d.uid)) continue;
    if (origin === 'google') for (let i = list.length - 1; i >= 0; i--) if (list[i].origin === 'invite' && list[i].uid === d.uid) list.splice(i, 1);
    // A changed single occurrence of a repeating invite: the series skips that date.
    if (d.recurrenceId && origin === 'invite') { const master = list.find(e => e.key === d.uid); if (master && !master.exdates?.includes(d.recurrenceId)) master.exdates = [...(master.exdates ?? []), d.recurrenceId]; }
    const old = list.find(e => e.key === key);
    if (cancel) {
      if (old && old.status !== 'cancelled') { old.status = 'cancelled'; changes.push({ kind: 'cancelled', title: old.title, start: old.start }); }
      continue;
    }
    if (old && d.seq < (old.seq ?? 0) && origin === 'invite') continue;   // an older copy of an updated invite
    const me = d.attendees.find(a => mine.has(a.email));
    const data: Omit<CalEvent, 'id' | 'createdAt' | 'source'> = {
      key, uid: d.uid, title: d.title, start: d.start, end: d.end, allDay: d.allDay, location: d.location, link: d.link,
      organizer: d.organizer, response: d.response ?? respOf(me?.status), status: d.status, seq: d.seq, alarmMins: d.alarmMins,
      rrule: d.rrule, exdates: d.exdates.length ? d.exdates : undefined, origin, notes: cleanNotes(d.description), series: d.series
    };
    // Announced only when it really is news: made or changed in Google since the last read. A repeat of
    // a known series, or an old event coming into the 4-month window, is added quietly.
    const fresh = (t?: string) => !since || !t || t > since;
    if (old) {
      const moved = old.start !== data.start || old.title !== data.title || old.location !== data.location || old.status !== data.status;
      // An occurrence you removed before its series was known: the whole series stays removed (you
      // removed a repeating reminder; its next repeats shouldn't come back).
      if (old.hidden && d.series && !(v.calendarKeepSeries ?? []).includes(d.series)) v.calendarHiddenSeries = [...new Set([...(v.calendarHiddenSeries ?? []), d.series])];
      Object.assign(old, data, { source });
      if (moved && !old.hidden && fresh(d.updated)) changes.push({ kind: 'changed', title: data.title, start: data.start });
    } else {
      const knownSeries = !!d.series && list.some(e => e.series === d.series);
      list.push({ id: randomId(), createdAt: now, source, ...data });
      if (!knownSeries && (origin !== 'google' || fresh(d.created))) changes.push({ kind: 'new', title: data.title, start: data.start });
    }
  }
  // A Google sync lists everything in its window: what is no longer there was deleted (or declined).
  if (sync) {
    const inWindow = (e: CalEvent) => { const d = localParts(e.start).date; return d >= sync.from && d <= sync.to; };
    for (const e of list) if (e.origin === 'google' && inWindow(e) && !seen.has(e.key) && e.status !== 'cancelled') { e.status = 'cancelled'; if (!e.hidden && !(e.series && (v.calendarHiddenSeries ?? []).includes(e.series))) changes.push({ kind: 'cancelled', title: e.title, start: e.start }); }
  }
  // Keep the list small: drop events (and cancelled ones) that ended over 60 days ago.
  const cutoff = new Date(Date.now() - 60 * DAY).toISOString();
  v.events = list.filter(e => e.rrule || (e.end ?? e.start) >= cutoff.slice(0, (e.end ?? e.start).length));
  return changes;
}

function addPerson(v: VaultData, d: IcsDraft, source: SourceRef): CalendarChange[] {
  const anniv = /anniversary/i.test(d.title);
  const name = (birthdayName(d.title) ?? d.title.replace(/[’']s\s+(birthday|anniversary).*$/i, '')).replace(/^happy\s+/i, '').trim();
  if (!name) return [];
  const md = localParts(d.start).date.slice(5);
  // A calendar shows this year's occurrence; the birth year is not known from it.
  const date = `--${md}`;
  const p = v.people.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (p) {
    const has = anniv ? p.anniversary : p.birthday;
    if (has && has.slice(-5) === md) return [];
    if (has) return [];        // the user's own date wins
    if (anniv) p.anniversary = date; else p.birthday = date;
    return [{ kind: 'changed', title: name, start: d.start, person: true }];
  }
  const person: Person = { id: randomId(), createdAt: new Date().toISOString(), source: { ...source, channel: 'calendar' }, name, relation: anniv ? 'Anniversary' : '', ...(anniv ? { anniversary: date } : { birthday: date }) };
  v.people.push(person);
  return [{ kind: 'new', title: name, start: d.start, person: true }];
}
