// Anything a person shares with Navras or uploads — a PDF or a photo/screenshot, from WhatsApp, Files,
// email or any screen — goes through here. Navras works out what it is and files it on the right card:
// a flight, train, bus or hotel booking (Travel), an event ticket (Events), a card statement, bill,
// receipt or subscription, an insurance policy or an ID (Notes), a fund statement (Investments).
//
//   1. Read the document: its text (from the PDF, or text recognition on the phone for photos and
//      scanned PDFs), and its entry codes (decoded, never cut out of the page — see codes.ts).
//   2. Navras's built-in readers make their reading (exact for the formats they know).
//   3. Navras's engine reviews the document on its own: what it is and its details. Every value it
//      gives must be printed in the document, or it is dropped.
//   4. They agree → filed. They disagree → the reading the document fully supports wins. Neither is
//      sure → it waits in Review with the best reading and where Navras thinks it belongs; it is never
//      turned into a note and never lost.

import type { EntityType, PendingItem, SectionId, SourceRef, IdentityProfile, Trip, FlightLeg } from '../types';
import { checkResult, numbersIn, datesIn, dayMonthIn, type EngineResult } from '../engine';
import { extractPdfText, renderPdfPages, type PdfCell } from './pdf';
import { parseEventTicket, looksLikeEventTicket, ticketLineOnPage, providerOf } from './eventticket';
import { readPolicy } from './policy';
import { reviewReading, type ReviewHooks, type ReviewStatus } from './review';
import { readIdFields } from './ids';
import { groundId } from '../docgrounding';
import { policyFromFile } from './insurance';
import { codesFromPdf, codesFromImage, entryCodes, type EntryCode } from './codes';
import { randomId } from '../crypto';
import { parseBcbp, dateOfDay } from './bcbp';

/** What the engine says about a document (the mail form plus trips, policies and IDs). */
export interface FileResult extends Omit<EngineResult, 'kind'> {
  kind: string;
  travel_mode?: string; legs?: { flight_number?: string; from_airport?: string; to_airport?: string; depart?: string; arrive?: string; seat?: string }[];
  train_number?: string; from_station?: string; to_station?: string; arrive?: string; coach?: string; seat?: string;
  hotel_name?: string; address?: string; check_in?: string; check_out?: string;
  insurer?: string; policy_kind?: string; policy_no?: string; insured?: string; sum_insured?: number; sum_insured_currency?: string; premium_currency?: string; premium?: number; frequency?: string; start?: string; renewal?: string; nominee?: string;
  id_type?: string; id_number?: string; holder_name?: string; valid_from?: string; valid_to?: string;
}
export type FileReader = (name: string, text: string) => Promise<FileResult | undefined>;

export type DocType = EntityType | 'policy' | 'iddoc';
export interface Reading { type: DocType; section: SectionId; data: Record<string, any>; summary: string; complete: boolean; missing: string[]; by: 'navras' | 'engine' | 'both' }
export interface DocumentRead { text: string; cells?: PdfCell[]; password?: string; locked?: boolean; codes: EntryCode[]; readings: Reading[]; engine?: Reading; engineKind?: string; chosen?: Reading; note?: string; checked?: ReviewStatus; corrected?: string[]; mustWait?: boolean }

export interface RouteCtx {
  identity: IdentityProfile;
  saveBlob?: (bytes: Uint8Array) => Promise<string>;
  ocr?: (image: Blob) => Promise<string>;
  readFile?: FileReader;
  /** What the person said it is (the form they attached it in). */
  expect?: 'event' | 'travel';
  /** The built-in readers for statements, bills, trips and funds (pipeline.ts), passed in to avoid a cycle. */
  builtIn: (text: string, name: string, cells?: PdfCell[]) => PendingItem[];
  /** The check before saving: learned formats, else the engine's review (review.ts). */
  hooks?: ReviewHooks;
}

export const isImageFile = (name: string, type: string) => /^image\//i.test(type) || /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i.test(name);
export const isPdfFile = (name: string, type: string) => /pdf/i.test(type) || /\.pdf$/i.test(name);
const nonNull = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
const flat = (s: string) => s.toUpperCase().replace(/[\s\-]+/g, '');
const SECTION: Record<DocType, SectionId> = { card: 'money', bill: 'bills', subscription: 'subscriptions', holding: 'investments', trip: 'travel', ticket: 'travel', person: 'people', note: 'notes', order: 'orders', locked: 'notes', policy: 'notes', iddoc: 'notes' };

// ---------------------------------------------------------------- 1. text

/** The document's text: from the PDF, or read on the phone from the picture (photos, scanned PDFs). */
export async function documentText(file: { name: string; type: string; bytes: Uint8Array }, identity: IdentityProfile, ocr?: (b: Blob) => Promise<string>): Promise<{ text: string; cells?: PdfCell[]; password?: string; locked?: boolean; pages?: number }> {
  if (isPdfFile(file.name, file.type)) {
    const r = await extractPdfText(file.bytes, identity);
    if (r.locked) return { text: '', locked: true };
    let text = r.text;
    // A scanned PDF has pictures, not text: its pages are read like photos.
    if (text.replace(/\s/g, '').length < 80 && ocr && typeof document !== 'undefined') {
      const pages = await renderPdfPages(file.bytes, r.usedPassword, 3, 2).catch(() => [] as Blob[]);
      const parts: string[] = [];
      for (const p of pages) parts.push(await ocr(p).catch(() => ''));
      text = [text, ...parts].join('\n').trim();
    }
    return { text, cells: r.cells, password: r.usedPassword, pages: r.pages };
  }
  if (isImageFile(file.name, file.type) && ocr) return { text: await ocr(new Blob([file.bytes as BlobPart], { type: file.type || 'image/jpeg' })).catch(() => '') };
  return { text: '' };
}

// ---------------------------------------------------------------- 2. Navras's own readers

const complete = (type: DocType, d: Record<string, any>): string[] => {
  const miss: string[] = [];
  if (type === 'trip') {
    if (d.mode === 'hotel') { if (!d.title) miss.push('title'); if (!d.start) miss.push('start'); }
    else if (!(d.legs?.length || (d.from && d.to) || /→/.test(d.title ?? ''))) miss.push('route');
    if (!d.start && !d.legs?.length && d.mode !== 'hotel') miss.push('start');
  }
  if (type === 'ticket') { if (!d.title) miss.push('title'); if (!d.start) miss.push('start'); }
  if (type === 'card') { if (d.outstanding == null) miss.push('outstanding'); if (!d.dueDate && d.outstanding !== 0) miss.push('dueDate'); }
  if (type === 'bill') { if (d.amount == null) miss.push('amount'); if (!d.dueDate && !d.paid) miss.push('dueDate'); }
  if (type === 'subscription') { if (d.amount == null) miss.push('amount'); }
  if (type === 'policy') { if (!d.insurer) miss.push('insurer'); if (!d.policyNo && !d.renewal) miss.push('policyNo'); }
  if (type === 'iddoc') { if (!d.type) miss.push('type'); if (!d.number && !d.validTo) miss.push('number'); }
  if (type === 'holding') { if (!d.name || d.units == null) miss.push('units'); }
  if (type === 'order') { if (!d.merchant) miss.push('merchant'); }
  if (type === 'note') miss.push('kind');
  return miss;
};
const reading = (type: DocType, data: Record<string, any>, summary: string, by: Reading['by']): Reading => {
  const d = nonNull(data), missing = complete(type, d);
  return { type, section: SECTION[type], data: d, summary, complete: !missing.length, missing, by };
};
const ticketSummary = (d: Record<string, any>) => `${d.title}${d.start ? ` · ${String(d.start).replace('T', ' ')}` : ''}${d.venue ? ` · ${String(d.venue).split(',')[0]}` : ''}`;
const POLICY_HINT = /\b(policy\s*(no|number|schedule|certificate)|insur(ance|er|ed)|sum\s+(insured|assured)|premium|nominee)\b/i;
const ID_HINT = /\b(passport|emirates\s*id|identity\s+card|aadhaar|permanent\s+account\s+number|driving\s+licen[cs]e|residence\s+permit|visa|voter|date\s+of\s+(birth|expiry)|nationality)\b/i;

export function builtInReadings(text: string, name: string, cells: PdfCell[] | undefined, builtIn: RouteCtx['builtIn']): Reading[] {
  const out: Reading[] = [];
  if (!text.trim()) return out;
  for (const d of builtIn(text, name, cells)) {
    if (d.entity.type === 'note' || d.locked) continue;
    // A "trip" with no flights and no route is the general reader guessing (from a file name, a date): not a reading.
    if (d.entity.type === 'trip' && !d.entity.data.legs?.length && !(d.entity.data.from && d.entity.data.to)) continue;
    out.push(reading(d.entity.type, d.entity.data, d.summary, 'navras'));
  }
  // For a document someone chose to share, two ticket signs are enough to try the ticket reader; its
  // reading counts only when it found the event's name and date (and the engine's review still applies).
  if (looksLikeEventTicket(text, 2)) {
    const ev = parseEventTicket(text, cells, name);
    // The ticket reader knows ticket layouts: its reading replaces the general reader's guess at one.
    if (ev) { ev.title = tidy(ev.title) ?? ev.title; ev.seats = seatOrNot(ev.seats); for (let i = out.length - 1; i >= 0; i--) if (out[i].type === 'ticket') out.splice(i, 1); out.unshift(reading('ticket', { ...ev }, ticketSummary(ev), 'navras')); }
  }
  if (POLICY_HINT.test(text)) {
    const p = readPolicy(text, cells);
    if (p.insurer || p.policyNo) out.push(reading('policy', p, `${p.insurer ?? 'Insurance'} policy${p.policyNo ? ` · ${p.policyNo}` : ''}`, 'navras'));
  }
  // An ID document is a short card or page. A policy schedule, statement or letter mentions IDs
  // (Aadhaar, date of birth, residence permit) without being one.
  const isPolicy = out.some(r => r.type === 'policy' && r.data.policyNo && r.data.insurer);
  if (ID_HINT.test(text) && !isPolicy && text.length < 8000) {
    const i = readIdFields(text);
    if (i.type && (i.number || i.validTo)) out.push(reading('iddoc', i, `${i.type}${i.number ? ` · ${i.number}` : ''}`, 'navras'));
  }
  return out;
}

// ---------------------------------------------------------------- 3. the engine's review

/** "18:30", "6:30 PM", "1830 hrs": is this time of day printed in the document? */
export function timePrinted(text: string, hhmm: string): boolean {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const mm = String(m).padStart(2, '0');
  const h12 = h % 12 || 12, ap = h < 12 ? 'a' : 'p';
  return new RegExp(`(?<![\\d:])0?${h}[:.h]${mm}(?!\\d)|(?<![\\d:])${String(h).padStart(2, '0')}${mm}\\s*(?:hrs?|h)\\b|(?<![\\d:])0?${h12}[:.]${mm}\\s*${ap}\\.?m|(?<![\\d:])0?${h12}\\s*${ap}\\.?m`, 'i').test(text);
}
/** A start time not printed in the document: keep the day only. An end time not printed: leave it out. */
const startAt = (text: string, v?: string) => (v && v.length > 10 && !timePrinted(text, v.slice(11, 16)) ? v.slice(0, 10) : v);
const endAt = (text: string, v?: string) => (v && v.length > 10 && !timePrinted(text, v.slice(11, 16)) ? undefined : v);
/** Leading symbols that text recognition makes of icons ("Ⓐ" read as "®"). */
const tidy = (s?: string) => s?.replace(/^[^\p{L}\p{N}"'(]+/u, '').trim() || undefined;
/** A ticket count ("1 of 2") is not a seat. */
const seatOrNot = (s?: string) => (s && !/^\s*\d+\s*(?:of|\/)\s*\d+\s*$/i.test(s) ? s : undefined);

/** The engine's reading as an item — only what the document itself shows. */
export function engineReading(r: FileResult, text: string, name: string): Reading | undefined {
  const c = checkResult(r as EngineResult, text).result as FileResult;
  const F = flat(text), dates = datesIn(text);
  const inText = (v?: string) => !!v && F.includes(flat(v));
  const words = (v?: string) => { if (!v) return false; const ws = v.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && /[a-z]/.test(w)); const t = text.toLowerCase(); return ws.length > 0 && ws.filter(w => t.includes(w)).length >= Math.ceil(ws.length * 0.6); };
  const onDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}/.test(v) && (dates.has(v.slice(0, 10)) || dayMonthIn(text, v));
  const company = r.company && words(r.company) ? r.company : undefined;
  const nums = numbersIn(text);
  const money = (v?: number) => (v != null && nums.has(Math.round(v * 100)) ? v : undefined);
  switch (r.kind) {
    case 'travel': {
      const mode = (['flight', 'train', 'bus', 'hotel'] as const).find(m => m === r.travel_mode) ?? (r.hotel_name || r.check_in ? 'hotel' : r.train_number ? 'train' : 'flight');
      const pnr = inText(r.pnr) ? r.pnr : inText(r.booking_ref) ? r.booking_ref : undefined;
      if (mode === 'hotel') {
        const d = { mode, title: words(r.hotel_name) ? r.hotel_name : company, to: words(r.address) ? r.address : undefined, start: onDate(r.check_in) ? startAt(text, r.check_in) : undefined, end: onDate(r.check_out) ? endAt(text, r.check_out) : undefined, pnr, provider: company, amount: money(r.amount), currency: r.currency };
        return reading('trip', d, `${d.title ?? 'Hotel stay'}${d.start ? ` · ${String(d.start).slice(0, 10)}` : ''}`, 'engine');
      }
      if (mode === 'flight') {
        const legs: FlightLeg[] = (r.legs?.length ? r.legs : [{ flight_number: r.flight_number, from_airport: r.from_airport, to_airport: r.to_airport, depart: r.depart, arrive: r.arrive, seat: r.seat }])
          .filter(l => l.from_airport && l.to_airport && inText(l.from_airport) && inText(l.to_airport) && onDate(l.depart) && (!l.flight_number || inText(l.flight_number)))
          .map(l => nonNull({ from: l.from_airport!, to: l.to_airport!, depart: startAt(text, l.depart)!, arrive: onDate(l.arrive) ? endAt(text, l.arrive) : undefined, number: l.flight_number, seat: l.seat && inText(l.seat) ? l.seat : undefined, carrier: company, pnr }) as FlightLeg);
        const d = { mode, title: legs.length ? `${legs[0].from} → ${legs[legs.length - 1].to}` : undefined, carrier: company, provider: company, pnr, start: legs[0]?.depart, number: legs[0]?.number, from: legs[0]?.from, to: legs[legs.length - 1]?.to, legs, amount: money(r.amount), currency: r.currency, travelType: r.travel_type };
        return reading('trip', d, `${d.title ?? 'Flight'}${legs[0]?.number ? ` · ${legs[0].number}` : ''}${d.start ? ` · ${d.start.slice(0, 10)}` : ''}`, 'engine');
      }
      const from = words(r.from_station) ? r.from_station : undefined, to = words(r.to_station) ? r.to_station : undefined;
      const d = { mode, title: from && to ? `${from} → ${to}` : undefined, from, to, number: inText(r.train_number) ? r.train_number : undefined, carrier: company, provider: company, pnr, start: onDate(r.depart) ? startAt(text, r.depart) : undefined, end: onDate(r.arrive) ? endAt(text, r.arrive) : undefined, seat: [r.coach, r.seat].filter(x => x && inText(x)).join(' / ') || undefined, amount: money(r.amount), currency: r.currency };
      return reading('trip', d, `${d.title ?? (mode === 'train' ? 'Train' : 'Bus')}${d.number ? ` · ${d.number}` : ''}${d.start ? ` · ${d.start.slice(0, 10)}` : ''}`, 'engine');
    }
    case 'event_ticket': {
      const d = { kind: c.event_kind ?? 'other', title: tidy(words(c.event_name) ? c.event_name : words(c.title) ? c.title : undefined), provider: company ?? providerOf(`${text}\n${name}`), venue: words(c.venue) ? c.venue : undefined, start: startAt(text, c.event_start), seats: seatOrNot(c.seats && inText(c.seats.replace(/,.*/, '')) ? c.seats : undefined), quantity: c.quantity, ref: c.booking_ref, amount: c.amount ?? c.total_due, currency: c.currency };
      return reading('ticket', d, ticketSummary(d), 'engine');
    }
    case 'card_statement': {
      const d = { kind: 'credit_card', institution: company ?? c.company, last4: c.card_last4, currency: c.currency, outstanding: c.total_due, minDue: c.minimum_due, dueDate: c.due_date, statementDate: c.statement_date, limit: c.credit_limit };
      return reading('card', d, `${d.institution ?? 'Card'} statement`, 'engine');
    }
    case 'bill': case 'payment_receipt': {
      const paid = r.kind === 'payment_receipt' || c.paid;
      const d = { payee: company ?? c.company, amount: c.amount ?? c.total_due, currency: c.currency, dueDate: c.due_date, paid: paid || undefined, reference: inText(c.reference) ? c.reference : undefined, category: c.category ?? 'other' };
      return reading('bill', d, `${d.payee ?? 'Bill'}${paid ? ' · paid' : ''}`, 'engine');
    }
    case 'subscription': {
      const d = { merchant: company ?? c.company, plan: c.plan, amount: c.amount, currency: c.currency, cycle: c.cycle ?? 'monthly', validTill: c.valid_till, renewsOn: c.valid_till, active: true };
      return reading('subscription', d, `${d.merchant ?? 'Subscription'}`, 'engine');
    }
    case 'order': {
      const d = { merchant: company ?? c.company, items: c.items ?? name, status: c.order_status ?? 'ordered', orderId: inText(c.order_id) ? c.order_id : undefined, amount: c.amount, currency: c.currency, statusAt: new Date().toISOString() };
      return reading('order', d, `${d.merchant ?? 'Order'}: ${d.items}`, 'engine');
    }
    case 'insurance': {
      const p = policyFromFile(r, text);
      return reading('policy', p, `${p.insurer ?? 'Insurance'} policy${p.policyNo ? ` · ${p.policyNo}` : ''}`, 'engine');
    }
    case 'id_document': {
      const i = groundId({ type: r.id_type, number: r.id_number, name: r.holder_name, valid_from: r.valid_from, valid_to: r.valid_to }, text);
      return reading('iddoc', i, `${i.type ?? 'ID'}${i.number ? ` · ${i.number}` : ''}`, 'engine');
    }
    default: return undefined;
  }
}

// ---------------------------------------------------------------- 4. decide

const same = (a: Reading, b: Reading) => a.type === b.type && (a.type !== 'trip' || (a.data.mode === 'hotel') === (b.data.mode === 'hotel'));
/** The built-in reading (exact for formats it knows) with the engine's values filling its gaps. */
function merge(b: Reading, e: Reading, text: string): Reading {
  const data: Record<string, any> = { ...e.data, ...b.data };
  const an = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
  // A name or place the built-in reader cut short at a line break ("INOX: Forum Mall, Elgin") is taken
  // in full from the engine when it is the same text continued.
  for (const k of ['title', 'venue', 'to', 'insured', 'name'] as const) {
    const bv = b.data[k], ev = e.data[k];
    if (typeof bv === 'string' && typeof ev === 'string' && ev.length > bv.length && ev.length <= bv.length * 2.5 && an(ev).startsWith(an(bv))) data[k] = ev;
  }
  if (b.type === 'trip' && !b.data.legs?.length && e.data.legs?.length) data.legs = e.data.legs;
  // Same flights read both ways: each leg keeps the built-in values and takes what only the engine has
  // (a departure time the barcode doesn't carry, an arrival).
  if (b.type === 'trip' && b.data.legs?.length && e.data.legs?.length) data.legs = b.data.legs.map((l: FlightLeg) => {
    const m = e.data.legs.find((x: FlightLeg) => x.from === l.from && x.to === l.to);
    if (!m) return l;
    const out: Record<string, any> = { ...m, ...l };
    if (l.depart?.length === 10 && m.depart?.startsWith(l.depart) && m.depart.length > 10) out.depart = m.depart;
    return out;
  });
  if (b.type === 'trip' && data.legs?.[0]?.depart) data.start = data.legs[0].depart;
  // The currency the engine read, when printed in the document, wins over a guess.
  if (e.data.currency && data.currency !== e.data.currency && new RegExp(`\\b${e.data.currency}\\b`).test(text)) data.currency = e.data.currency;
  const r = reading(b.type, data, b.type === 'ticket' ? ticketSummary(data) : b.summary, 'both');
  return r;
}

/** Built-in readings in order of how specific they are; the person's own choice of form comes first. */
const RANK: DocType[] = ['ticket', 'trip', 'iddoc', 'policy', 'card', 'holding', 'subscription', 'bill', 'order'];
function best(rs: Reading[], expect?: RouteCtx['expect']): Reading | undefined {
  const want = expect === 'event' ? 'ticket' : expect === 'travel' ? 'trip' : undefined;
  return [...rs].sort((a, b) => Number(b.type === want) - Number(a.type === want) || Number(b.complete) - Number(a.complete) || RANK.indexOf(a.type) - RANK.indexOf(b.type))[0];
}

const KIND_WORD: Record<string, string> = { travel: 'a travel booking', event_ticket: 'an event ticket', card_statement: 'a card statement', bill: 'a bill', payment_receipt: 'a payment receipt', subscription: 'a subscription', insurance: 'an insurance policy', id_document: 'an ID document', investment: 'an investment statement', order: 'an order', bank_statement: 'a bank statement', loan: 'a loan statement', medical: 'a medical document', other: 'something else' };

export function decide(builtIns: Reading[], engine: Reading | undefined, engineKind: string | undefined, engineSure: boolean, expect: RouteCtx['expect'], text: string): { chosen?: Reading; note?: string } {
  const b = best(builtIns, expect);
  const bSame = engine ? builtIns.filter(x => same(x, engine)).sort((x, y) => Number(y.complete) - Number(x.complete))[0] : undefined;
  if (engine && bSame) return { chosen: merge(bSame, engine, text) };                                      // agree
  if (engine && engine.complete && engineSure) return { chosen: engine, note: b ? `Navras's readers first took this for ${b.summary}; the check found it is ${KIND_WORD[engineKind ?? ''] ?? engineKind}.` : undefined };
  if (b?.complete && (!engineKind || engineKind === 'other')) return { chosen: b };                        // no review available: the exact reader stands
  if (b?.complete && engine) return { chosen: { ...b, complete: false }, note: `Navras's check read this as ${KIND_WORD[engineKind ?? ''] ?? 'something else'}. Check it before it is filed.` };
  if (engine) return { chosen: engine, note: engine.missing.length ? `Read as ${KIND_WORD[engineKind ?? ''] ?? engineKind}, but some details weren't found.` : undefined };
  if (b) return { chosen: b, note: b.complete ? undefined : 'Some details weren’t found in it.' };
  return { note: engineKind && engineKind !== 'other' ? `It looks like ${KIND_WORD[engineKind] ?? engineKind}, but its details couldn't be read.` : undefined };
}

// ---------------------------------------------------------------- boarding passes, from their barcode

/** Any airline's boarding pass, read from its standard barcode (see bcbp.ts): route, flight, day, seat, PNR.
 *  The departure time is not in the code: taken from the pass when printed beside "Departure". */
export function boardingPassReadings(codes: EntryCode[], text: string): Reading[] {
  const out: Reading[] = [];
  for (const c of codes) {
    const b = parseBcbp(c.text);
    if (!b) continue;
    const printed = [...datesIn(text)];
    const today = new Date().toISOString().slice(0, 10);
    const legs: FlightLeg[] = b.legs.map(l => {
      // The year: a printed date with this day of the year, else the nearest one to today.
      const exact = printed.find(d => dateOfDay(l.dayOfYear, d) === d);
      const day = exact ?? dateOfDay(l.dayOfYear, today);
      const time = text.match(/departure[^\n]{0,80}?\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/i) ?? text.match(new RegExp(`${day}[^\\n]{0,40}?\\b([01]?\\d|2[0-3])[:.]([0-5]\\d)\\b`));
      return nonNull({ from: l.from, to: l.to, depart: time && b.legs.length === 1 ? `${day}T${time[1].padStart(2, '0')}:${time[2]}` : day, number: `${l.carrier}${l.flight}`, seat: l.seat, pnr: l.pnr }) as FlightLeg;
    });
    const resv = text.match(/(?:reservation|booking)\s*(?:number|no\.?|ref(?:erence)?)\s*[:\-]?\s*\n?\s*([A-Z0-9]{5,8})\b/i)?.[1];
    const d = { mode: 'flight', title: `${legs[0].from} → ${legs[legs.length - 1].to}`, from: legs[0].from, to: legs[legs.length - 1].to, start: legs[0].depart, number: legs[0].number, pnr: b.legs[0].pnr,
      bookingNo: resv && resv !== b.legs[0].pnr ? resv : undefined, legs, passengers: [{ name: b.passenger, seat: legs[0].seat }], travelType: 'boarding_pass' };
    out.push(reading('trip', d, `${d.title} · ${legs[0].number} · ${legs[0].depart.slice(0, 10)} · boarding pass`, 'navras'));
  }
  return out;
}

// ---------------------------------------------------------------- the whole read

export async function readDocument(file: { name: string; type: string; bytes: Uint8Array }, ctx: RouteCtx, pre?: { text: string; cells?: PdfCell[]; password?: string }): Promise<DocumentRead> {
  const t = pre ?? await documentText(file, ctx.identity, ctx.ocr);
  if ((t as any).locked) return { text: '', locked: true, codes: [], readings: [] };
  const text = t.text ?? '';
  const pdf = isPdfFile(file.name, file.type);
  const codesP = (pdf ? codesFromPdf(file.bytes, t.password) : isImageFile(file.name, file.type) ? codesFromImage(new Blob([file.bytes as BlobPart], { type: file.type || 'image/jpeg' })) : Promise.resolve([] as EntryCode[])).catch(() => [] as EntryCode[]);
  const allCodes = await codesP;
  const readings = [...boardingPassReadings(allCodes, text), ...builtInReadings(text, file.name, t.cells, ctx.builtIn)];
  // One engine call per document: when Navras's own readers made something of it, the review checks
  // (and completes) that reading; only a document they couldn't place is read by the engine.
  const engineP = ctx.readFile && text.replace(/\s/g, '').length >= 20 && !(readings.length && ctx.hooks?.review) ? ctx.readFile(file.name, text).catch(() => undefined) : Promise.resolve(undefined);
  let engine: Reading | undefined, engineKind: string | undefined, sure = false;
  const r = await engineP;
  if (r) { engineKind = r.kind; sure = (r.confidence ?? 0) >= 0.7; engine = engineReading(r, text, file.name); }
  const codes = entryCodes(allCodes);
  let { chosen, note } = decide(readings, engine, engineKind, sure, ctx.expect, text);
  // A picture with a real entry code and nothing else readable is still most likely a ticket or pass.
  if (!chosen && codes.length && ctx.expect !== 'travel') chosen = reading('ticket', { title: providerOf(`${text}\n${file.name}`) ? `${providerOf(`${text}\n${file.name}`)} ticket` : undefined, provider: providerOf(`${text}\n${file.name}`) }, 'Ticket', 'navras');
  // Checked before it is saved: by a format learned earlier (on any phone), else by the engine's review.
  let checked: ReviewStatus | undefined, corrected: string[] | undefined, mustWait = false;
  if (chosen) {
    let rv = await reviewReading(chosen.type, chosen.data, text, t.cells, ctx.hooks, chosen.by === 'engine');
    // The review says it isn't that kind of document at all: the engine reads it afresh.
    if (rv.status === 'wrong-type' && ctx.readFile) {
      const r2 = await ctx.readFile(file.name, text).catch(() => undefined);
      const e2 = r2 ? engineReading(r2, text, file.name) : undefined;
      if (e2) { engine = e2; engineKind = r2!.kind; chosen = e2; rv = await reviewReading(e2.type, e2.data, text, t.cells, ctx.hooks, true); }
    }
    checked = rv.status; corrected = rv.changed; mustWait = rv.mustWait;
    if (rv.changed.length) {
      const data = rv.data;
      const summary = chosen.type === 'policy' ? `${data.insurer ?? 'Insurance'} policy${data.policyNo ? ` · ${data.policyNo}` : ''}` : chosen.type === 'ticket' ? ticketSummary(data) : chosen.summary;
      chosen = reading(chosen.type, data, summary, chosen.by);
    }
  }
  return { text, cells: t.cells, password: t.password, codes, readings, engine, engineKind, chosen, note, checked, corrected, mustWait };
}

/** Codes (drawn again from their content) and the file itself, stored encrypted with the item. */
export async function attach(read: DocumentRead, chosen: Reading, file: { name: string; type: string; bytes: Uint8Array }, save?: (b: Uint8Array) => Promise<string>): Promise<Record<string, any>> {
  const d: Record<string, any> = { ...chosen.data };
  if (!save) return d;
  const fileRef = file.bytes.length <= 15e6 ? { blobId: await save(file.bytes), name: file.name || (isPdfFile(file.name, file.type) ? 'document.pdf' : 'photo.jpg'), mime: isPdfFile(file.name, file.type) ? 'application/pdf' : (file.type || 'image/jpeg') } : undefined;
  const withCodes = chosen.type === 'ticket' || (chosen.type === 'trip' && chosen.data.mode !== 'hotel');
  if (withCodes && read.codes.length) {
    const codes = [];
    for (const [i, c] of read.codes.entries()) {
      const blobId = await save(new TextEncoder().encode(c.svg));
      codes.push({ blobId, name: `entry-code-${i + 1}.svg`, mime: 'image/svg+xml', text: c.text, format: c.format,
        label: ticketLineOnPage(read.cells, c.page) ?? (read.codes.length > 1 ? `${chosen.type === 'trip' ? 'Pass' : 'Ticket'} ${i + 1} of ${read.codes.length}` : undefined) });
    }
    d.codes = codes;
    if (chosen.type === 'ticket') { d.qr = { blobId: codes[0].blobId, name: codes[0].name, mime: codes[0].mime }; d.ticketsAt = 'attachment'; }
  }
  if (fileRef) {
    if (chosen.type === 'policy' || chosen.type === 'iddoc') d.file = fileRef;
    else d.files = [...(d.files ?? []), fileRef];
  }
  return d;
}

/** A shared or uploaded document → the item for its card (filed when sure, else Review), as the pipeline expects. */
export async function routeDocument(file: { name: string; type: string; bytes: Uint8Array }, ctx: RouteCtx, source: SourceRef, pre?: { text: string; cells?: PdfCell[]; password?: string }): Promise<{ auto?: PendingItem; review?: PendingItem; read: DocumentRead }> {
  const read = await readDocument(file, ctx, pre);
  if (read.locked) return { read };
  const chosen = read.chosen;
  if (!chosen) {
    // Nothing could be made of it: kept in Review with the file, to be put where it belongs.
    const files = ctx.saveBlob && file.bytes.length <= 15e6 ? [{ blobId: await ctx.saveBlob(file.bytes), name: file.name, mime: isPdfFile(file.name, file.type) ? 'application/pdf' : file.type || 'image/jpeg' }] : undefined;
    return { read, review: { id: randomId(), source, section: 'notes', summary: `Couldn’t tell what this is: ${file.name}`, confidence: 0.2, entity: { type: 'note', data: nonNull({ title: file.name, body: read.text.replace(/\s+/g, ' ').trim().slice(0, 600), files }) }, missing: [], docText: read.text.slice(0, 8000), note: read.note ?? 'Choose where it belongs, or ignore it.' } };
  }
  const data = await attach(read, chosen, file, ctx.saveBlob);
  const item: PendingItem = { id: randomId(), source, section: chosen.section, summary: chosen.summary, confidence: chosen.complete ? 0.92 : 0.6, entity: { type: chosen.type as EntityType, data }, missing: chosen.missing, docText: read.text.slice(0, 8000), note: read.note };
  // Not checked (engine unreachable) and a kind that must be: it waits in Review for a look.
  if (read.mustWait) item.note = chosen.type === 'policy' || chosen.type === 'iddoc' ? 'Navras filled in what it read from the document. Check each detail, clear anything you don’t want kept, then save.' : 'Something in this didn’t look right. Check the details, then save.';
  return chosen.complete && !read.mustWait && !read.note?.startsWith('Navras\'s check read') ? { read, auto: item } : { read, review: item };
}

export type { Trip };
