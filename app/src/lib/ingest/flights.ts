// Flight booking reader for any airline or travel site (Trip.com, MakeMyTrip, airline e-tickets…).
// Works on plain text — the email body and the text of each PDF attachment (itinerary, e-ticket,
// receipt) — so non-standard layouts are handled by looking for the building blocks of a leg:
// a time next to an airport (departure), another time next to an airport (arrival), and a flight
// number near them. Identifiers (PNR, e-ticket, booking no.), passengers, baggage and seats are
// read from labels anywhere in the documents.

import type { FlightLeg, Trip } from '../types';
import { AIRPORTS, AIRLINES, airportFrom, cityOf, tzOf } from './airports';
import { allDates, normalizeGlyphs } from './extract';
import { allMoney, parseMoney, dominantCurrency } from '../money';

export interface FlightBooking {
  legs: FlightLeg[];
  pnr?: string;
  bookingNo?: string;
  passengers: { name: string; eticket?: string; etickets?: string[]; seat?: string }[];
  baggage?: Trip['baggage'];
  amount?: number;
  currency?: string;
  status: 'confirmed' | 'changed' | 'cancelled';
}

const TIME = /\b([01]?\d|2[0-3])[:.h]([0-5]\d)\s*(am|pm|hrs?)?\b/i;
const pad = (n: number) => String(n).padStart(2, '0');

function timeIn(line: string): string | undefined {
  // Skip durations ("2h 55m", "Duration 03:55") and clock-like ratios.
  const clean = line.replace(/\b\d+\s*h(?:rs?|ours?)?\s*\d+\s*m(?:in(?:s|utes)?)?\b/gi, ' ').replace(/(?:duration|flight\s+time|travel\s+time|layover|stop(?:over)?)\s*[:\-]?\s*\d{1,2}[:.h]\d{2}/gi, ' ');
  const m = clean.match(TIME);
  if (!m) return undefined;
  let h = +m[1];
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return `${pad(h)}:${m[2]}`;
}

const FLIGHT_NO = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?-?\s?(\d{1,4})\b/g;
// Words that mark a line as describing a flight, so an airline code we don't know is accepted too.
const FLIGHT_CTX = /\b(?:air|airways|airlines?|aviation|jet|fly\w*|flight|economy|business|premium|first\s+class)\b|\|/i;
function flightsIn(line: string): string[] {
  const out: string[] = [];
  const ctx = FLIGHT_CTX.test(line);
  for (const m of line.matchAll(FLIGHT_NO)) {
    const code = m[1], num = m[2];
    if (!AIRLINES[code] && !(ctx && /[A-Z]/.test(code) && num.length >= 2 && !/\d{1,2}:\d/.test(line.slice(m.index! - 1, m.index! + m[0].length + 2)))) continue;
    if (!AIRLINES[code] && /^(?:AM|PM|KG|NO|TO|OF|IN|ON|AT|BY|ID|EK\d)$/.test(code)) continue;
    if (/^(?:19|20)\d\d$/.test(num) && /\s/.test(m[0])) continue;       // "UK 2026"
    if (/^\d[A-Z]$/.test(code) && !AIRLINES[code]) continue;
    if (/(?:airbus|boeing|atr|embraer|bombardier)\s*$/i.test(line.slice(Math.max(0, m.index! - 10), m.index!))) continue;
    out.push(`${code}${num}`);
  }
  return out;
}

function airportIn(line: string): { code: string; name?: string; terminal?: string } | undefined {
  // Prefer an explicit IATA code, but only if it stands as a word in a mostly non-shouting line.
  const codes = [...line.matchAll(/(?:^|[\s(|,·-])([A-Z]{3})(?=$|[\s)|,·-])/g)].map(m => m[1]).filter(c => AIRPORTS[c]);
  const named = airportFrom(line.replace(/\b[A-Z]{3}\b/g, ' '));
  const code = codes[0] ?? named;
  if (!code) return undefined;
  const nameMatch = line.replace(/(?:^|\s)[A-Z]{3}(?=\s+[A-Z][a-z])/g, ' ').match(/([A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*)*\s+(?:International\s+)?Airport)/);
  const term = line.match(/\bTerminal\s*[:\-]?\s*([A-Z0-9]{1,2})\b/i)?.[1] ?? line.match(/\b(T[1-9])\b/)?.[1]?.slice(1) ?? line.match(/Airport\s+([A-Z]|\d{1,2})(?![\w])/)?.[1];
  return { code, name: nameMatch?.[1], terminal: term };
}

/** Dates in a line, with clock times blanked first — "10:20, March 10, 2027" must not read as 20 March 2010. */
const datesIn = (s: string) => allDates(s.replace(/\b\d{1,2}[:.]\d{2}(?:\s*(?:am|pm|hrs?))?(?=\W|$)/gi, ' '));

const NOT_TRAVEL_DATE = /\b(?:book(?:ed|ing)\s+(?:on|date)|issued?|date\s+of\s+issue|payment|paid\s+on|invoice|order\s+date|birth|DOB|expiry|passport|printed|generated)\b/i;

interface Point { line: number; time: string; date?: string; airport: { code: string; name?: string; terminal?: string }; role?: 'dep' | 'arr'; dayShift: number }

function parseSource(text: string): FlightLeg[] {
  const raw = text.split(/\r?\n/).filter(l => l.trim());
  const lines = raw.map(l => l.replace(/\s+/g, ' ').trim());
  // Table rows: PDF text boxes are separated by 3+ spaces. Departure and arrival often sit
  // side by side ("03:20, Jan 8   07:15, Jan 8   Etihad EY221"), so each cell is read as its
  // own column and looks down that column for the airport.
  const cells = raw.map(l => l.split(/\s{3,}|\t/).map(c => c.replace(/\s+/g, ' ').trim()).filter(Boolean));
  const cellAt = (r: number, c: number) => (cells[r]?.length > 1 ? cells[r][c] : c === 0 ? lines[r] : undefined);
  const dateAt: (string | undefined)[] = lines.map(l => (NOT_TRAVEL_DATE.test(l) ? undefined : datesIn(l)[0]?.date));
  const points: Point[] = [];
  const flights: { line: number; no: string }[] = [];
  const SKIP = /check-?in\s+(?:closes|opens|counter)|boarding\s+(?:time|closes|gate)|gate\s+closes|reporting/i;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    for (const no of flightsIn(l)) flights.push({ line: i, no });
    if (NOT_TRAVEL_DATE.test(l) || SKIP.test(l)) continue;
    const row = cells[i].length > 1 ? cells[i] : [l];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      const t = timeIn(cell);
      if (!t) continue;
      let ap = airportIn(cell);
      // Time on its own, airport below it in the same column (or the next line or two).
      for (let k = 1; !ap && k <= 2 && i + k < lines.length; k++) {
        const below = cellAt(i + k, c) ?? lines[i + k];
        if (timeIn(below)) break;
        ap = airportIn(below);
        // Airport names wrapped onto a second line ("…Bose In" / "ternational Airport").
        if (ap && !ap.name) { const more = cellAt(i + k + 1, c); if (more && /airport/i.test(more) && !timeIn(more)) ap.name = `${below}${more}`.match(/([A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*)*\s+(?:International\s+)?Airport)/)?.[1]; }
      }
      // …or airport on the line just above.
      if (!ap && i > 0) { const above = cellAt(i - 1, c) ?? lines[i - 1]; if (!timeIn(above)) ap = airportIn(above); }
      if (!ap) continue;
      if (!ap.terminal && i + 1 < lines.length) ap.terminal = (cellAt(i + 1, c) ?? '').match(/^\s*Terminal\s*([A-Z0-9]{1,2})\b/i)?.[1];
      // Date: in this cell, else the row, else the closest travel date above, else just below.
      let date = NOT_TRAVEL_DATE.test(cell) ? undefined : datesIn(cell)[0]?.date ?? dateAt[i];
      for (let k = 1; !date && k <= 10 && i - k >= 0; k++) date = dateAt[i - k];
      for (let k = 1; !date && k <= 2 && i + k < lines.length; k++) date = dateAt[i + k];
      // Departure / arrival: from the cell itself, or the column header above it.
      const head = `${cellAt(i - 1, c) ?? ''} ${cellAt(i - 2, c) ?? ''}`.toLowerCase();
      const own = cell.toLowerCase();
      const role = /\b(?:arriv|arr\b|landing|lands|reach)/.test(own) ? 'arr' : /\b(?:depart\w*|dep\b|takes?\s+off|from)\b/.test(own) ? 'dep'
        : row.length > 1 && /^\s*arriv/.test(cellAt(i - 1, c)?.toLowerCase() ?? '') ? 'arr' : row.length > 1 && /^\s*depart/.test(cellAt(i - 1, c)?.toLowerCase() ?? '') ? 'dep'
        : row.length === 1 && /\barriv/.test(head) && !/\bdepart/.test(head) ? 'arr' : undefined;
      const dayShift = /\+\s?1\b|next\s+day/i.test(cell) ? 1 : /\+\s?2\b/.test(cell) ? 2 : 0;
      // Same airport and time seen just before (the itinerary repeated) — skip the echo.
      const prev = points[points.length - 1];
      if (prev && prev.airport.code === ap.code && prev.time === t && prev.date === date && i - prev.line < 4) continue;
      points.push({ line: i, time: t, date, airport: ap, role, dayShift });
    }
  }

  // Pair points into legs: departure then arrival at a different airport.
  const legs: (FlightLeg & { _a: number; _b: number })[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    if (a.role === 'arr' || b.role === 'dep' || a.airport.code === b.airport.code || !a.date) continue;
    const leg: FlightLeg & { _a: number; _b: number } = {
      from: a.airport.code, to: b.airport.code, fromName: a.airport.name, toName: b.airport.name,
      fromTerminal: a.airport.terminal, toTerminal: b.airport.terminal,
      depart: `${a.date}T${a.time}`, arrive: undefined, _a: a.line, _b: b.line
    };
    leg.arrive = arrivalOf(leg.depart, a.airport.code, b.airport.code, b.time, b.date && b.date !== a.date ? b.date : undefined, b.dayShift);
    leg.minutes = blockMinutes(leg.depart, a.airport.code, leg.arrive, b.airport.code);
    if (leg.minutes != null && (leg.minutes <= 0 || leg.minutes > 20 * 60)) continue;
    legs.push(leg);
    i++;
  }

  // Flight numbers: the one printed between a leg's departure and arrival wins; otherwise
  // in order if the counts match; otherwise the nearest unused one. Never reuse a number.
  const distinct = flights.filter((f, i) => flights.findIndex(g => g.no === f.no) === i);
  const used = new Set<string>();
  const inside = legs.map(leg => distinct.filter(f => f.line >= leg._a && f.line <= leg._b));
  legs.forEach((leg, k) => {
    const free = distinct.filter(f => !used.has(f.no));
    const pick = inside[k].find(f => !used.has(f.no))
      ?? (distinct.length === legs.length && !used.has(distinct[k].no) ? distinct[k] : undefined)
      ?? free.filter(f => !legs.some((_l, j) => j !== k && inside[j].some(x => x.no === f.no))).sort((x, y) => dist(x.line, leg) - dist(y.line, leg))[0];
    if (pick && dist(pick.line, leg) < 14) {
      used.add(pick.no);
      leg.number = pick.no;
      // Carrier as printed before the number ("Air Arabia Abu Dhabi 3L166"), else from the code.
      const named = lines[pick.line].match(new RegExp(`([A-Z][A-Za-z.&'-]+(?:\\s+[A-Z][A-Za-z.&'-]+){0,4})\\s+${pick.no.slice(0, 2)}\\s?-?${pick.no.slice(2)}\\b`))?.[1];
      leg.carrier = named && /air|jet|fly|lines|ways|wings|aviation|etihad|emirates|indigo|vistara|spicejet|akasa|saudia|qatar|lufthansa|klm|scoot/i.test(named) ? named.replace(/^(?:Airline|Operated by|Flight)\s+/i, '') : AIRLINES[pick.no.replace(/\d+$/, '')];
      const near = lines.slice(Math.max(0, pick.line - 1), pick.line + 3).join(' ');
      const own = lines[pick.line];
      leg.cabin = (own.match(/\b(Premium Economy|Economy|Business|First)\b/i) ?? near.match(/\b(Premium Economy|Economy|Business|First)\b/i))?.[1];
      leg.aircraft = own.match(/\b((?:Airbus|Boeing|ATR|Embraer|Bombardier)\s?[A-Z]?\d{2,3}[\w-]*)/i)?.[1] ?? near.match(/\b((?:Airbus|Boeing|ATR|Embraer|Bombardier)\s?[A-Z]?\d{2,3}[\w-]*)/i)?.[1] ?? near.match(/\b(A3[2-8]\d(?:neo)?|B7[3-8]7(?:-\d+)?|7[3-8]7(?:-\d+)?)\b/)?.[1];
      const meal = (own.match(/\b(no\s+meals?|meals?\s+(?:not\s+)?(?:included|provided|available)|(?:free\s+|hot\s+)?meals?|snacks?(?:\s+\w+)?|food\s+(?:not\s+)?included|refreshments?)\b/i) ?? near.match(/\b(no\s+meals?|meals?\s+(?:not\s+)?(?:included|provided)|food\s+(?:not\s+)?included)\b/i))?.[1];
      if (meal) leg.meal = meal.charAt(0).toUpperCase() + meal.slice(1).toLowerCase();
    }
    const span = lines.slice(leg._a, leg._b + 1).join(' ');
    if (/cancel{1,2}ed/i.test(span)) leg.cancelled = true;
  });
  return legs.map(({ _a, _b, ...l }) => l);
}

const dist = (line: number, leg: { _a: number; _b: number }) => (line >= leg._a - 4 && line <= leg._b + 4 ? 0 : Math.min(Math.abs(line - leg._a), Math.abs(line - leg._b)));

/** Absolute minutes since epoch for a local wall time at an airport (UTC if unknown). */
function utcMin(local: string, code: string): number {
  const [d, t] = local.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  const [h, mi] = (t ?? '00:00').split(':').map(Number);
  return Date.UTC(y, m - 1, dd, h, mi) / 60000 - (tzOf(code) ?? 0) * 60;
}

function arrivalOf(depart: string, from: string, to: string, time: string, date: string | undefined, shift: number): string {
  if (date) return `${date}T${time}`;
  const d0 = depart.slice(0, 10);
  let day = new Date(`${d0}T00:00:00Z`);
  day = new Date(+day + shift * 864e5);
  let arr = `${day.toISOString().slice(0, 10)}T${time}`;
  // No date given: if it would land before take-off, it lands the next day.
  if (!shift && utcMin(arr, to) <= utcMin(depart, from)) arr = `${new Date(+day + 864e5).toISOString().slice(0, 10)}T${time}`;
  return arr;
}

function blockMinutes(depart: string, from: string, arrive: string | undefined, to: string): number | undefined {
  if (!arrive) return undefined;
  if (tzOf(from) == null || tzOf(to) == null) return undefined;
  return Math.round(utcMin(arrive, to) - utcMin(depart, from));
}

// ---------- identifiers & extras ----------

const STOP = new Set(['NUMBER', 'BOOKING', 'AIRLINE', 'STATUS', 'TICKET', 'DETAILS', 'CONFIRM', 'RECORD', 'LOCATOR', 'REFERENCE', 'FLIGHT', 'ETICKET', 'ISSUED', 'PLEASE', 'AIRWAYS', 'ECONOMY']);

/** Every airline reference after a PNR label — one per direction when airlines differ ("1AB234, XYZQWE"). */
function findPnrs(t: string): string[] {
  const label = /(?:airline\s+)?(?:PNR|booking\s+reference|record\s+locator|reservation\s+code|airline\s+(?:reference|confirmation))(?:\s*\(\s*PNR\s*\))?\s*[:#\-]?\s*/gi;
  const out: string[] = [];
  for (const m of t.matchAll(label)) {
    const list = t.slice(m.index! + m[0].length, m.index! + m[0].length + 60).match(/^((?:[A-Z0-9]{5,8}\s*[,/&]\s*)*[A-Z0-9]{5,8})\b/)?.[1];
    for (const v of list?.split(/\s*[,/&]\s*/) ?? []) if (/^[A-Z0-9]{6}$/.test(v) && /[A-Z]/.test(v) && !STOP.has(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

function findPnr(t: string): string | undefined {
  const re = /(?:airline\s+)?(?:PNR|booking\s+reference|record\s+locator|confirmation\s+(?:code|number|no\.?)|reservation\s+(?:code|number)|airline\s+(?:reference|confirmation)|booking\s+code)(?:\s*\(\s*PNR\s*\))?/gi;
  for (const m of t.matchAll(re)) {
    const after = t.slice(m.index! + m[0].length, m.index! + m[0].length + 60);
    const v = after.match(/\b(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6}\b/)?.[0];
    if (v && !STOP.has(v)) return v;
  }
  return undefined;
}

function findBookingNo(t: string): string | undefined {
  return t.match(/(?:booking|order|itinerary|trip)\s*(?:no\.?|number|id|#)\s*[:#]?\s*([A-Z0-9-]*\d[A-Z0-9-]{5,24})\b/i)?.[1];
}

function findTickets(t: string): string[] {
  const out = new Set<string>();
  for (const m of t.matchAll(/\b(\d{3})[-\s]?(\d{10})\b/g)) {
    const before = t.slice(Math.max(0, m.index! - 60), m.index!);
    if (/ticket|tkt|e-?tix/i.test(before) || /-/.test(m[0])) out.add(`${m[1]}-${m[2]}`);
  }
  return [...out];
}

const title = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

function findPassengers(t: string): { name: string; eticket?: string; etickets?: string[] }[] {
  const out: { name: string; eticket?: string; etickets?: string[] }[] = [];
  const add = (n: string, at: number) => {
    const name = title(n.replace(/\s+/g, ' ').trim());
    if (name.length < 3 || out.some(p => p.name === name)) return;
    const near = t.slice(at, at + 400);
    const tk = near.match(/\b(\d{3})[-\s]?(\d{10})\b/);
    out.push({ name, eticket: tk ? `${tk[1]}-${tk[2]}` : undefined });
  };
  for (const m of t.matchAll(/([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+)*) *\( *(?:first|given) *name *\) *([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+)*) *\( *(?:last|sur) *name *\)/gi)) add(`${m[1]} ${m[2]}`, m.index!);
  // "RAVI KUMAR SHARMA (Adults)" — the traveller line most OTAs print above baggage/fare rows.
  for (const m of t.matchAll(/^[ \t]*((?:MR|MRS|MS|MISS|MSTR|DR)\.?\s+)?([A-Z][A-Za-z'-]+(?: [A-Z][A-Za-z'-]+){1,4}) *\( *(?:adults?|child(?:ren)?|infants?|senior(?: citizen)?s?) *\)/gim)) add(m[2], m.index!);
  for (const m of t.matchAll(/\b([A-Z]{2,})\/([A-Z]{2,}(?:\s[A-Z]{2,})?)(?:\s?(MR|MRS|MS|MSTR|MISS|DR))?\b/g)) add(`${m[2].replace(/\s(MR|MRS|MS|MSTR|MISS|DR)$/, '')} ${m[1]}`, m.index!);
  if (!out.length) {
    for (const m of t.matchAll(/(?:[Pp]assenger|PASSENGER|[Tt]ravell?er|TRAVELL?ER|[Gg]uest|GUEST)(?:\s*[Nn]ame)?s?[ \t]*[:\-]?[ \t]*(?:\d\.[ \t]*)?(?:(?:MR|MRS|MS|MISS|MSTR|DR|Mr|Mrs|Ms|Miss|Mstr|Dr)\.?[ \t]+)?([A-Z][A-Za-z]+(?:[ \t][A-Z][A-Za-z]+){1,3})/g)) {
      if (/\b(?:Details|Information|Name|Type|Adult)\b/.test(m[1])) continue;
      add(m[1], m.index!);
    }
  }
  return out;
}

function allowance(seg: string): string | undefined {
  if (/no\s+free|not\s+included|no\s+(?:checked\s+)?baggage|\b0\s*kg\b|\bnil\b/i.test(seg.slice(0, 70))) return 'Not included';
  const pcs = seg.match(/(\d+)\s*(?:x\s*)?(?:pieces?|pcs?|PC)\b/i)?.[1];
  const kg = seg.match(/(\d+(?:\.\d)?)\s*kgs?\b/i)?.[1];
  if (!pcs && !kg) return undefined;
  return [pcs && `${pcs} piece${+pcs > 1 ? 's' : ''}`, kg && `${kg} kg${pcs ? (/\btotal\b/i.test(seg) ? ' total' : ' each') : ''}`].filter(Boolean).join(' · ');
}

function findBaggage(t: string): Trip['baggage'] | undefined {
  const grab = (re: RegExp) => {
    for (const m of t.matchAll(re)) {
      const seg = t.slice(m.index! + m[0].length, m.index! + m[0].length + 110).split(/\b(?:carry-?on|cabin|hand|checked|check-?in|personal\s+item)\b/i)[0];
      const v = allowance(seg);
      if (v) return v;
    }
    return undefined;
  };
  const cabin = grab(/\b(?:carry-?on|cabin|hand)\s*(?:baggage|bag|luggage)?\b/gi);
  let checked = grab(/\b(?:checked|check-?in)\s*(?:baggage|bag|luggage)\b(?!\s*:)/gi);
  // Extra baggage bought with the ticket ("Additional Baggage Allowance (Purchased) … Checked Baggage: 1 piece, 30 kg total").
  const extra = /(?:additional|extra|purchased|pre-?paid|excess)\s+(?:baggage|luggage)|baggage[^\n]{0,30}\(purchased\)/i.test(t)
    ? t.match(/(?:checked|check-?in)\s+(?:baggage|bag|luggage)\s*:\s*([^\n]{0,60})/i)?.[1] : undefined;
  const bought = extra ? allowance(extra) : undefined;
  if (bought) checked = !checked || checked === 'Not included' ? `${bought} (purchased)` : `${checked} + ${bought} purchased`;
  const personal = grab(/\bpersonal\s+item\b/gi);
  return cabin || checked || personal ? { cabin, checked, personal } : undefined;
}

function findSeats(t: string): string[] {
  return [...t.matchAll(/\bseat(?:\s*(?:no\.?|number))?\s*[:\-]?\s*(\d{1,2}[A-K])\b/gi)].map(m => m[1].toUpperCase());
}

function findAmount(t: string) {
  const cur = dominantCurrency(t);
  const m = t.match(/(?:grand\s+total|total\s+(?:price|amount|paid|fare|cost)|amount\s+paid|you\s+paid|total\s+charged|total)\s*(?:\([^)]*\))?\s*[:\-]?\s*([^\n]{0,40})/i);
  const v = m ? parseMoney(m[1], cur) : undefined;
  if (v) return v;
  return allMoney(t).sort((a, b) => b.amount - a.amount)[0];
}

const cellsOf = (l: string) => l.split(/\s{3,}|\t/).map(c => c.trim()).filter(Boolean);
const REF_HEAD = /\b(?:PNR|booking\s+ref(?:erence)?|airline\s+(?:booking\s+)?(?:ref(?:erence)?|PNR|confirmation|locator)|record\s+locator|reservation\s+code|confirmation\s+code)\b/i;
const isRef = (v: string) => /^[A-Z0-9]{5,8}$/.test(v) && /[A-Z]/.test(v) && !STOP.has(v);

/** Airline references printed as a table: a header row ("Name | Class | E-ticket No. | Airline
 *  Booking Reference", the label often wrapped onto the next lines) and value rows below it. */
function tableRefs(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = cellsOf(lines[i]);
    if (cols.length < 2) continue;
    let j = i + 1;
    let wrap = '';
    while (j < lines.length && j <= i + 3 && cellsOf(lines[j]).length === 1 && lines[j].trim().split(/\s+/).length <= 3 && !/\d/.test(lines[j]) && !/[A-Z0-9]{6}/.test(lines[j]) && /^[A-Z][a-z.()]*(?:\s+[A-Za-z.()]+)*$/.test(lines[j].trim())) { wrap += ' ' + lines[j].trim(); j++; }
    const head = cols.map((c, k) => (k === cols.length - 1 ? c + wrap : c));
    const k = head.findIndex(c => REF_HEAD.test(c));
    if (k < 0) continue;
    for (let r = j; r < Math.min(lines.length, j + 8); r++) {
      const row = cellsOf(lines[r]);
      if (row.some(c => REF_HEAD.test(c) || /^name$/i.test(c))) break;     // the next table
      if (row.length !== cols.length) continue;
      const v = row[k];
      if (isRef(v) && !out.includes(v)) out.push(v);
    }
  }
  return out;
}

/** "Kolkata - Abu Dhabi" / "DEL → DXB" headings split an itinerary into one-way journeys, each
 *  with its own airline reference and e-tickets when the outbound and return are separate tickets. */
interface Journey { from: string; to: string; pnrs: string[]; tickets: string[]; text: string }
export function journeySections(text: string): Journey[] {
  const lines = text.split(/\r?\n/);
  const heads: { at: number; from: string; to: string }[] = [];
  lines.forEach((l, i) => {
    const t = l.replace(/\s+/g, ' ').trim();
    if (t.length > 70 || /\d{1,2}:\d{2}/.test(t)) return;
    const m = t.match(/^(?:(?:outbound|return|onward|departure|inbound)\s*(?:flight|journey)?\s*[:\-]?\s*)?([A-Za-z][A-Za-z .()'-]{1,40}?)\s+(?:-|→|->|to|✈)\s+([A-Za-z][A-Za-z .()'-]{1,40})$/i);
    if (!m) return;
    const a = airportFrom(m[1]), b = airportFrom(m[2]);
    if (a && b && cityOf(a) !== cityOf(b)) heads.push({ at: i, from: a, to: b });
  });
  const out: Journey[] = [];
  heads.forEach((h, n) => {
    const body = lines.slice(h.at + 1, heads[n + 1]?.at ?? lines.length);
    const txt = body.join('\n');
    const pnrs = [...new Set([...tableRefs(body), ...findPnrs(txt)])];
    const tickets = findTickets(txt);
    const same = out.find(j => j.from === h.from && j.to === h.to);
    if (same) { pnrs.forEach(p => !same.pnrs.includes(p) && same.pnrs.push(p)); tickets.forEach(t => !same.tickets.includes(t) && same.tickets.push(t)); same.text += '\n' + txt; }
    else out.push({ from: h.from, to: h.to, pnrs, tickets, text: txt });
  });
  return out;
}

/** Legs grouped into one-way journeys: a stop longer than 24 h (or going back) starts a new one. */
export function journeysOf(legs: FlightLeg[]): FlightLeg[][] {
  const groups: FlightLeg[][] = [];
  legs.forEach((l, i) => {
    const prev = legs[i - 1];
    const gap = prev ? utcMin(l.depart, l.from) - utcMin(prev.arrive ?? prev.depart, prev.to) : Infinity;
    const back = prev && groups[groups.length - 1].some(x => cityOf(x.from) === cityOf(l.to));
    if (!prev || gap > 24 * 60 || back) groups.push([l]); else groups[groups.length - 1].push(l);
  });
  return groups;
}

/** The trip's baggage when every flight has the same allowance (else each flight shows its own). */
function uniformBaggage(legs: FlightLeg[]): Trip['baggage'] | undefined {
  const keys = legs.map(l => JSON.stringify(l.baggage ?? null));
  if (!legs.length || new Set(keys).size !== 1 || !legs[0].baggage) return undefined;
  const b = legs[0].baggage;
  legs.forEach(l => { delete l.baggage; });
  return b;
}

/** Bump when the ticket reader improves: trips with attached tickets are re-read on the phone. */
export const PARSER_V = 4;

/** Read a flight booking from the email body plus its attachment texts. Returns null if no leg was found. */
export function parseFlightBooking(input: string[]): FlightBooking | null {
  const sources = input.map(normalizeGlyphs);
  const all = sources.join('\n');
  // Each source separately (the body and the PDF usually repeat the itinerary), merged by flight + date.
  const legs: FlightLeg[] = [];
  for (const src of sources) {
    for (const l of parseSource(src)) {
      const same = legs.find(x => (l.number && x.number === l.number && x.depart.slice(0, 10) === l.depart.slice(0, 10)) || (x.from === l.from && x.to === l.to && x.depart === l.depart));
      if (!same) legs.push(l);
      else for (const [k, v] of Object.entries(l)) if (v != null && (same as any)[k] == null) (same as any)[k] = v;
    }
  }
  if (!legs.length) return null;
  legs.sort((a, b) => utcMin(a.depart, a.from) - utcMin(b.depart, b.from));

  const tickets = findTickets(all);
  const passengers = findPassengers(all);
  passengers.forEach((p, i) => { p.eticket ??= tickets[i]; });
  if (!passengers.length && tickets.length) {
    // Separate tickets out and back belong to the same people: count travellers per journey.
    const per = sources.flatMap(journeySections).filter(j => j.tickets.length).map(j => j.tickets.length);
    const n = per.length > 1 && per.every(x => x === per[0]) ? per[0] : tickets.length;
    for (let i = 0; i < n; i++) passengers.push({ name: `Passenger ${i + 1}`, eticket: tickets[i] });
  }
  const seats = findSeats(all);
  if (seats.length === legs.length) legs.forEach((l, i) => { l.seat = seats[i]; });
  else if (seats.length && passengers.length === 1) legs[0].seat = seats[0];

  // Airline references per one-way journey (different airlines / tickets out and back).
  const groups = journeysOf(legs);
  const sections = sources.flatMap(journeySections);
  const city = (c: string) => cityOf(c).toLowerCase();
  groups.forEach((g, gi) => {
    const from = g[0].from, to = g[g.length - 1].to;
    const sec = sections.find(s => s.pnrs.length && city(s.from) === city(from) && city(s.to) === city(to))
      ?? sections.find(s => s.pnrs.length && (city(s.from) === city(from) || city(s.to) === city(to)))
      ?? (sections.filter(s => s.pnrs.length).length === groups.length ? sections.filter(s => s.pnrs.length)[gi] : undefined);
    if (sec) g.forEach(l => { l.pnr ??= sec.pnrs[0]; });
    const tk = sections.find(s => s.tickets.length && city(s.from) === city(from) && city(s.to) === city(to));
    if (tk) g.forEach(l => { l.etickets ??= tk.tickets; });
    // Baggage allowance printed under this journey's heading (it can differ out and back).
    const own = sections.filter(s => city(s.from) === city(from) && city(s.to) === city(to)).map(s => s.text).join('\n');
    const bag = own ? findBaggage(own) : undefined;
    if (bag) g.forEach(l => { l.baggage ??= bag; });
  });
  const labelled = [...new Set([...tableRefs(all.split(/\r?\n/)), ...findPnrs(all)])];
  if (!legs.some(l => l.pnr) && labelled.length > 1) {
    if (groups.length === labelled.length) groups.forEach((g, i) => g.forEach(l => { l.pnr = labelled[i]; }));
    else if (legs.length === labelled.length) legs.forEach((l, i) => { l.pnr = labelled[i]; });
  }
  const legPnrs = [...new Set(legs.map(l => l.pnr).filter((x): x is string => !!x))];
  const pnr = legPnrs.length ? legPnrs.join(', ') : labelled.length ? labelled.join(', ') : findPnr(all);
  // One reference for the whole booking: no need to repeat it on every flight.
  if (legPnrs.length === 1 && legs.every(l => l.pnr === legPnrs[0])) legs.forEach(l => { delete l.pnr; });
  const tix = [...new Set(legs.flatMap(l => l.etickets ?? []))];
  // Per-journey e-tickets matter when journeys differ (one has a ticket number, the other another or none).
  const ticketSets = groups.map(g => JSON.stringify(g[0].etickets ?? []));
  if (tix.length <= passengers.length && new Set(ticketSets).size <= 1) legs.forEach(l => { delete l.etickets; });
  else for (const t of tix) if (!passengers.some(p => p.eticket === t || p.etickets?.includes(t))) { const p = passengers.find(x => x.eticket); if (p) (p.etickets ??= [p.eticket!]).push(t); }
  const money = findAmount(all);
  const cancelled = /\b(?:booking|flight|reservation|ticket)\s+(?:has\s+been\s+|is\s+)?cancel{1,2}ed\b|cancel{1,2}ation\s+confirm/i.test(all) || legs.every(l => l.cancelled);
  const changed = /schedule\s+change|time\s+change|flight\s+(?:has\s+been\s+|was\s+)?(?:changed|rescheduled|re-?timed|delayed)|reschedul|new\s+(?:departure|flight)\s+time|revised\s+itinerary/i.test(all);
  return {
    legs, pnr, bookingNo: findBookingNo(all), passengers,
    baggage: uniformBaggage(legs) ?? (legs.some(l => l.baggage) ? undefined : findBaggage(all)), amount: money?.amount, currency: money?.currency,
    status: cancelled ? 'cancelled' : changed ? 'changed' : 'confirmed'
  };
}

/** Turn a booking into a Trip draft (summary fields filled from the legs). */
export function bookingToTrip(b: FlightBooking, provider: string): Omit<Trip, 'id' | 'source' | 'createdAt'> {
  const legs = b.legs;
  const first = legs[0], last = legs[legs.length - 1];
  const round = legs.length > 1 && last.to === first.from;
  // Destination: where the longest stop happens (for a round trip), else the final arrival.
  let dest = last.to;
  if (round) {
    let gap = -1;
    for (let i = 0; i + 1 < legs.length; i++) {
      const g = utcMin(legs[i + 1].depart, legs[i + 1].from) - utcMin(legs[i].arrive ?? legs[i].depart, legs[i].to);
      if (g > gap) { gap = g; dest = legs[i].to; }
    }
  }
  return {
    mode: 'flight',
    title: `${cityOf(first.from)} → ${cityOf(dest)}${round ? ' · return' : ''}`,
    carrier: first.carrier ?? provider, number: first.number, pnr: b.pnr ?? b.bookingNo,
    from: first.from, to: dest, start: first.depart, end: last.arrive ?? last.depart, seat: first.seat ?? b.passengers[0]?.seat,
    legs, passengers: b.passengers, baggage: b.baggage, bookingNo: b.bookingNo, provider,
    amount: b.amount, currency: b.currency, status: b.status, parsedV: PARSER_V
  };
}

export const fmtMinutes = (m?: number) => (m == null ? '' : `${Math.floor(m / 60)}h ${pad(m % 60)}m`);

/** Merge a newer booking email into an existing trip; returns the list of human-readable changes. */
export function mergeTrip(old: Trip, inc: Partial<Trip>, at: string): string[] {
  const notes: string[] = [];
  const hhmm = (s?: string) => (s && s.length > 10 ? s.slice(11, 16) : '');
  if (inc.legs?.length) {
    const prev = old.legs ?? [];
    for (const l of inc.legs) {
      const o = prev.find(x => (l.number && x.number === l.number) || (x.from === l.from && x.to === l.to));
      if (!o) { if (prev.length) notes.push(`New flight ${l.number ?? ''} ${l.from}→${l.to} on ${l.depart.slice(0, 10)}`.replace(/\s+/g, ' ')); continue; }
      if (o.depart !== l.depart) notes.push(`${l.number ?? `${l.from}→${l.to}`} departure ${o.depart.slice(0, 10) !== l.depart.slice(0, 10) ? `${o.depart.slice(0, 10)} ${hhmm(o.depart)} → ${l.depart.slice(0, 10)} ${hhmm(l.depart)}` : `${hhmm(o.depart)} → ${hhmm(l.depart)}`}`);
      if (l.arrive && o.arrive && o.arrive !== l.arrive) notes.push(`${l.number ?? `${l.from}→${l.to}`} arrival ${hhmm(o.arrive)} → ${hhmm(l.arrive)}`);
      if (l.number && o.number && o.number !== l.number) notes.push(`Flight ${o.number} → ${l.number}`);
      if (l.seat && o.seat !== l.seat) notes.push(`Seat on ${l.number ?? l.from} ${o.seat ? `${o.seat} → ` : ''}${l.seat}`);
      if (l.cancelled && !o.cancelled) notes.push(`${l.number ?? `${l.from}→${l.to}`} cancelled`);
      // Keep detail the new email doesn't repeat (terminals, aircraft, cabin) — but never an old
      // airline reference / ticket / baggage when the new copy states them for the booking.
      const fresh = new Set<string>(inc.pnr ? ['pnr', 'etickets'] : []);
      if (inc.baggage || inc.legs.some(x => x.baggage)) fresh.add('baggage');
      for (const [k, v] of Object.entries(o)) if ((l as any)[k] == null && v != null && !fresh.has(k)) (l as any)[k] = v;
    }
    // A partial update email (one leg) must not drop the other legs.
    const merged = [...inc.legs, ...prev.filter(o => !inc.legs!.some(l => (l.number && o.number === l.number && o.depart.slice(0, 10) === l.depart.slice(0, 10)) || (l.number && o.number === l.number) || (o.from === l.from && o.to === l.to)))];
    merged.sort((a, b) => a.depart.localeCompare(b.depart));
    old.legs = merged;
    old.start = merged[0].depart;
    old.end = merged[merged.length - 1].arrive ?? merged[merged.length - 1].depart;
    old.number = merged[0].number ?? old.number;
  }
  if (inc.status === 'cancelled' && old.status !== 'cancelled') notes.push('Booking cancelled');
  if (inc.status && (inc.status !== 'confirmed' || !old.status)) old.status = inc.status === 'changed' && !notes.length ? old.status ?? 'confirmed' : inc.status;
  if (notes.length && old.status === 'confirmed') old.status = 'changed';
  // Fill identifiers and extras without overwriting what we already know.
  for (const k of ['pnr', 'bookingNo', 'amount', 'currency', 'checkInUrl', 'provider'] as const) if (inc[k] != null && old[k] == null) (old as any)[k] = inc[k];
  // A full itinerary (flights listed) is the latest truth for references and baggage.
  if (inc.legs?.length && inc.pnr && old.pnr !== inc.pnr) old.pnr = inc.pnr;
  if (inc.legs?.some(l => l.baggage)) old.baggage = inc.baggage;
  else if (inc.baggage) old.baggage = { ...old.baggage, ...Object.fromEntries(Object.entries(inc.baggage).filter(([, v]) => v)) };
  if (inc.passengers?.length) {
    const ps = old.passengers ?? [];
    for (const p of inc.passengers) {
      const o = ps.find(x => x.name === p.name || (p.eticket && x.eticket === p.eticket));
      if (o) {
        o.eticket ??= p.eticket;
        // Train status changes (waitlist → RAC → confirmed, berth allotted) are news.
        if (p.status && o.status && p.status !== o.status) notes.push(`${o.name}: ${o.status} → ${p.status}${p.seat ? ` ${p.seat}` : ''}`);
        if (p.status) o.status = p.status;
        o.seat = p.status ? p.seat ?? o.seat : o.seat ?? p.seat;
      } else if (!/^Passenger \d/.test(p.name) || !ps.length) ps.push(p);
    }
    old.passengers = ps;
  }
  if (inc.sourceText) old.sourceText = [old.sourceText, inc.sourceText].filter(Boolean).join('\n\f\n').slice(-120000);
  if (inc.parsedV) old.parsedV = inc.parsedV;
  if (inc.files?.length) old.files = [...(old.files ?? []), ...inc.files.filter(f => !(old.files ?? []).some(o => o.name === f.name))];
  if (notes.length) old.updates = [...(old.updates ?? []), ...notes.map(note => ({ at, note }))];
  return notes;
}

/** Does an incoming trip refer to an existing one (same PNR / booking no / same flight on the same day)? */
export function sameTrip(t: Trip, e: Partial<Trip>): boolean {
  const refs = (x?: string) => (x ?? '').split(/\s*,\s*/).filter(Boolean);
  if (e.pnr && (refs(e.pnr).some(r => refs(t.pnr).includes(r) || t.legs?.some(l => l.pnr === r)) || t.bookingNo === e.pnr)) return true;
  if (e.bookingNo && (t.bookingNo === e.bookingNo || t.pnr === e.bookingNo)) return true;
  if (e.legs?.length && t.legs?.length) return e.legs.some(l => l.number && t.legs!.some(x => x.number === l.number && x.depart.slice(0, 10) === l.depart.slice(0, 10)));
  return !!(e.number && t.number === e.number && e.start && t.start && t.start.slice(0, 10) === e.start.slice(0, 10));
}

/** Legs of a trip; older single-segment trips count as one leg. */
export function legsOf(t: Trip): FlightLeg[] {
  if (t.legs?.length) return t.legs;
  if (!t.from || !t.to || t.mode === 'hotel' || t.mode === 'event') return [];
  return [{ from: t.from, to: t.to, depart: t.start ?? '', arrive: t.end, number: t.number, carrier: t.carrier, seat: t.seat }];
}

/** Last day of a trip: its end, or the last leg's arrival/departure (a return flight in the same booking counts). */
export function tripLastDay(t: Trip): string {
  const legs = legsOf(t).filter(l => !l.cancelled);
  return [t.end, t.start, ...legs.flatMap(l => [l.depart, l.arrive])].filter((x): x is string => !!x).map(x => x.slice(0, 10)).sort().pop() ?? '';
}
/** Still ahead (or under way): any flight/stay left on or after today. */
export const tripUpcoming = (t: Trip, today: string) => t.status !== 'cancelled' && tripLastDay(t) >= today;
/** The next flight still to fly (today or later), if the trip has legs. */
export function nextLeg(t: Trip, today: string): FlightLeg | undefined {
  return legsOf(t).filter(l => !l.cancelled && !!l.depart && l.depart.slice(0, 10) >= today).sort((a, b) => a.depart.localeCompare(b.depart))[0];
}
/** When the trip next needs you: the next leg's departure, else its start. */
export const tripNextDate = (t: Trip, today: string) => nextLeg(t, today)?.depart ?? t.start ?? '';
