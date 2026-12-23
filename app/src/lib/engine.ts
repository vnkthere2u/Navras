// Navras's reading engine, as seen from the phone. The relay runs the model (see relay/src/engine.ts);
// the phone sends one email's text, gets a filled-in form back, and then CHECKS it before anything is
// filed: every amount and date must actually appear in the email/PDF text (so nothing invented gets
// in), and the figures must make sense together. Anything that fails the checks goes to Review with
// the reason; nothing uncertain is filed silently.
import { allDates, parseAmount } from './ingest/extract';

export type EngineKind = 'card_statement' | 'bill' | 'subscription' | 'payment_receipt' | 'order' | 'event_ticket' | 'travel' | 'investment' | 'insurance' | 'loan' | 'bank_statement'
  | 'personal_document' | 'personal' | 'promotion' | 'newsletter' | 'security_alert' | 'other';

export interface EngineResult {
  kind: EngineKind; confidence: number; company?: string; title?: string; summary?: string; currency?: string;
  card_last4?: string; total_due?: number; minimum_due?: number; due_date?: string; statement_date?: string; credit_limit?: number; available_limit?: number;
  amount?: number; paid?: boolean; category?: string; reference?: string; plan?: string; cycle?: string; valid_till?: string;
  order_id?: string; items?: string; order_status?: string; expected_delivery?: string; password_rule?: string; evidence?: Record<string, string>;
  event_name?: string; venue?: string; event_start?: string; seats?: string; quantity?: number; booking_ref?: string; tickets_where?: 'email' | 'attachment' | 'app' | 'later'; tickets_app?: string; event_kind?: string;
  fund_scheme?: string; folio?: string; txn_type?: string; units?: number; nav?: number; txn_date?: string;
  travel_type?: 'booking' | 'boarding_pass' | 'change' | 'cancellation' | 'reminder'; flight_number?: string; from_airport?: string; to_airport?: string; depart?: string; pnr?: string; passenger?: string;
}
export interface EngineInput { from?: string; subject?: string; date?: string; text: string; attachments?: { name: string; text?: string }[]; hint?: string }
export type EngineReader = (inp: EngineInput) => Promise<EngineResult | undefined>;

/** Mail that is not worth the user's attention: kept under Review → Ignored (90 days), never shown. */
export const NOISE: EngineKind[] = ['promotion', 'newsletter', 'security_alert', 'other', 'personal'];
export const NOISE_LABEL: Partial<Record<EngineKind, string>> = { promotion: 'Promotion', newsletter: 'Newsletter', security_alert: 'Security message', other: 'Not something to track', personal: 'Personal message' };

/** The engine, through the relay, for one Navras address. Fails soft (undefined) when offline or over the daily limit. */
/** The engine can't read right now (at capacity, or the phone is offline): the mail must wait, not be
 *  read by the basic readers. */
export class EngineBusy extends Error { constructor() { super('engine_busy'); } }

/** Navras's engine reviewing a shared or uploaded document (relay /v1/read-file). Busy or offline: no
 *  review, and the built-in readers decide alone (the person is waiting for this one). */
/** The engine's review of a document reading before it is saved (see ingest/review.ts). */
export function relayReviewer(relayUrl: string, alias: string, token: string) {
  const local = alias.split('@')[0].toLowerCase();
  return async (type: string, fields: Record<string, unknown>, text: string): Promise<import('./ingest/review').ReviewResult | undefined> => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/review-doc/${encodeURIComponent(local)}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ type, fields, text: text.slice(0, 12000) }), signal: ctl.signal });
      if (!r.ok) return undefined;
      return ((await r.json()) as { result?: any }).result;
    } catch { return undefined; } finally { clearTimeout(t); }
  };
}

export function relayFileReader(relayUrl: string, alias: string, token: string) {
  const local = alias.split('@')[0].toLowerCase();
  return async (name: string, text: string): Promise<import('./ingest/router').FileResult | undefined> => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/read-file/${encodeURIComponent(local)}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, text: text.slice(0, 12000) }), signal: ctl.signal });
      if (!r.ok) return undefined;
      return ((await r.json()) as { result?: any }).result;
    } catch { return undefined; } finally { clearTimeout(t); }
  };
}

export function relayEngine(relayUrl: string, alias: string, token: string): EngineReader {
  const local = alias.split('@')[0].toLowerCase();
  return async inp => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 45000);
    try {
      const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/read/${encodeURIComponent(local)}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(inp), signal: ctl.signal });
      if (r.status === 503 || r.status === 429 || r.status >= 500) throw new EngineBusy();
      if (!r.ok) return undefined;                   // 422: the engine couldn't make sense of it
      const j = (await r.json()) as { result?: EngineResult };
      return j.result;
    } catch (e) { throw e instanceof EngineBusy ? e : new EngineBusy(); } finally { clearTimeout(t); }
  };
}

// ---------------------------------------------------------------- checks

const AMOUNT_FIELDS = ['total_due', 'minimum_due', 'credit_limit', 'available_limit', 'amount', 'units', 'nav'] as const;
const DATE_FIELDS = ['due_date', 'statement_date', 'valid_till', 'expected_delivery', 'txn_date'] as const;

/** Every number written in the text (1,234.50 / 1234.5 / 1.234,50 forms), rounded to cents. */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\d[\d,.٬٫ ]*\d|\d/g)) {
    const raw = m[0].replace(/[٬ ]/g, ',').replace(/٫/g, '.');
    for (const v of [parseAmount(raw), Number(raw.replace(/,/g, '')), Number(raw.replace(/\./g, '').replace(',', '.'))]) if (v != null && isFinite(v)) out.add(Math.round(v * 100));
  }
  return out;
}
/** Every date written in the text, in any of the usual forms. */
export function datesIn(text: string): Set<string> {
  return new Set(allDates(text.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))).map(d => d.date));
}

export interface Checked { result: EngineResult; dropped: string[]; problems: string[] }

/** The proof check (values must be in the text) and the common-sense check (values must fit together). */
export function checkResult(r: EngineResult, text: string, today = new Date().toISOString().slice(0, 10)): Checked {
  const out: EngineResult = { ...r };
  const dropped: string[] = [], problems: string[] = [];
  const nums = numbersIn(text.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)));
  const dates = datesIn(text);
  for (const f of AMOUNT_FIELDS) {
    const v = out[f];
    if (v == null) continue;
    if (v === 0 && f === 'total_due') continue;
    if (!nums.has(Math.round(v * 100))) { delete out[f]; dropped.push(f); }
  }
  for (const f of DATE_FIELDS) {
    const v = out[f];
    if (v && !dates.has(v)) { delete out[f]; dropped.push(f); }
  }
  if (out.card_last4 && !new RegExp(`${out.card_last4}(?!\\d)`).test(text)) { delete out.card_last4; dropped.push('card_last4'); }
  // Travel: flight number, airports and booking reference must be printed somewhere (email, PDF or links).
  const flat = text.toUpperCase().replace(/\s+/g, '');
  for (const f of ['flight_number', 'from_airport', 'to_airport', 'pnr', 'booking_ref'] as const) {
    const v = out[f];
    if (v && !flat.includes(v.toUpperCase().replace(/\s+/g, ''))) { delete out[f]; dropped.push(f); }
  }
  // Event and travel dates are often printed without the year ("Sat 30 Jan, 20:00"): day and month must be there.
  if (out.depart && !dates.has(out.depart.slice(0, 10)) && !dayMonthIn(text, out.depart)) { delete out.depart; dropped.push('depart'); }
  if (out.event_start && !dates.has(out.event_start.slice(0, 10)) && !dayMonthIn(text, out.event_start)) { delete out.event_start; dropped.push('event_start'); }
  // Common sense.
  if (out.total_due != null && out.minimum_due != null && out.minimum_due > out.total_due + 0.01) problems.push('the minimum due is more than the total due');
  if (out.due_date && out.statement_date && out.due_date < out.statement_date) problems.push('the due date is before the statement date');
  if (out.due_date && out.due_date < addDays(today, -120)) problems.push('the due date is months in the past');
  if (out.credit_limit != null && out.available_limit != null && out.available_limit > out.credit_limit + 0.01) problems.push('the available limit is more than the credit limit');
  return { result: out, dropped, problems };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "30 Jan" / "Jan 30" / "30th January" printed in the text for this date. */
export function dayMonthIn(text: string, iso: string): boolean {
  const d = Number(iso.slice(8, 10)), mon = MONTHS[Number(iso.slice(5, 7)) - 1];
  if (!d || !mon) return false;
  return new RegExp(`\\b0?${d}(?:st|nd|rd|th)?\\s+${mon}|\\b${mon}[a-z]*\\.?\\s+0?${d}\\b`, 'i').test(text);
}

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** What must be known for each kind before it can be filed without asking. */
export function requiredFor(kind: EngineKind, r: EngineResult): string[] {
  const need: string[] = [];
  if (kind === 'card_statement') { if (r.total_due == null) need.push('the amount due'); if (!r.due_date && r.total_due !== 0) need.push('the due date'); }
  if (kind === 'bill') { if (r.amount == null) need.push('the amount'); if (!r.due_date && !r.paid) need.push('the due date'); }
  if (kind === 'subscription') { if (r.amount == null) need.push('the amount'); }
  if (kind === 'payment_receipt') { if (r.amount == null) need.push('the amount'); }
  if (!r.company) need.push('who it is from');
  return need;
}

/** Text the user sees for why an item waits in Review. */
export const reasonText = (c: Checked, need: string[]) => [
  need.length ? `Couldn’t find ${need.join(' or ')}` : '',
  c.problems.length ? `Check this: ${c.problems.join('; ')}` : ''
].filter(Boolean).join('. ');
