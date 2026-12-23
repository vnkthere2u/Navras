// Every document shared with Navras is checked before it is saved.
//
// 1. Known format: the phone has learned (from an earlier review, on any phone) which label or table
//    column each value of this company's documents sits under. It reads them itself; no engine call.
// 2. New format: Navras's engine reviews the proposed values against the document, corrects what is
//    wrong and says which printed words each value comes from. A correction is taken only when the
//    document itself shows it (value and words both found). Then the format is learned and shared:
//    labels only, never a value, so the next document like it is read on the phone.
// 3. Engine unavailable (offline, daily limit): policies and IDs wait in Review for a look; other
//    documents are filed as read.

import type { PdfCell } from './pdf';
import type { DomainKnowledge, Learned } from '../knowledge';
import { numbersIn, datesIn, dayMonthIn } from '../engine';
import { columnFigure, insurerName } from './policy';
export { insurerName };
import { allDates, isPersonalMailDomain, parseAmount } from './extract';

export interface ReviewField { value: string; label?: string; evidence?: string }
export interface ReviewResult { ok: boolean; typeOk?: boolean; fields: Record<string, ReviewField> }
export type Reviewer = (type: string, fields: Record<string, unknown>, text: string) => Promise<ReviewResult | undefined>;
export interface ReviewHooks {
  review?: Reviewer;
  /** Published + own formats for a company domain. */
  knowledge?: (domain: string) => Promise<DomainKnowledge | undefined>;
  /** A format learned from a review: kept and shared. */
  learn?: (l: Learned) => void;
}

type Shape = 'text' | 'code' | 'money' | 'date' | 'currency' | 'kind' | 'insurer';
/** What is checked per kind of document. */
export const REVIEW_FIELDS: Record<string, Record<string, Shape>> = {
  policy: { insurer: 'insurer', kind: 'kind', policyNo: 'code', insured: 'text', sumInsured: 'money', sumInsuredCurrency: 'currency', premium: 'money', currency: 'currency', start: 'date', renewal: 'date', nominee: 'text' },
  iddoc: { type: 'text', number: 'code', name: 'text', validFrom: 'date', validTo: 'date' },
  ticket: { title: 'text', venue: 'text', start: 'date', seats: 'text', ref: 'code', amount: 'money', currency: 'currency' },
  trip: { title: 'text', pnr: 'code', bookingNo: 'code', start: 'date', end: 'date', amount: 'money', currency: 'currency' },
  bill: { payee: 'text', amount: 'money', currency: 'currency', dueDate: 'date', reference: 'code' },
  subscription: { merchant: 'text', plan: 'text', amount: 'money', currency: 'currency', validTill: 'date' },
  card: { institution: 'text', outstanding: 'money', minDue: 'money', dueDate: 'date', statementDate: 'date', currency: 'currency' },
  order: { merchant: 'text', orderId: 'code', items: 'text', amount: 'money', currency: 'currency' }
};
/** What a reading needs before it can be filed without a question. */
const REQUIRED: Record<string, string[]> = { ticket: ['title', 'start'], trip: ['start'], bill: ['amount', 'dueDate'], card: ['outstanding', 'dueDate'], subscription: ['amount'], order: ['merchant'] };
/** Documents that are not saved before you've checked them. */
const MUST_REVIEW = new Set(['policy', 'iddoc']);
const KINDS = ['health', 'life', 'term', 'motor', 'home', 'travel', 'other'];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9\u0600-\u06ff\u0900-\u097f]+/).filter(w => w.length >= 3 && /[a-z\u0600-\u06ff\u0900-\u097f]/.test(w));
const hasWords = (text: string, v: string) => { const ws = words(v); const t = text.toLowerCase(); return ws.length > 0 && ws.every(w => t.includes(w)); };
/** A currency the document actually shows (code, symbol or word). */
const CUR_SIGNS: Record<string, RegExp> = {
  INR: /₹|\brs\.?\s*\d|\binr\b|rupees?|\(`\)/i, AED: /\baed\b|dirhams?|\bdhs?\.?\b|د\.إ/i, USD: /\busd\b|us\$|\$\s*\d|dollars?/i,
  EUR: /€|\beur\b|euros?/i, GBP: /£|\bgbp\b|pounds?\s+sterling/i, SAR: /\bsar\b|riyals?/i, QAR: /\bqar\b/i, OMR: /\bomr\b/i, KWD: /\bkwd\b/i, BHD: /\bbhd\b/i, SGD: /\bsgd\b|s\$/i
};

/** A value of the given shape, as the item stores it, if the document shows it. */
function grounded(shape: Shape, raw: string, text: string, nums: Set<number>, dates: Set<string>): unknown {
  const v = raw.trim();
  if (!v) return undefined;
  switch (shape) {
    case 'money': { const n = parseAmount(v.replace(/[^\d.,]/g, '')) ?? Number(v.replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 && nums.has(Math.round(n * 100)) ? n : undefined; }
    case 'date': { const d = /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : allDates(v)[0]?.date; return d && (dates.has(d) || dayMonthIn(text, d)) ? (v.length >= 16 && /T\d{2}:\d{2}/.test(v) ? v.slice(0, 16) : d) : undefined; }
    case 'currency': { const c = v.toUpperCase(); return /^[A-Z]{3}$/.test(c) && (CUR_SIGNS[c]?.test(text) || new RegExp(`\\b${c}\\b`).test(text)) ? c : undefined; }
    case 'kind': return KINDS.includes(v.toLowerCase()) ? v.toLowerCase() : undefined;
    case 'code': return squash(v).length >= 4 && squash(text).includes(squash(v)) ? v : undefined;
    case 'insurer': return hasWords(text, v) ? insurerName(v) : undefined;
    default: return v.length <= 160 && hasWords(text, v) && !/\b(herein|hereinafter|whereas|owner of the|details?)\b/i.test(v) ? v : undefined;
  }
}

const same = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.005 : typeof a === 'string' && typeof b === 'string' ? squash(a) === squash(b) || (/^\d{4}-\d{2}-\d{2}/.test(a) && a.slice(0, 10) === b.slice(0, 10)) : a === b);

/** The words a value came from, found in the document: copied whole, or (a table read across its
 *  cells: "Sum Insured 2500000") every word and figure of the quote printed in it. */
function quoted(ev: string | undefined, text: string, sq: string): boolean {
  if (!ev || squash(ev).length < 3) return false;
  if (sq.includes(squash(ev))) return true;
  const t = text.toLowerCase(), toks = ev.toLowerCase().split(/[^a-z0-9.,]+/).map(w => w.replace(/^[.,]+|[.,]+$/g, '')).filter(w => w.length >= 3);
  return toks.length >= 2 && toks.every(w => t.includes(w) || (/^[\d.,]+$/.test(w) && sq.includes(w.replace(/[.,]/g, ''))));
}

/** Applies a review: only corrections the document itself supports (the value, and the words quoted). */
export function applyReview(type: string, data: Record<string, any>, r: ReviewResult, text: string): { data: Record<string, any>; changed: string[] } {
  const spec = REVIEW_FIELDS[type] ?? {};
  const nums = numbersIn(text), dates = datesIn(text), sq = squash(text);
  const out = { ...data }, changed: string[] = [];
  for (const [k, f] of Object.entries(r.fields)) {
    const shape = spec[k];
    if (!shape || !f.value) continue;
    const v = grounded(shape, f.value, text, nums, dates);
    if (v == null || same(v, data[k])) continue;
    // A change needs the words it came from, copied from the document (a currency or kind is a judgement).
    if (shape !== 'currency' && shape !== 'kind' && !quoted(f.evidence, text, sq)) continue;
    out[k] = v;
    changed.push(k);
  }
  // A current value the document doesn't support at all (a sentence taken for a name) is dropped.
  for (const [k, shape] of Object.entries(spec)) if (typeof out[k] === 'string' && shape === 'text' && !changed.includes(k) && grounded('text', out[k], text, nums, dates) == null) { delete out[k]; changed.push(k); }
  if (type === 'policy' && out.sumInsuredCurrency && out.sumInsuredCurrency === out.currency) delete out.sumInsuredCurrency;
  return { data: out, changed };
}

// ---------------------------------------------------------------- learning a document format

/** The company a document is from, by the web domain printed in it most (footer, e-mail, website). */
export function issuerDomain(text: string): string | undefined {
  const count = new Map<string, number>();
  for (const m of text.matchAll(/(?:\bwww\.|@|https?:\/\/(?:www\.)?)([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,})/gi)) {
    const parts = m[1].toLowerCase().split('.');
    const d = parts.slice(/\.(co|org|net|gov|ac|nic)\.[a-z]{2}$/.test(m[1].toLowerCase()) ? -3 : -2).join('.');
    if (isPersonalMailDomain(d) || /(^|\.)(gov|nic|irdai|irda|google|apple|microsoft|whatsapp|facebook|instagram|twitter|youtube|linkedin|bit)\.|gov\.[a-z]{2}$/.test(`.${d}`)) continue;
    count.set(d, (count.get(d) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const labelOf = (s?: string) => s?.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const labelRe = (label: string) => new RegExp(label.split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9\\n]{1,4}'), 'gi');

/** The value written after a label: rest of its cell on the line, or the line below. */
function afterLabel(text: string, label: string): string | undefined {
  for (const m of text.matchAll(labelRe(label))) {
    const from = m.index! + m[0].length;
    let rest = text.slice(from, from + 160).replace(/^[\s:#.\-–|)\]]*/, '');
    if (!rest || rest.startsWith('\n')) rest = text.slice(from, from + 200).replace(/^[^\n]*\n\s*/, '');
    const v = rest.split(/\n|\s{3,}|\t/)[0].trim().replace(/[;,]$/, '');
    if (v) return v;
  }
  return undefined;
}

/** Reads one field by a learned anchor: "<label>" (value after it) or "col <label>" (column under it). */
function byAnchor(anchor: string, shape: Shape, text: string, cells: PdfCell[] | undefined, nums: Set<number>, dates: Set<string>): unknown {
  if (anchor.startsWith('col ')) {
    const label = anchor.slice(4);
    const first = label.split(' ')[0];
    const hit = columnFigure(cells, new RegExp(`(^|\\s)${first}`, 'i'), labelRe(label), /$^/);
    return hit ? grounded(shape, String(hit.amount), text, nums, dates) : undefined;
  }
  const raw = afterLabel(text, anchor);
  if (!raw) return undefined;
  const v = shape === 'money' ? raw.match(/\d[\d,]*(?:\.\d+)?/)?.[0] ?? '' : shape === 'date' ? (allDates(raw)[0]?.date ?? '') : raw;
  return grounded(shape, v, text, nums, dates);
}

/** Learns where each reviewed value sits — labels only (words, never a value), re-checked by reading
 *  this same document back to the same value. */
export function learnFormat(type: string, data: Record<string, any>, r: ReviewResult, text: string, cells: PdfCell[] | undefined, domain: string): Learned | undefined {
  const spec = REVIEW_FIELDS[type] ?? {};
  const nums = numbersIn(text), dates = datesIn(text);
  const personal = new Set(Object.entries(spec).filter(([, s]) => s === 'text').flatMap(([k]) => (typeof data[k] === 'string' ? words(data[k]) : [])));
  const anchors: Record<string, string> = {};
  for (const [k, shape] of Object.entries(spec)) {
    if (shape === 'currency' || shape === 'kind' || shape === 'insurer' || data[k] == null) continue;
    const label = labelOf(r.fields[k]?.label);
    if (!label || label.length < 3 || label.length > 50 || label.split(' ').length > 6 || label.split(' ').some(w => personal.has(w))) continue;
    for (const a of [label, `col ${label}`]) if (same(byAnchor(a, shape, text, cells, nums, dates), data[k])) { anchors[k] = a; break; }
  }
  if (!Object.keys(anchors).length) return undefined;
  return { v: 2, domain, sender: `documents@${domain}`, kind: `doc_${type}` as any, company: typeof data.insurer === 'string' ? data.insurer : undefined, anchors };
}

/** Learns a format from values you checked and saved: each value is found in the document and the
 *  words printed just before it (on its line, or alone on the line above) become its label — then
 *  kept only if they read this same document back to your value (learnFormat). */
export function learnConfirmed(type: string, data: Record<string, any>, text: string): Learned | undefined {
  const domain = issuerDomain(text);
  if (!domain) return undefined;
  const spec = REVIEW_FIELDS[type] ?? {};
  const fields: Record<string, ReviewField> = {};
  const lower = text.toLowerCase();
  for (const [k, shape] of Object.entries(spec)) {
    const v = data[k];
    if (v == null || shape === 'currency' || shape === 'kind' || shape === 'insurer') continue;
    let at = -1;
    if (shape === 'money' && typeof v === 'number') { for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) if (Math.abs(Number(m[0].replace(/,/g, '')) - v) < 0.005) { at = m.index!; break; } }
    else if (shape === 'date') at = allDates(text).find(x => x.date === String(v).slice(0, 10))?.index ?? -1;
    else at = lower.indexOf(String(v).toLowerCase());
    if (at < 0) continue;
    const lineStart = text.lastIndexOf('\n', at - 1) + 1;
    let before = text.slice(lineStart, at).split(/\s{3,}|\t/).filter(x => /[a-z]/i.test(x)).pop() ?? '';
    if (!before.trim()) { const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1; before = text.slice(prevStart, lineStart - 1).split(/\s{3,}|\t/).filter(x => /[a-z]/i.test(x)).pop() ?? ''; }
    const label = before.replace(/[^A-Za-z’' ()#]/g, ' ').trim().split(/\s+/).slice(-5).join(' ');
    if (label) fields[k] = { value: String(v), label };
  }
  return learnFormat(type, data, { ok: true, fields }, text, undefined, domain);
}

/** Reads a document by a learned format. Complete only when every learned field was found. */
export function readByFormat(type: string, k: DomainKnowledge | undefined, text: string, cells?: PdfCell[]): { data: Record<string, any>; complete: boolean } | undefined {
  const tpl = k?.tpl?.[`doc_${type}`];
  if (!tpl || !Object.keys(tpl.anchors).length) return undefined;
  const spec = REVIEW_FIELDS[type] ?? {};
  const nums = numbersIn(text), dates = datesIn(text);
  const data: Record<string, any> = {};
  let complete = true;
  for (const [f, list] of Object.entries(tpl.anchors)) {
    const shape = spec[f];
    if (!shape) continue;
    const v = (Array.isArray(list) ? list : [list]).map(a => byAnchor(a, shape, text, cells, nums, dates)).find(x => x != null);
    if (v == null) complete = false; else data[f] = v;
  }
  if (tpl.company && type === 'policy') data.insurer = tpl.company;
  return { data, complete };
}

export type ReviewStatus = 'known' | 'reviewed' | 'unchecked' | 'wrong-type';

/** What the review needs of a long document: its first pages (where schedules are) and every line that
 *  carries a key label, with the line after it — not pages of terms and conditions. Keeps it cheap. */
const KEY = /policy\s*(?:no|number)|sum\s+(?:insured|assured)|\bidv\b|insured\s+declared|premium|period|valid|from|expiry|insured|proposer|holder|nominee|name|date|amount|total|due|booking|pnr|ticket|venue|seat|passport|licen[cs]e|number/i;
export function reviewText(text: string, max = 7000): string {
  if (text.length <= max) return text;
  const head = text.slice(0, 3500);
  const lines = text.slice(3500).split('\n');
  const keep: string[] = [];
  let size = head.length;
  for (let i = 0; i < lines.length && size < max; i++) if (KEY.test(lines[i]) && lines[i].length < 300) { const chunk = [lines[i], lines[i + 1] ?? ''].join('\n'); keep.push(chunk); size += chunk.length + 1; i++; }
  return `${head}\n…\n${keep.join('\n')}`.slice(0, max);
}

/** Values that can't be right whoever read them: a cover smaller than twice its premium, or a health /
 *  motor / life cover under ₹25,000 (a benefit's limit taken for the cover); an end before its start. */
export function implausible(type: string, d: Record<string, any>): string[] {
  const out: string[] = [];
  if (type === 'policy') {
    const cov = typeof d.sumInsured === 'number' ? d.sumInsured : undefined;
    const sameCur = !d.sumInsuredCurrency || d.sumInsuredCurrency === d.currency;
    if (cov != null && sameCur && typeof d.premium === 'number' && cov < d.premium * 2) out.push('sumInsured');
    else if (cov != null && (d.sumInsuredCurrency ?? d.currency ?? 'INR') === 'INR' && ['health', 'motor', 'life', 'term'].includes(d.kind) && cov < 25000) out.push('sumInsured');
    if (d.start && d.renewal && d.renewal <= d.start) out.push('renewal');
  }
  if ((type === 'trip' || type === 'ticket') && d.start && d.end && d.end < d.start) out.push('end');
  if (type === 'iddoc' && d.validFrom && d.validTo && d.validTo <= d.validFrom) out.push('validTo');
  return [...new Set(out)];
}
const drop = (d: Record<string, any>, ks: string[]) => { const o = { ...d }; for (const k of ks) delete o[k]; return o; };

/** Checks a reading before it is saved: by a learned format, else by the engine (then learned). */
export async function reviewReading(type: string, data: Record<string, any>, text: string, cells: PdfCell[] | undefined, hooks?: ReviewHooks, engineRead = false): Promise<{ data: Record<string, any>; status: ReviewStatus; changed: string[]; mustWait: boolean }> {
  const spec = REVIEW_FIELDS[type];
  if (!spec || !hooks || text.replace(/\s/g, '').length < 40) { const bad = spec ? implausible(type, data) : []; return { data: drop(data, bad), status: 'unchecked', changed: bad, mustWait: MUST_REVIEW.has(type) || bad.length > 0 }; }
  const domain = issuerDomain(text);
  const known = domain && hooks.knowledge ? readByFormat(type, await hooks.knowledge(domain).catch(() => undefined), text, cells) : undefined;
  // A learned format is trusted only when what it reads makes sense.
  if (known?.complete && !implausible(type, { ...data, ...known.data }).length) {
    const changed = Object.keys(known.data).filter(k => !same(known.data[k], data[k]));
    return { data: { ...data, ...known.data }, status: 'known', changed, mustWait: MUST_REVIEW.has(type) };
  }
  // Read by the engine just now (under the same rules) and nothing in it looks wrong: already checked.
  if (engineRead && !implausible(type, data).length) return { data, status: 'reviewed', changed: [], mustWait: false };
  // Policies and IDs are checked by you before they are saved (Review, pre-filled): no engine needed.
  // Other documents go to the engine only when something essential is missing or doesn't make sense.
  if (MUST_REVIEW.has(type) || (!implausible(type, data).length && !REQUIRED[type]?.some(k => data[k] == null || data[k] === ''))) {
    const bad = implausible(type, data);
    return { data: drop(data, bad), status: 'unchecked', changed: bad, mustWait: MUST_REVIEW.has(type) || bad.length > 0 };
  }
  const r = hooks.review ? await hooks.review(type, Object.fromEntries(Object.keys(spec).map(k => [k, data[k] ?? ''])), reviewText(text)).catch(() => undefined) : undefined;
  if (r?.typeOk === false) return { data, status: 'wrong-type', changed: [], mustWait: false };
  if (!r) { const bad = implausible(type, data); return { data: drop(data, bad), status: 'unchecked', changed: bad, mustWait: MUST_REVIEW.has(type) || bad.length > 0 }; }
  const applied = applyReview(type, data, r, text);
  // Still impossible after the review: left blank (and shown for a look) rather than saved wrong.
  const bad = implausible(type, applied.data);
  const final = drop(applied.data, bad);
  if (domain && hooks.learn && !bad.length) { const l = learnFormat(type, final, r, text, cells, domain); if (l) hooks.learn(l); }
  return { data: final, status: 'reviewed', changed: [...new Set([...applied.changed, ...bad])], mustWait: bad.length > 0 };
}
