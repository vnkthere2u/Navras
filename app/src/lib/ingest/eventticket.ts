// Event tickets (concerts, shows, races, cinema) read from the ticket itself — a PDF someone shares,
// a ticket PDF attached to an email, or a photo/screenshot of one. Tickets print their details as
// labelled boxes ("DOORS OPEN / 19:30 Sat 26 Dec 2026", "ROW G", "SEAT 12"); the label is found and
// its value read beside it or right under it, the way a person reads the ticket. No AI needed.

import type { PdfCell } from './pdf';
import { parseDate } from './extract';
import { parseMoney } from '../money';

export interface ParsedEvent {
  title: string;
  kind: 'movie' | 'concert' | 'show' | 'sports' | 'attraction' | 'other';
  provider?: string;
  venue?: string;
  start?: string;              // YYYY-MM-DDTHH:MM or YYYY-MM-DD
  doors?: string;              // HH:MM
  category?: string;           // "Grandstand A - Section 4", "Adult 13+"
  seats?: string;              // "Row F · Seat 97"
  quantity?: number;           // tickets in the order ("5 of 6" → 6)
  ticketNo?: string;           // this ticket's own number
  ref?: string;                // order / booking number
  amount?: number;
  currency?: string;
  holder?: string;             // the name printed on the ticket
}

type Key = 'ref' | 'doors' | 'show' | 'date' | 'time' | 'venue' | 'category' | 'type' | 'row' | 'seat' | 'seats' | 'count' | 'price' | 'ticketNo' | 'event' | 'name' | 'gate' | 'screen' | 'other';
const LABELS: [Key, RegExp][] = [
  ['ref', /^(?:order\s*(?:number|no\.?|#|id)|booking\s*(?:id|ref(?:erence)?|number|no\.?|code)|confirmation\s*(?:number|no\.?|code)|reference\s*(?:number|no\.?)?|transaction\s*id)$/i],
  ['ticketNo', /^(?:ticket\s*(?:#|no\.?|number|id))$/i],
  ['doors', /^(?:doors?\s*open(?:ing)?|gates?\s*open)$/i],
  ['show', /^(?:show\s*(?:start|time)|start\s*time|event\s*start|showtime|starts?)$/i],
  ['date', /^(?:date|event\s*date|show\s*date|date\s*(?:&|and)\s*time)$/i],
  ['time', /^(?:time)$/i],
  ['venue', /^(?:location|venue|cinema|theatre|theater|address|place|arena|stadium)$/i],
  ['category', /^(?:category|zone|stand|section|area|ticket\s*category|class)$/i],
  ['type', /^(?:type|ticket\s*type)$/i],
  ['row', /^(?:row)$/i],
  ['seat', /^(?:seat|seat\s*(?:no\.?|number))$/i],
  ['seats', /^(?:seats|seat\s*numbers?)$/i],
  ['count', /^(?:count|tickets?|quantity|qty|no\.?\s*of\s*tickets|admits?)$/i],
  ['price', /^(?:price|amount(?:\s*paid)?|total(?:\s*(?:paid|amount|price))?|ticket\s*price|paid)$/i],
  ['event', /^(?:event|event\s*name|movie|film|show|performance|title)$/i],
  ['name', /^(?:name|holder|ticket\s*holder|guest|attendee)$/i],
  ['gate', /^(?:gate|entrance|entry)$/i],
  ['screen', /^(?:screen|hall|auditorium|audi)$/i],
  // Printed on tickets but not kept: known, so their values don't run into the next field.
  ['other', /^(?:purchased|age\s*limit|booked\s*on|issued|terms(?:\s*and\s*conditions)?|payment|card)$/i]
];
/** The same labels as printed in capitals, to split a line where the columns ran together (a photo read
 *  on the phone gives "NAME Test Person TICKET # 4001…" with single spaces). Longest first. */
const CAPS = ['ORDER NUMBER', 'ORDER NO', 'BOOKING ID', 'BOOKING REFERENCE', 'BOOKING REF', 'CONFIRMATION NUMBER', 'TICKET #', 'TICKET NO', 'TICKET NUMBER', 'DOORS OPEN', 'GATES OPEN', 'SHOW START', 'SHOW TIME', 'SHOWTIME', 'START TIME', 'EVENT DATE',
  'TICKET TYPE', 'TICKET CATEGORY', 'CATEGORY', 'LOCATION', 'VENUE', 'CINEMA', 'ADDRESS', 'AGE LIMIT', 'PURCHASED', 'ENTRANCE', 'PRICE', 'COUNT', 'QUANTITY', 'SEATS', 'SEAT', 'ROW', 'NAME', 'TYPE', 'DATE', 'TIME', 'GATE', 'ZONE', 'SECTION', 'SCREEN', 'HALL']
  .sort((a, b) => b.length - a.length);
const CAPS_RE = new RegExp(`(?:^|\\s)(${CAPS.map(c => c.replace(/[#.]/g, m => `\\${m}`).replace(/ /g, '\\s+')).join('|')})(?=\\s|$|:)`, 'g');
function capsSplit(line: string): { label: string; value: string }[] {
  const hits = [...line.matchAll(CAPS_RE)].map(m => ({ label: m[1], at: m.index! + m[0].indexOf(m[1]) }));
  return hits.map((h, i) => ({ label: h.label, value: line.slice(h.at + h.label.length, hits[i + 1]?.at ?? line.length).replace(/^[\s:#\-–]+/, '').trim() }));
}
const labelOf = (s: string): Key | undefined => {
  const t = s.replace(/[:\s]+$/, '').trim();
  if (t.length > 26) return undefined;
  return LABELS.find(([, re]) => re.test(t))?.[0];
};

/** Is this text a ticket for an event (and not a flight, train, bill or statement)? */
export function looksLikeEventTicket(text: string, min = 3): boolean {
  const t = text.slice(0, 6000);
  if (/\b(boarding\s+pass|pnr|flight\s*(?:no|number)|e-?ticket\s+(?:no|number)\s*[:\-]?\s*\d{3}-?\d{10}|baggage|departure\s+terminal|train\s+no|coach|berth|statement\s+date|minimum\s+(?:amount\s+)?due)\b/i.test(t)) return false;
  const signals = [
    /\b(electronic\s+ticket|e-?ticket|your\s+tickets?|admits?\s+(?:one|\d+)|admit\s+one|entry\s+pass)\b/i,
    /\b(doors?\s+open|show\s*(?:start|time)|showtime|event\s+date|gates?\s+open)\b/i,
    /\b(?:row\s*[:\-]?\s*[A-Z0-9]{1,3}\b|seats?\s*[:\-]?\s*[A-Z]?\d{1,4}\b)/i,
    /\b(screen\s*\d+|audi(?:torium)?\s*\d+|grandstand|stand\s+[A-Z0-9]|section\s+\d+|general\s+admission|fan\s+zone)\b/i,
    /\b(platinumlist|ticketmaster|bookmyshow|book\s*my\s*show|vox\s+cinemas|reel\s+cinemas|novo\s+cinemas|star\s+cinemas?|roxy|cinepolis|pvr|inox|insider\.in|district\b|eventbrite|coca-?cola\s+arena|etihad\s+arena|dubai\s+opera)\b/i,
    /\b(ticket\s*(?:#|no\.?|number)|booking\s+id|order\s+number)\b/i,
    /\b(concert|live\s+in|tour\s+20\d\d|festival|match|race\s+meeting|stand[- ]?up|comedy|theatre|musical|movie|cinema)\b/i
  ];
  return signals.filter(s => s.test(t)).length >= min;
}

const PROVIDERS: [RegExp, string][] = [
  [/platinum\s*l[il1]{1,2}[sl]t|platinumilst/i, 'Platinumlist'], [/ticketmaster/i, 'Ticketmaster'], [/book\s*my\s*show|bookmyshow/i, 'BookMyShow'], [/vox\s*cinemas|\bvoxcinemas/i, 'VOX Cinemas'],
  [/reel\s*cinemas/i, 'Reel Cinemas'], [/novo\s*cinemas/i, 'Novo Cinemas'], [/star\s*cinemas?|starcinemas/i, 'Star Cinemas'], [/roxy\s*cinemas?/i, 'Roxy Cinemas'],
  [/cinepolis/i, 'Cinépolis'], [/\bpvr\b/i, 'PVR'], [/\binox\b/i, 'INOX'], [/insider\.in|\bpaytm\s+insider/i, 'Insider'], [/\bdistrict\b.*zomato|district\.in/i, 'District'],
  [/eventbrite/i, 'Eventbrite'], [/coca-?cola\s+arena/i, 'Coca-Cola Arena'], [/etihad\s+arena/i, 'Etihad Arena'], [/dubai\s+opera/i, 'Dubai Opera'], [/ticketsmarche/i, 'Tickets Marche']
];
export const providerOf = (s: string) => PROVIDERS.find(([re]) => re.test(s))?.[1];

const TIME = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(am|pm)?\b/i;
function timeOf(s?: string): string | undefined {
  const m = s?.match(TIME);
  if (!m) return undefined;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
const clean = (s?: string) => s?.replace(/\s+/g, ' ').replace(/^[\s:#\-–]+|[\s:\-–]+$/g, '').trim() || undefined;

/** Label → value pairs from the PDF's boxes: the value beside a label on its line, else right below it. */
function pairsFromCells(cells: PdfCell[]): Map<Key, string> {
  const out = new Map<Key, string>();
  const page1 = cells.filter(c => c.page === cells[0]?.page);
  for (const c of page1) {
    const k = labelOf(c.s);
    if (!k || out.has(k)) continue;
    const right = page1.filter(o => o !== c && Math.abs(o.y - c.y) <= Math.max(3, c.h * 0.6) && o.x0 >= c.x1 - 2 && o.x0 - c.x1 < 160).sort((a, b) => a.x0 - b.x0)[0];
    if (right && !labelOf(right.s)) { out.set(k, right.s); continue; }
    const below = page1.filter(o => o !== c && o.y < c.y - 1 && c.y - o.y < Math.max(c.h, 7) * 3.2 && Math.abs(o.x0 - c.x0) < 14).sort((a, b) => b.y - a.y)[0];
    if (below && !labelOf(below.s)) out.set(k, below.s);
  }
  return out;
}

/** The same from plain text (OCR of a photo, an email body): "LABEL value", "LABEL: value" or LABEL on its own line, value on the next. */
function pairsFromText(text: string): Map<Key, string> {
  const out = new Map<Key, string>();
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    // "NAME   Test Person   TICKET #   40011223-…": several label/value pairs on one line (3+ spaces apart).
    const parts = lines[i].split(/\s{3,}|\t+/);
    for (let j = 0; j < parts.length; j++) {
      const k = labelOf(parts[j]);
      if (!k || out.has(k)) continue;
      const v = parts[j + 1];
      if (v && !labelOf(v)) { out.set(k, v); continue; }
      if (parts.length === 1) { const n = lines[i + 1]; if (n && !labelOf(n.split(/\s{3,}/)[0])) out.set(k, n.split(/\s{3,}/)[0]); }
    }
    // "Seat: 12", "Booking ID - BUSW…" (label and value in one piece)
    const m = lines[i].match(/^([A-Za-z][A-Za-z .#&]{1,24}?)\s*[:\-–]\s+(.+)$/);
    if (m) { const k = labelOf(m[1]); if (k && !out.has(k)) out.set(k, m[2]); }
  }
  // Columns that ran together (a photo): split on the capitalised labels.
  for (let i = 0; i < lines.length; i++) {
    const parts = capsSplit(lines[i]);
    if (!parts.length || parts[0].label.length < 3) continue;
    const allLabels = parts.every(x => !x.value);
    if (allLabels && parts.length >= 2 && lines[i + 1]) {
      // "CATEGORY DOORS OPEN SHOW START" over "Grandstand B - Section 2 19:30 Sat 26 Dec 2026 20:30": the date
      // and times are picked out of the line below, what comes before them is the first column.
      const v = lines[i + 1];
      const keys = parts.map(x => labelOf(x.label));
      const firstTime = v.search(/\b([01]?\d|2[0-3])[:.][0-5]\d\b/);
      const times = [...v.matchAll(/\b(?:[01]?\d|2[0-3])[:.][0-5]\d(?:\s*[ap]m)?\b/gi)].map(m => m[0]);
      const lead = firstTime > 0 ? v.slice(0, firstTime).trim() : '';
      keys.forEach((k, j) => {
        if (!k || out.has(k)) return;
        if (k === 'doors' && times[0]) out.set(k, `${times[0]} ${v}`);
        else if (k === 'show' && times.length) out.set(k, times[times.length - 1]);
        else if ((k === 'date' || k === 'time') && times.length) out.set(k, v);
        else if (j === 0 && lead) out.set(k, lead);
      });
      continue;
    }
    for (const x of parts) { const k = labelOf(x.label); if (k && x.value && !out.has(k)) out.set(k, x.value); }
  }
  // A row of labels over a row of values ("CATEGORY   DOORS OPEN   SHOW START" / "The Garden   15:00 Sat 07 Mar 2026   16:00").
  for (let i = 0; i + 1 < lines.length; i++) {
    const ls = lines[i].split(/\s{3,}/), vs = lines[i + 1].split(/\s{3,}/);
    if (ls.length >= 2 && ls.length === vs.length && ls.every(l => labelOf(l)) && !vs.some(v => labelOf(v)))
      ls.forEach((l, j) => { const k = labelOf(l)!; if (!out.has(k)) out.set(k, vs[j]); });
  }
  return out;
}

/** The event's name: the labelled one; else the headline just above the ticket's details (a photo also
 *  yields noise from the poster art, so lines that aren't mostly words are passed over). */
const DETAILS = /\b(categor|doors?\s*open|show\s*start|ticket\s*#|location|venue|name\b|date\b|row\b|seat)/i;
const goodTitle = (l: string) => {
  const t = l.replace(/\s+/g, ' ').trim();
  if (t.length < 4 || t.length > 110 || labelOf(t) || /https?:|www\.|terms|conditions|subject to|electronic\s+ticket|admits?\s+one|order\s+number/i.test(t)) return false;
  const chars = t.replace(/\s/g, '');
  const letters = (chars.match(/[A-Za-z]/g) ?? []).length;
  const words = t.split(' ').filter(w => /^[A-Za-z][A-Za-z'’&:.,-]{2,}$/.test(w));
  return letters / chars.length >= 0.6 && (words.length >= 2 || (words.length === 1 && words[0].length >= 5 && /\d/.test(t)));
};
function titleOf(text: string, pairs: Map<Key, string>): string | undefined {
  const lab = clean(pairs.get('event'));
  if (lab && lab.length >= 3) return lab;
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const from = Math.max(0, lines.findIndex(l => /electronic\s+ticket|e-?ticket|admits?\s+one|your\s+tickets?/i.test(l)));
  let to = lines.findIndex((l, i) => i > from && (DETAILS.test(l) || /\d{1,2}[:.]\d{2}.*\d{4}/.test(l)));
  if (to < 0) to = Math.min(lines.length, from + 14);
  const cands = lines.slice(from, to).map(l => l.split(/\s{3,}/)[0]).filter(goodTitle);
  // "Monster Jam 2025 | Liwa, Abu Dhabi" (name | place) is the title line on most ticket layouts.
  return cands.find(l => /\s\|\s/.test(l)) ?? cands[cands.length - 1] ?? lines.slice(from, from + 12).map(l => l.split(/\s{3,}/)[0]).find(goodTitle);
}

/** "20:30 Sat 27 Dec 2025 21:30" (doors, date, show start) anywhere — the labels above it may be unreadable in a photo. */
function whenLine(text: string): { day: string; doors: string; show?: string; before: string } | undefined {
  for (const l of text.split(/\r?\n/)) {
    if (/purchas|issued|booked|printed|invoice/i.test(l)) continue;
    const m = l.match(/(\d{1,2}[:.]\d{2}\s*(?:[ap]m)?)\s+(?:[A-Za-z]{3,9},?\s+)?(\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4})(?:\s+(\d{1,2}[:.]\d{2}\s*(?:[ap]m)?))?/i);
    const day = m ? parseDate(m[2]) : undefined;
    if (m && day) return { day, doors: timeOf(m[1])!, show: m[3] ? timeOf(m[3]) : undefined, before: l.slice(0, m.index).trim() };
  }
  return undefined;
}

export function parseEventTicket(text: string, cells?: PdfCell[], hintName?: string): ParsedEvent | undefined {
  if (!text.trim()) return undefined;
  const pairs = cells?.length ? pairsFromCells(cells) : new Map<Key, string>();
  for (const [k, v] of pairsFromText(text)) if (!pairs.has(k)) pairs.set(k, v);
  const get = (k: Key) => clean(pairs.get(k));

  let title = titleOf(text, pairs);
  let venue = get('venue');
  // "Monster Jam 2025 | Liwa, Abu Dhabi": the part after the bar is where.
  if (title?.includes('|')) { const [a, b] = title.split('|').map(s => s.trim()); title = a; if (!venue && b) venue = b; }
  if (!title) return undefined;

  // When: the date from "doors open" / "date", the time the show starts.
  const whenText = [get('show'), get('date'), get('doors'), get('time')].filter(Boolean).join(' ');
  const day = parseDate(get('date') ?? '') ?? parseDate(get('doors') ?? '') ?? parseDate(get('show') ?? '') ?? parseDate(whenText);
  const showT = timeOf(get('show')) ?? timeOf(get('time')) ?? (get('date') ? timeOf(get('date')) : undefined);
  const doorsT = timeOf(get('doors'));
  let start = day ? (showT ?? doorsT ? `${day}T${showT ?? doorsT}` : day) : undefined;
  let doorsAt = doorsT;
  const wl = !day || !(showT ?? doorsT) ? whenLine(text) : undefined;
  if (wl && (!day || wl.day === day)) { start = `${wl.day}T${wl.show ?? wl.doors}`; doorsAt = wl.show ? wl.doors : undefined; }

  const row = get('row'), seat = get('seat') ?? get('seats');
  const seats = [row && `Row ${row}`, seat && (/^seat/i.test(seat) ? seat : `Seat ${seat}`)].filter(Boolean).join(' · ') || undefined;
  const category = get('category') ?? get('type') ?? (wl?.before && /[A-Za-z]{3}/.test(wl.before) && wl.before.length < 50 ? wl.before : undefined);
  const count = (get('count') ?? '').match(/(\d+)\s*(?:[o0]f|\/)\s*(\d+)/i);
  const plain = (get('count') ?? '').match(/^(\d{1,2})$/);
  const money = get('price') ? parseMoney(get('price')!, '') : undefined;
  // A booking reference always carries a digit ("Platinumlist" printed near the label is not one).
  const ref = (get('ref') ?? '').match(/\b(?=[A-Z\-]*\d)[A-Z0-9][A-Z0-9\-]{3,}\b/i)?.[0] ?? get('ticketNo')?.split('-')[0];
  const provider = providerOf(`${text}\n${hintName ?? ''}`);
  const all = `${title}\n${text.slice(0, 3000)}`;
  const kind: ParsedEvent['kind'] = /cinema|movie|film|screen\s*\d|imax|4dx/i.test(all) ? 'movie'
    : /\b(race|match|vs\.?|cup|league|grand\s*prix|stadium|tournament|cricket|football|tennis|golf|monster\s+jam)\b/i.test(all) ? 'sports'
    : /\b(concert|live|tour|festival|orchestra|sitar|dj|band)\b/i.test(all) ? 'concert'
    : /\b(show|theatre|theater|musical|comedy|stand[- ]?up|circus|opera|ballet)\b/i.test(all) ? 'show'
    : /\b(park|museum|zoo|aquarium|attraction|world|island)\b/i.test(all) ? 'attraction' : 'other';
  return {
    title, kind, provider, venue: venue && get('screen') && !/screen/i.test(venue) ? `${venue}, Screen ${get('screen')}` : venue,
    start, doors: doorsAt && start && !start.endsWith(doorsAt) ? doorsAt : undefined, category, seats,
    quantity: count ? Number(count[2]) : plain ? Number(plain[1]) : undefined,
    ticketNo: get('ticketNo'), ref, amount: money?.amount, currency: money?.currency || undefined, holder: get('name')
  };
}

/** What one page of a multi-ticket PDF says about its ticket ("2 of 3 · Row G · Seat 12"), to label its code. */
export function ticketLineOnPage(cells: PdfCell[] | undefined, page: number): string | undefined {
  const pc = (cells ?? []).filter(c => c.page === page);
  if (!pc.length) return undefined;
  const p = pairsFromCells(pc);
  const g = (k: Key) => clean(p.get(k));
  const count = g('count')?.match(/(\d+)\s*(?:of|\/)\s*(\d+)/);
  return [count && `Ticket ${count[1]} of ${count[2]}`, g('row') && `Row ${g('row')}`, (g('seat') ?? g('seats')) && `Seat ${g('seat') ?? g('seats')}`].filter(Boolean).join(' · ') || undefined;
}
