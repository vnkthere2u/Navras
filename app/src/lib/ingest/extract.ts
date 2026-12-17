// Sender-agnostic extraction: classify an email/statement into a section and pull structured
// fields using language-level heuristics that work for any bank, biller, airline or merchant.

import type { SectionId, EntityType } from '../types';
import { parseMoney, allMoney, dominantCurrency, currencyOf, type Money } from '../money';
import { parseOrder, STATUS_LABEL } from './orders';

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
};
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return undefined;
  if (y < 1900 || y > 2100) return undefined;
  return `${y}-${pad(m + 1)}-${pad(d)}`;
};
const fixYear = (y: number) => (y < 100 ? 2000 + y : y);
const mon = (s: string) => MONTHS[s.slice(0, 4).toLowerCase()] ?? MONTHS[s.slice(0, 3).toLowerCase()];

const DATE_PATTERNS: { re: RegExp; f: (m: RegExpMatchArray) => string | undefined }[] = [
  { re: /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/, f: m => iso(+m[1], +m[2] - 1, +m[3]) },
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s\\-/.,']*${MONTH_RE}[\\s\\-/.,']*(\\d{4}|\\d{2})\\b`, 'i'), f: m => iso(fixYear(+m[3]), mon(m[2]), +m[1]) },
  { re: new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'), f: m => iso(+m[3], mon(m[1]), +m[2]) },
  { re: /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/, f: m => iso(fixYear(+m[3]), +m[2] - 1, +m[1]) }
];

/** First date in a string. Indian ordering (DD/MM) is assumed for numeric dates. */
export function parseDate(s: string): string | undefined {
  let best: { i: number; v: string } | undefined;
  for (const p of DATE_PATTERNS) {
    const m = s.match(p.re);
    if (!m || m.index === undefined) continue;
    const v = p.f(m);
    if (v && (!best || m.index < best.i)) best = { i: m.index, v };
  }
  return best?.v;
}

/** All dates in a string, in order of appearance. */
export function allDates(s: string): { index: number; date: string }[] {
  const out: { index: number; date: string }[] = [];
  for (const p of DATE_PATTERNS) {
    const g = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : p.re.flags + 'g');
    for (const m of s.matchAll(g)) {
      const v = p.f(m);
      if (v && !out.some(o => Math.abs(o.index - m.index!) < 4)) out.push({ index: m.index!, date: v });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

const DASH = '\\s*(?:–|—|-|to|until|till|through|thru)\\s*';
/**
 * A service period printed as a range, e.g. "Nov 10–Dec 10, 2026", "10 Nov – 10 Dec 2026",
 * "Nov 10, 2026 - Dec 10, 2026", "10/11/2026 - 09/12/2026". Year may appear only at the end.
 */
export function servicePeriod(t: string): { start: string; end: string; days: number } | undefined {
  const pats: { re: RegExp; f: (m: RegExpMatchArray) => [number, number, number, number, number, number] | undefined }[] = [
    { re: new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?${DASH}${MONTH_RE}\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'i'),
      f: m => [m[3] ? +m[3] : NaN, mon(m[1]), +m[2], +m[6], mon(m[4]), +m[5]] },
    { re: new RegExp(`\\b(\\d{1,2})\\s+${MONTH_RE}\\.?(?:,?\\s+(\\d{4}))?${DASH}(\\d{1,2})\\s+${MONTH_RE}\\.?,?\\s+(\\d{4})\\b`, 'i'),
      f: m => [m[3] ? +m[3] : NaN, mon(m[2]), +m[1], +m[6], mon(m[5]), +m[4]] },
    { re: new RegExp(`\\b(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4})${DASH}(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4})\\b`),
      f: m => [+m[3], +m[2] - 1, +m[1], +m[6], +m[5] - 1, +m[4]] },
    { re: new RegExp(`\\b(20\\d{2})-(\\d{2})-(\\d{2})${DASH}(20\\d{2})-(\\d{2})-(\\d{2})\\b`),
      f: m => [+m[1], +m[2] - 1, +m[3], +m[4], +m[5] - 1, +m[6]] }
  ];
  for (const p of pats) {
    const m = t.match(p.re);
    if (!m) continue;
    const v = p.f(m);
    if (!v) continue;
    let [y1, m1, d1] = v;
    const [, , , y2, m2, d2] = v;
    if (Number.isNaN(y1)) y1 = m1 > m2 ? y2 - 1 : y2;
    const start = iso(y1, m1, d1), end = iso(y2, m2, d2);
    if (!start || !end) continue;
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
    if (days < 1 || days > 400) continue;
    return { start, end, days };
  }
  return undefined;
}

export function cycleFromDays(days: number): 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'unknown' {
  if (days >= 6 && days <= 8) return 'weekly';
  if (days >= 27 && days <= 32) return 'monthly';
  if (days >= 88 && days <= 93) return 'quarterly';
  if (days >= 360 && days <= 367) return 'yearly';
  return 'unknown';
}

/** Backwards-compatible amount-only parser. */
export function parseAmount(s: string): number | undefined {
  return parseMoney(s)?.amount;
}

type Kind = 'date' | 'money';

/**
 * Find a value for any of the labels. Handles three layouts:
 *  1. "Label: value" on the same line (within a short window)
 *  2. "Label" on one line, value on the next line
 *  3. Table header row with several labels, values in the next row in the same order
 */
/** Split a line into table cells (the PDF reader puts 3+ spaces between separate text boxes). */
const cellsOf = (line: string) => line.split(/\s{3,}|\t/).map(c => c.trim()).filter(Boolean);
/** Cells that are labels in a Latin script (bilingual statements interleave Arabic/Hindi labels). */
const latinCells = (line: string) => cellsOf(line).filter(c => /[A-Za-z]{2}/.test(c));

/**
 * Find a value for any of the labels. Handles four layouts:
 *  1. "Label: value" on the same line
 *  2. A row of label boxes, then the matching row of values (any number of columns, extra
 *     non-Latin label lines in between are skipped) — e.g. Mawarid, Deem, most bank statements
 *  3. "Label" on one line, value on the next line
 *  4. Header row with several known labels and values in order (older heuristic)
 */
function findLabeled(text: string, labels: RegExp[], kind: Kind, cur: string): any {
  const parse = (s: string) => (kind === 'date' ? parseDate(s) : parseMoney(s, cur));
  const lines = text.split('\n');
  for (const label of labels) {
    const re = new RegExp(label.source, 'i');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(re);
      if (!m || m.index === undefined) continue;
      const heads = latinCells(line);
      const col = heads.findIndex(c => re.test(c));
      // The cell that holds the label may also hold its value: "Payment Due Date: 05/12/2026"
      if (col >= 0) {
        const own = heads[col];
        const rest = own.slice((own.match(re)?.index ?? 0) + (own.match(re)?.[0].length ?? 0));
        const v = parse(rest);
        if (v !== undefined && /\d/.test(rest)) return v;
      }
      // Row of labels → row of values (skip lines without digits, e.g. Arabic label lines)
      if (heads.length >= 2 && col >= 0) {
        for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
          if (!/\d/.test(lines[j])) continue;
          const vals = cellsOf(lines[j]).filter(c => /\d/.test(c));
          if (vals.length === heads.length) {
            const v = parse(vals[col]);
            if (v !== undefined) return v;
          }
          break;
        }
      }
      const after = line.slice(m.index + m[0].length);
      const inline = parse(after.slice(0, 70));
      const headerish = (heads.length >= 2 || countLabels(line) >= 2) && !/\d/.test(after.slice(0, 12));
      if (inline !== undefined && !headerish) return inline;
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
        if (!lines[j].trim() || !/\d/.test(lines[j])) continue;
        const v = tableValue(line, m.index, lines[j], kind, cur);
        if (v !== undefined) return v;
        break;
      }
      if (inline !== undefined) return inline;
    }
  }
  return undefined;
}

const HEADER_WORDS = /(due date|payment due|amount due|total due|minimum|min\.? amount|min\.? monthly|statement date|credit limit|cash limit|available|bill date|bill amount|amount payable|previous balance|new transactions|current outstanding|payments?\s*\/\s*credits|total amount|payable by|pay by)/gi;
const countLabels = (s: string) => (s.match(HEADER_WORDS) ?? []).length;

function tableValue(header: string, labelIndex: number, row: string, kind: Kind, cur: string): any {
  const heads = [...header.matchAll(HEADER_WORDS)].map(m => m.index!);
  const col = Math.max(0, heads.filter(h => h <= labelIndex + 2).length - 1);
  // Values in order of appearance in the row
  const values: { i: number; kind: Kind; v: any }[] = [];
  for (const d of allDates(row)) values.push({ i: d.index, kind: 'date', v: d.date });
  const moneyRe = /(?:₹|rs\.?|inr|usd|us\$|aed|eur|€|£|\$)?\s?([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.\d{1,2})?|[0-9]+\.\d{2})(?:\s?(?:dr|cr))?/gi;
  for (const m of row.matchAll(moneyRe)) {
    if (values.some(v => v.kind === 'date' && m.index! >= v.i && m.index! < v.i + 11)) continue;
    const money = parseMoney(m[0], cur) ?? parseMoney(m[1], cur);
    if (money) values.push({ i: m.index!, kind: 'money', v: money });
  }
  values.sort((a, b) => a.i - b.i);
  if (heads.length >= 2 && values.length >= heads.length - 1) {
    const v = values[col];
    if (v && v.kind === kind) return v.v;
  }
  const first = values.find(v => v.kind === kind);
  return heads.length < 2 ? first?.v : undefined;
}

const L = {
  totalDue: [/total\s+(?:amount\s+)?(?:due|payable|outstanding)/, /total\s+payment\s+due/, /current\s+outstanding/, /total\s+outstanding/, /statement\s+balance/, /new\s+balance/, /outstanding\s+balance/, /current\s+balance/, /total\s+dues?/, /net\s+(?:amount\s+)?payable/, /amount\s+(?:due|payable)/, /payable\s+amount/, /bill\s+amount/, /current\s+(?:bill|dues)/, /closing\s+balance/, /premium\s+(?:amount|due|payable)/, /installment\s+amount|emi\s+amount/, /total\s+amount/, /balance\s+due/],
  minDue: [/min(?:imum)?\.?\s+(?:amount|amt\.?)?\s*(?:due|payable)/, /minimum\s+payment(?:\s+due)?/, /min(?:imum)?\.?\s+monthly\s+payment/, /min\.?\s*pay(?:ment)?/],
  dueDate: [/(?:payment\s+)?due\s+date/, /due\s+(?:on|by)/, /pay(?:able)?\s+(?:by|before|on\s+or\s+before)/, /on\s+or\s+before/, /last\s+date(?:\s+(?:of|for)\s+payment)?/, /payment\s+date/, /premium\s+due/, /due\s+for\s+payment\s+on/],
  statementDate: [/statement\s+date/, /bill(?:ing)?\s+date/, /invoice\s+date/, /statement\s+period/],
  creditLimit: [/(?:total\s+)?credit\s+limit/],
  amountPaid: [/(?:grand\s+)?total\s+(?:paid|charged|amount)/, /amount\s+(?:paid|charged|debited)/, /you\s+(?:paid|were\s+charged)/, /order\s+total/, /grand\s+total/, /total\s*(?:\(incl\.?[^)]*\))?\s*:/, /price/, /charged/],
  validTill: [/valid\s+(?:till|until|upto|up\s+to|through|thru)/, /expir(?:es|y|ing)\s*(?:on|date)?/, /(?:will\s+)?(?:auto[\s-]?)?renews?\s*(?:on|date)?/, /renewal\s+date/, /next\s+(?:billing|payment|charge|renewal)\s*(?:date|on)?/, /access\s+(?:until|till)/, /subscription\s+(?:ends|end\s+date)/, /plan\s+(?:ends|end\s+date|expiry)/, /membership\s+(?:valid|expires)/, /active\s+(?:until|till)/]
};

export const labeled = {
  totalDue: (t: string, c = 'INR'): Money | undefined => findLabeled(t, L.totalDue, 'money', c),
  minDue: (t: string, c = 'INR'): Money | undefined => findLabeled(t, L.minDue, 'money', c),
  dueDate: (t: string): string | undefined => findLabeled(t, L.dueDate, 'date', 'INR'),
  statementDate: (t: string): string | undefined => findLabeled(t, L.statementDate, 'date', 'INR'),
  creditLimit: (t: string, c = 'INR'): Money | undefined => findLabeled(t, L.creditLimit, 'money', c),
  amountPaid: (t: string, c = 'INR'): Money | undefined => findLabeled(t, L.amountPaid, 'money', c),
  validTill: (t: string): string | undefined => {
    const range = t.match(new RegExp(`(?:billing|subscription|service|membership|plan)\\s+period[^\\n]{0,40}`, 'i'));
    if (range) {
      const ds = allDates(t.slice(range.index!, range.index! + 120));
      if (ds.length >= 2) return ds[1].date;
    }
    return findLabeled(t, L.validTill, 'date', 'INR');
  }
};

// ---------- Layout-free reading of "what to pay, by when" ----------
// Bills arrive in every layout (tables, coloured boxes, label above/below/beside the value).
// Instead of exact labels, every amount and every date is scored by the words around it
// (same line before it, and the line or two above), and the best-scoring one wins.

const AMT_RE = /(?:(US\$|S\$|A\$|C\$|USD|SGD|AUD|CAD|AED|Dhs?\.?|SAR|QAR|OMR|KWD|BHD|EUR|€|GBP|£|₹|Rs\.?|INR|\$)\s?([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,3})?|[0-9]+(?:\.[0-9]{1,3})?))|(?:\b([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,3})?|[0-9]+\.[0-9]{2})\s?(AED|USD|INR|EUR|GBP|SAR|QAR|OMR|KWD|BHD|SGD)?\b)/gi;
const PAY_STRONG = /(?:rounded\s+)?net\s+amount(?:\s+payable)?|total\s+(?:amount\s+)?(?:to\s+pay|due|payable|outstanding)|amount\s+(?:due|payable|to\s+pay)|to\s+pay|total\s+payable|net\s+payable|payable\s+amount|balance\s+due|bill\s+amount|\bbill\s+(?:of|for)\b|total\s+bill|grand\s+total|current\s+(?:bill|charges|dues)|please\s+pay|pay\s+now|amount\s+outstanding|total\s+outstanding|new\s+balance|statement\s+balance/i;
const PAY_WEAK = /\btotal\b|\bdue\b|\bpay(?:able|ment)?\b|\bbalance\b|\bamount\b/i;
const NOT_PAY = /previous|last\s+(?:bill|payment|month)|paid|received|credit\s+limit|available|minimum|\bmin\b|\bvat\b|\bgst\b|\btax(?:es)?\b|discount|saving|deposit|reward|cash\s?back|consumption|units?\b|kwh|meter|reading|tariff|rate|late\s+(?:fee|payment)|penalty|account\s+(?:no|number)|bill\s+(?:no|number)|electricity|water|gas|sewerage|authority|fees?\b|charges?\b|rental|subtotal|sub-total/i;
const DUE_STRONG = /due\s+(?:date|on|by)|pay(?:able)?\s+(?:by|before|on\s+or\s+before)|to\s+pay\s+by|last\s+date|on\s+or\s+before|before|\bby\b|expir/i;
const NOT_DUE = /bill\s+date|issue|issued|statement\s+date|generated|period|\bfrom\b|billing|invoice\s+date|reading|sent|date\s+of\s+bill|printed|\bon\b\s*$|since|joined|birth/i;

interface Hit<T> { value: T; score: number; index: number }

function contextOf(t: string, index: number) {
  const lineStart = t.lastIndexOf('\n', index - 1) + 1;
  const before = t.slice(lineStart, index);
  const prevStart = t.lastIndexOf('\n', Math.max(0, lineStart - 2));
  const prev = t.slice(prevStart + 1, Math.max(lineStart - 1, prevStart + 1));
  const prev2Start = t.lastIndexOf('\n', Math.max(0, prevStart - 1));
  const prev2 = prevStart > 0 ? t.slice(prev2Start + 1, prevStart) : '';
  const lineEnd = t.indexOf('\n', index);
  const after = t.slice(index, lineEnd < 0 ? undefined : lineEnd);
  // Only the current sentence counts ("…pay by 18 Nov to avoid a late fee of ₹100" ≠ the bill amount).
  const sentence = before.split(/[.;!?](?=\s+[A-Z])|\.\s/).pop() ?? before;
  return { before: sentence.slice(-80), prev: prev.slice(-120), prev2: prev2.slice(-120), after: after.slice(0, 60) };
}

/** The amount to pay and its due date, read from any layout. */
export function scoredDue(t: string, cur: string, receivedAt?: string): { amount?: Money; dueDate?: string; amountScore?: number } {
  const text = t.slice(0, 12000);
  const amounts: Hit<Money>[] = [];
  const counts = new Map<number, number>();
  for (const m of text.matchAll(AMT_RE)) {
    const num = Number((m[2] ?? m[3]).replace(/,/g, ''));
    if (!Number.isFinite(num) || num <= 0) continue;
    const tok = m[1] ?? m[4];
    // Bare numbers that look like years, phone/account fragments or dates are skipped.
    if (!tok && (/^(?:19|20)\d\d\.\d\d$/.test(m[3]) || /[/\-]\s*$/.test(text.slice(Math.max(0, m.index! - 2), m.index!)))) continue;
    const money: Money = { amount: num, currency: tok ? currencyOf(tok) : cur };
    const c = contextOf(text, m.index!);
    const near = `${c.before}`;
    let score = 0;
    if (PAY_STRONG.test(near)) score += 8; else if (PAY_STRONG.test(c.prev)) score += 6; else if (PAY_STRONG.test(c.prev2)) score += 3;
    if (PAY_WEAK.test(near)) score += 2; else if (PAY_WEAK.test(c.prev)) score += 1;
    if (NOT_PAY.test(near.slice(-40))) score -= 6; else if (!near.trim() && NOT_PAY.test(c.prev) && !PAY_STRONG.test(c.prev)) score -= 5;
    if (tok) score += 1;
    // Discounted figures for paying online / early are not the bill amount.
    if (/(?:online|e-?payment|digital|upi|early|prompt)\s*(?:payment|mode)?[^\n]{0,25}$/i.test(near) || /^[^\n]{0,4}(?:for|if)\s+(?:online|e-?payment)/i.test(c.after.slice(String(m[0]).length))) score -= 4;
    amounts.push({ value: money, score, index: m.index! });
    counts.set(num, (counts.get(num) ?? 0) + 1);
  }
  // A total printed more than once (header box + footer) is almost always the amount to pay.
  for (const a of amounts) if ((counts.get(a.value.amount) ?? 0) > 1 && a.score > 0) a.score += 3;
  const bestAmt = amounts.filter(a => a.score >= 4).sort((a, b) => b.score - a.score || b.value.amount - a.value.amount)[0];

  const recv = receivedAt?.slice(0, 10);
  const dates: Hit<string>[] = [];
  for (const d of allDates(text)) {
    const c = contextOf(text, d.index);
    const near = c.before;
    let score = 0;
    if (DUE_STRONG.test(near)) score += 8; else if (DUE_STRONG.test(c.prev)) score += 6; else if (DUE_STRONG.test(c.prev2)) score += 2;
    if (NOT_DUE.test(near.slice(-40))) score -= 6; else if (!near.trim() && NOT_DUE.test(c.prev) && !DUE_STRONG.test(c.prev)) score -= 4;
    if (recv) { if (d.date >= recv) score += 2; else if (d.date < addDaysIso(recv, -7)) score -= 5; }
    // Close to the winning amount (same box) helps.
    if (bestAmt && Math.abs(d.index - bestAmt.index) < 120) score += 2;
    dates.push({ value: d.date, score, index: d.index });
  }
  const bestDate = dates.filter(d => d.score >= 6).sort((a, b) => b.score - a.score || a.index - b.index)[0];
  return { amount: bestAmt?.value, dueDate: bestDate?.value, amountScore: bestAmt?.score };
}

function addDaysIso(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The most plausible total when no label matched: the largest amount in the main body. */
function largestMoney(t: string, cur: string): Money | undefined {
  const xs = allMoney(t.slice(0, 5000)).filter(m => m.currency === cur || cur === 'INR');
  return xs.sort((a, b) => b.amount - a.amount)[0];
}

export function findLast4(t: string): string | undefined {
  return t.match(/(?:(?:[x*•]{2,}[\s-]*)+|ending\s+(?:in|with)?\s*|card\s+no\.?\s*[:\-]?\s*(?:\d{4,6}[\s*x•-]*)?)(\d{4})\b/i)?.[1];
}
export function findPnr(t: string): string | undefined {
  // The value must be a printed code (capitals/digits, not a word), and the label must end
  // as a word: "Booking\nReference" must never yield "ERENCE".
  for (const m of t.matchAll(/\b(?:PNR|booking\s+(?:ref(?:erence)?|id|code)|confirmation\s+(?:no|number|code))\b\.?(?:\s*\(\s*PNR\s*\))?\s*[:#\-]?[ \t]*([A-Za-z0-9]{5,10})\b/gi)) {
    const v = m[1];
    if (/^[A-Z0-9]+$/.test(v) && /\d/.test(v) || /^[A-Z]{6}$/.test(v) && !/^(?:NUMBER|STATUS|DETAIL|TICKET|AIRLINE|FLIGHT|BOOKING|PLEASE|ISSUED)$/.test(v)) return v;
  }
  return undefined;
}
export function findFlight(t: string): { number: string; from?: string; to?: string } | undefined {
  const num = t.match(/\b(6E|AI|UK|SG|QP|IX|I5|G8|EK|QR|EY|SQ|LH|BA|AF|KL|TK|UA|AA|DL|[A-Z]{2})[\s-]?(\d{2,4})\b/);
  if (!num) return undefined;
  const route = t.match(/\b([A-Z]{3})\s*(?:→|->|–|-|to)\s*([A-Z]{3})\b/);
  return { number: `${num[1]}${num[2]}`, from: route?.[1], to: route?.[2] };
}

// ---------- Classification ----------

const SIGNALS: Record<Exclude<SectionId, 'today' | 'people' | 'notes'>, RegExp[]> = {
  money: [/credit\s+card/i, /card\s+statement/i, /total\s+amount\s+due/i, /minimum\s+amount\s+due/i, /credit\s+limit/i, /reward\s+points/i],
  investments: [/consolidated\s+account\s+statement/i, /\bCAS\b/, /folio/i, /\bNAV\b/, /contract\s+note/i, /demat/i, /holding\s+statement/i, /\bSIP\b/, /mutual\s+fund/i, /units\s+allotted/i, /\bISIN\b/i, /redemption/i],
  subscriptions: [/subscription/i, /renew(al|ed|s)?/i, /membership/i, /google\s+play/i, /app\s+store|apple\s+(services|media)/i, /your\s+plan/i, /recurring/i, /auto[\s-]?renew/i, /billing\s+cycle/i, /\/\s?(mo|month|yr|year)\b/i],
  travel: [/e-?ticket/i, /\bPNR\b/, /boarding\s+pass/i, /itinerary/i, /flight/i, /booking\s+confirm/i, /hotel/i, /web\s+check-?in/i, /IRCTC/i, /reservation/i, /departure/i],
  bills: [/\bbill\b/i, /invoice/i, /premium/i, /\bEMI\b/i, /electricity/i, /broadband|fibre|fiber/i, /postpaid/i, /insurance/i, /\brent\b/i, /property\s+tax/i, /gas\s+connection/i, /water\s+bill/i, /school\s+fee/i, /due\s+date/i],
  health: [/appointment/i, /lab\s+report/i, /prescription/i, /pharmacy/i, /diagnostic/i, /consultation/i, /vaccin/i],
  orders: [/order\s+(?:placed|confirmed|#|id|no|number|received|delivered)/i, /\bshipped\b|dispatched|\bshipment\b/i, /on (?:its|the) way/i, /out\s+for\s+delivery/i, /\bdelivered\b/i, /tracking\s+(?:id|number|no)|\bAWB\b/i, /arriving/i, /your\s+(?:order|package|parcel|shipment)/i, /swiggy|zomato|blinkit|zepto|instamart|bigbasket/i]
};

export function classify(subject: string, text: string): { section: SectionId; scores: Record<string, number> } {
  const scores: Record<string, number> = {};
  const head = text.slice(0, 4000);
  for (const [sec, res] of Object.entries(SIGNALS)) {
    scores[sec] = res.reduce((s, re) => s + (re.test(subject) ? 3 : 0) + (re.test(head) ? 1 : 0), 0);
  }
  // A service period range ("Nov 10–Dec 10, 2026") on a receipt is the mark of a subscription.
  if (scores.orders < 4 && scores.travel < 3 && servicePeriod(head)) scores.subscriptions += 4;
  if (scores.money >= 4) scores.bills -= 2;
  if (scores.subscriptions >= 4 && !/\bbill\b|due\s+date/i.test(subject)) scores.bills -= 1;
  // Shipment wording in the subject beats generic 'invoice'/'booking' words in order emails.
  if (/shipped|dispatched|shipment|out for delivery|delivered|arriving|on (?:its|the) way|order (?:placed|confirmed)|your order|\border\b/i.test(subject)) scores.orders += 4;
  if (scores.orders >= 4) { scores.bills -= 2; scores.travel -= 2; }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return { section: (best && best[1] > 0 ? best[0] : 'notes') as SectionId, scores };
}

export function senderName(from: string | undefined): string {
  if (!from) return 'Unknown';
  const name = from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  // "Flipkart.com", "Amazon.in" → the brand; "Trip.com" stays (that is its name).
  if (name && !/no-?reply|alerts?|info|notification/i.test(name)) return /^trip\.com$/i.test(name) ? name : name.replace(/\.(?:com|in|co\.in|net)$/i, '');
  const domain = from.match(/@([^>\s]+)/)?.[1] ?? from;
  const core = domain.split('.').filter(p => !/^(mail|email|e|alerts?|info|noreply|notify|com|co|in|net|org|bank|nse|bse)$/i.test(p))[0] ?? domain;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

/** Personal mailbox providers: one person's address there says nothing about anyone else's. */
const PERSONAL_MAIL = /^(?:g(?:oogle)?mail\.com|yahoo\.[a-z.]+|ymail\.com|rocketmail\.com|outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|icloud\.com|me\.com|mac\.com|aol\.com|proton(?:mail)?\.[a-z.]+|pm\.me|zoho(?:mail)?\.[a-z.]+|rediff(?:mail)?\.com|gmx\.[a-z.]+|mail\.com|yandex\.[a-z.]+|fastmail\.[a-z.]+|tutanota\.[a-z.]+|hey\.com)$/;
export const isPersonalMailDomain = (d: string) => PERSONAL_MAIL.test(d.toLowerCase());

/** Who a "track / ignore this sender" decision applies to: the company's domain — but for a
 *  personal mailbox (gmail.com, outlook.com…) only that one address, so ignoring one friend's
 *  mail never mutes every Gmail user (including your own forwards). */
export function senderDomain(from: string | undefined): string {
  const addr = from?.match(/<([^>\s]+@[^>\s]+)>/)?.[1] ?? from?.match(/([^\s<>"]+@[^\s<>"]+)/)?.[1];
  const dom = addr?.split('@')[1]?.toLowerCase();
  if (dom && isPersonalMailDomain(dom)) return addr!.toLowerCase();
  return (dom ?? from ?? 'unknown').toLowerCase();
}

/** PDFs and HTML mails print look-alike characters: "03∶20" (ratio sign), full-width digits,
 *  non-breaking spaces, unicode dashes. Fold them to plain ASCII before reading anything. */
export function normalizeGlyphs(s: string): string {
  return s
    .replace(/[\u2236\uFF1A\uA789\uFE13\uFE55\u02D0]/g, ':')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/[\uFF10-\uFF19]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48));
}

export interface Extracted {
  section: SectionId;
  confidence: number;
  summary: string;
  entity: { type: EntityType; data: any };
  missing?: string[];
}

export const addCycle = (iso: string, cycle: string) => {
  const d = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (cycle === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else if (cycle === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (cycle === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  else if (cycle === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else return undefined;
  return d.toISOString().slice(0, 10);
};

/** The length a plan is sold for ("Custom 12-month plan", "annual plan", "3-month pack"): it beats
 *  loose wording such as "your monthly plan has been renewed". */
export function planCycle(t: string): 'monthly' | 'quarterly' | 'yearly' | undefined {
  if (/\b(?:12|twelve)[\s-]?months?\b(?![\s-]*(?:free|trial|warranty|emi|installment))|\b(?:annual|yearly|1[\s-]?year|one[\s-]year|365[\s-]?days?)\s+(?:plan|pack|subscription|membership|package|renewal)/i.test(t)) return 'yearly';
  if (/\b(?:3|three)[\s-]?months?\s+(?:plan|pack|subscription|package)|\bquarterly\s+(?:plan|pack|subscription)/i.test(t)) return 'quarterly';
  if (/\b(?:1|one)[\s-]?month\s+(?:plan|pack|subscription)|\b30[\s-]?days?\s+(?:plan|pack)/i.test(t)) return 'monthly';
  return undefined;
}

const EVENT_HINT = /cinema|movie|screen\s*\d|showtime|concert|\barena\b|stadium|theatre|theater|tickets?\s+(?:for|to)\b|your\s+seats?|platinumlist|ticketmaster|bookmyshow/i;

export function detectCycle(t: string): 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'unknown' {
  const plan = planCycle(t);
  if (plan) return plan;
  if (/annual|yearly|per\s+year|\/\s?yr|\/\s?year|12[\s-]+months?|1\s+year/i.test(t)) return 'yearly';
  if (/quarter|3\s+months/i.test(t)) return 'quarterly';
  if (/weekly|per\s+week|\/\s?wk/i.test(t)) return 'weekly';
  if (/month|\/\s?mo\b/i.test(t)) return 'monthly';
  return 'unknown';
}

// Card issuers by sender domain, then by name in the text ("estatement@yes.bank.in" is YES Bank).
const ISSUERS: [RegExp, string][] = [
  [/hdfcbank/i, 'HDFC Bank'], [/icicibank/i, 'ICICI Bank'], [/sbicard|sbi\s*card/i, 'SBI Card'], [/axisbank|axis\s+bank/i, 'Axis Bank'],
  [/kotak/i, 'Kotak Mahindra Bank'], [/yes\.?bank|yesbank/i, 'YES Bank'], [/rblbank|rbl\s+bank/i, 'RBL Bank'], [/idfcfirst|idfc\s+first/i, 'IDFC FIRST Bank'],
  [/indusind/i, 'IndusInd Bank'], [/aubank|au\s+small\s+finance/i, 'AU Small Finance Bank'], [/americanexpress|aexp|amex/i, 'American Express'],
  [/hsbc/i, 'HSBC'], [/\bsc\.com|standard\s*chartered/i, 'Standard Chartered'], [/citi(?:bank)?\b/i, 'Citibank'], [/bobcard|bank\s+of\s+baroda|bobfinancial/i, 'BOBCARD'],
  [/federalbank|federal\s+bank/i, 'Federal Bank'], [/getonecard|onecard/i, 'OneCard'], [/dbs\b|digibank/i, 'DBS Bank'], [/bankofindia|bank\s+of\s+india/i, 'Bank of India'],
  [/canarabank|canara\s+bank/i, 'Canara Bank'], [/pnb|punjab\s+national/i, 'PNB'], [/unionbank|union\s+bank/i, 'Union Bank'], [/hsbc/i, 'HSBC'], [/scapia/i, 'Scapia'], [/slice/i, 'slice'],
  // UAE
  [/emiratesnbd|emirates\s*nbd|\bliv\.me\b/i, 'Emirates NBD'], [/bankfab|first\s+abu\s+dhabi\s+bank/i, 'First Abu Dhabi Bank'], [/adcb|abu\s+dhabi\s+commercial/i, 'ADCB'],
  [/mashreq/i, 'Mashreq'], [/rakbank|rak\s*bank/i, 'RAKBANK'], [/emiratesislamic|emirates\s+islamic/i, 'Emirates Islamic'], [/dib\.ae|dubai\s+islamic\s+bank/i, 'Dubai Islamic Bank'],
  [/adib|abu\s+dhabi\s+islamic/i, 'ADIB'], [/cbd\.ae|commercial\s+bank\s+of\s+dubai/i, 'Commercial Bank of Dubai'], [/deemfinance|\bdeem\b/i, 'Deem'],
  [/wio\.io|wiobank|\bwio\s+bank/i, 'Wio Bank'], [/mawarid/i, 'Mawarid Finance'], [/nbf\.ae|national\s+bank\s+of\s+fujairah/i, 'National Bank of Fujairah'], [/ajmanbank|ajman\s+bank/i, 'Ajman Bank'],
  [/citibank\.ae|citi\s*uae/i, 'Citibank'], [/hsbc\.ae/i, 'HSBC']
];
export function institutionOf(from: string | undefined, text: string): string | undefined {
  const dom = from?.match(/@([^>\s]+)/)?.[1] ?? '';
  return ISSUERS.find(([re]) => re.test(dom))?.[1] ?? ISSUERS.find(([re]) => re.test(text.slice(0, 1500)))?.[1];
}
/** "Card number XXXX98" / "XXXXXXXXXXXXXX98": the visible digits when fewer than four are shown. */
const maskedTail = (t: string) => t.match(/(?:card\s*(?:number|no\.?)?[^\n\d]{0,30}?)(?:[x*•]{2,}[\s-]*)+(\d{2,3})\b/i)?.[1];
const explicitStatementDate = (t: string) => { const m = t.match(/statement\s+date\s*[:\-]?\s*([0-9]{1,2}[\/\-. ][0-9A-Za-z]{1,9}[\/\-. ][0-9]{2,4})/i); return m ? parseDate(m[1]) : undefined; };
/** "Statement Period 15/07/2026 To 14/08/2026" → the statement is dated at the end of the period. */
const periodEnd = (t: string) => { const m = t.match(/statement\s+period\s*[:\-]?\s*\S+\s+(?:to|-|–)\s+([0-9]{1,2}[\/\-. ][0-9A-Za-z]{1,9}[\/\-. ][0-9]{2,4})/i); return m ? parseDate(m[1]) : undefined; };

/** Build a draft entity for a given section from free text. */
/** Figures read by position from the PDF layout (see layout.ts); they win over text heuristics. */
export interface Hints { totalDue?: Money; minDue?: Money; dueDate?: string; statementDate?: string }

export function buildEntity(section: SectionId, from: string | undefined, subject: string, text: string, receivedAt?: string, hints: Hints = {}): Extracted | undefined {
  const who = senderName(from);
  const all = `${subject}\n${text}`;
  const cur = dominantCurrency(all, from);
  const conf = 0.6;
  // Figures read from the layout without a currency mark take the document's currency.
  const own = (m?: Money) => (m && !m.currency ? { ...m, currency: cur } : m);
  hints = { ...hints, totalDue: own(hints.totalDue), minDue: own(hints.minDue) };

  if (section === 'money') {
    const smart = scoredDue(all, cur, receivedAt);
    // A card statement's own "Total Amount Due" line is the truth, even when it is 0.00.
    const stated = findLabeled(all, [/total\s+amount\s+due/, /total\s+(?:payment\s+)?due\b/, /total\s+outstanding/], 'money', cur) as Money | undefined;
    const total = hints.totalDue ?? stated ?? ((smart.amountScore ?? 0) >= 8 ? smart.amount : undefined) ?? labeled.totalDue(all, cur) ?? smart.amount;
    // "Payment Due Date: Not Applicable" / nothing due → there is no due date to ask for.
    const noDue = /payment\s+due\s+date\s*[:\-]?\s*(?:not\s+applicable|n\.?\s?a\.?(?![a-z])|nil|-{1,3}\s*$)/im.test(all) || total?.amount === 0;
    const bank = institutionOf(from, all) ?? who;
    const data = {
      kind: 'credit_card', institution: bank, last4: findLast4(all) ?? maskedTail(all), currency: total?.currency ?? cur,
      outstanding: total?.amount, minDue: hints.minDue?.amount ?? labeled.minDue(all, cur)?.amount,
      dueDate: noDue && total?.amount === 0 ? undefined : hints.dueDate ?? labeled.dueDate(all) ?? (noDue ? undefined : smart.dueDate),
      statementDate: hints.statementDate ?? explicitStatementDate(all) ?? periodEnd(all) ?? labeled.statementDate(all), limit: labeled.creditLimit(all, cur)?.amount
    };
    const missing = (['outstanding', 'dueDate'] as const).filter(k => data[k] == null && !(k === 'dueDate' && noDue));
    return { section, confidence: missing.length ? 0.55 : 0.85, entity: { type: 'card', data }, summary: `${bank} card${data.last4 ? ' ••' + data.last4 : ''} statement${data.outstanding === 0 ? ' · nothing due' : ''}`, missing };
  }
  if (section === 'subscriptions') {
    const store = /google\s*play/i.test(all) ? 'google_play' : /app\s*store|apple/i.test(all) ? 'app_store' : 'direct';
    const named = all.match(/(?:subscription to|subscribed to|renewal of|membership (?:for|of)|your)\s+([A-Z][\w+ .&'-]{2,40}?)(?:\s+(?:subscription|membership|plan|has|is|will|on|at|for|\(|-)|[.,\n:])/)?.[1];
    const receiptOf = all.match(/receipt\s+from\s+([A-Z][\w&'.-]*(?:[ ,]+[A-Z][\w&'.-]*){0,4})/)?.[1];
    const merchant = (store !== 'direct' ? named ?? who : receiptOf ?? who).trim();
    // The period the payment covers is the best evidence of validity and cycle.
    const period = servicePeriod(all);
    const cycle = period && cycleFromDays(period.days) !== 'unknown' ? cycleFromDays(period.days) : detectCycle(all);
    const planLine = period ? all.split('\n').find(l => servicePeriod(l)) : undefined;
    const plan = planLine?.split(/\s{2,}|\t/)[0]?.replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d.*$/i, '').trim() || undefined;
    const perPeriod = all.match(/(?:[₹$€£]|AED|USD|INR|Rs\.?)\s?[\d,.]+\s?\/\s?(?:mo|month|yr|year)/i);
    const money = labeled.amountPaid(all, cur) ?? (perPeriod ? parseMoney(perPeriod[0], cur) : undefined) ?? largestMoney(all, cur);
    const lastCharged = receivedAt?.slice(0, 10);
    let validTill = period?.end ?? labeled.validTill(all);
    let validEstimated = false;
    if (!validTill && lastCharged && cycle !== 'unknown') { validTill = addCycle(lastCharged, cycle); validEstimated = true; }
    const cancelled = /cancel(?:l)?ed|has\s+expired|subscription\s+ended/i.test(all);
    const data = { merchant, plan: plan && plan.length < 40 && plan !== merchant ? plan : undefined, amount: money?.amount, currency: money?.currency ?? cur, cycle, lastCharged: period?.start && (!lastCharged || period.start <= lastCharged) ? lastCharged ?? period.start : lastCharged, validTill, renewsOn: cancelled ? undefined : validTill, validEstimated, autoRenew: !cancelled && !/will\s+not\s+renew|auto[\s-]?renew(?:al)?\s+(?:is\s+)?off/i.test(all), store, active: !cancelled };
    const missing = (['amount', 'validTill'] as const).filter(k => data[k] == null);
    return { section, confidence: missing.length ? 0.55 : 0.85, entity: { type: 'subscription', data }, summary: `${merchant} subscription`, missing };
  }
  if (section === 'travel') {
    const fl = findFlight(all);
    // A cinema / concert / event booking is a ticket, not a trip (no flight, train or PNR in it).
    if (!fl && !/IRCTC|train\s+no|\bPNR\b|boarding|itinerary|check-?in\s+date|hotel/i.test(all) && EVENT_HINT.test(all)) {
      const ref = all.match(/(?:booking|order|confirmation)\s*(?:id|no\.?|number|ref(?:erence)?)?\s*[-:#]?\s*((?=[A-Z0-9]*\d)[A-Z0-9]{5,14})\b/i)?.[1];
      const title = subject.replace(/^(?:fwd?|re):\s*/i, '').replace(/your\s+ticket\s+to:?|purchase\s+confirmation|booking\s+confirmed:?|order\s*#?\s*\d+|[-–!]+\s*$/gi, ' ').replace(/\s+/g, ' ').trim() || who;
      const data = { kind: /cinema|movie|film|screen\s*\d/i.test(all) ? 'movie' : 'other', title, provider: who, start: parseDate(all), ref, currency: cur };
      return { section, confidence: 0.6, entity: { type: 'ticket', data }, summary: `${title} · tickets`, missing: [] };
    }
    const start = findLabeled(all, [/depart(?:ure|s)?/, /journey\s+date/, /date\s+of\s+(?:travel|journey)/, /check-?in/, /travel\s+date/], 'date', cur) ?? parseDate(all);
    const train = /IRCTC|train\s+no/i.test(all);
    const data = {
      mode: train ? 'train' : /hotel|check-?in date|stay/i.test(all) && !fl ? 'hotel' : 'flight',
      title: fl?.from && fl?.to ? `${fl.from} → ${fl.to}` : subject.slice(0, 60),
      carrier: who, number: train ? all.match(/train\s+no\.?\s*[:\-]?\s*(\d{5})/i)?.[1] : fl?.number,
      pnr: findPnr(all), from: fl?.from, to: fl?.to, start
    };
    return { section, confidence: start ? 0.8 : 0.5, entity: { type: 'trip', data }, summary: `${data.title}${data.pnr ? ' · PNR ' + data.pnr : ''}`, missing: start ? [] : ['start'] };
  }
  if (section === 'health') {
    const data = { title: subject, body: text.slice(0, 600), remindAt: labeled.dueDate(all) ?? parseDate(all), color: 'rose' };
    return { section, confidence: conf, entity: { type: 'note', data }, summary: subject };
  }
  if (section === 'bills') {
    const category = /insurance|premium|policy/i.test(all) ? 'insurance' : /\bEMI\b|loan/i.test(all) ? 'loan' : /electric|water|\bgas\b|broadband|postpaid|mobile|dth|fibre|fiber|internet|telecom|utility|dewa|taqa|addc|sewa|etisalat|\bdu\b/i.test(all) ? 'utility' : /\brent\b/i.test(all) ? 'rent' : /school|tuition|college|exam\s+fee/i.test(all) ? 'education' : /\btax\b/i.test(all) ? 'tax' : 'other';
    const smart = scoredDue(all, cur, receivedAt);
    // A clearly labelled total found by scoring beats the label table (which can pick a line item).
    const money = hints.totalDue ?? ((smart.amountScore ?? 0) >= 8 ? smart.amount : undefined) ?? labeled.totalDue(all, cur) ?? smart.amount ?? labeled.amountPaid(all, cur) ?? largestMoney(all, cur);
    const data = {
      payee: who, category, amount: money?.amount, currency: money?.currency ?? cur, dueDate: hints.dueDate ?? labeled.dueDate(all) ?? smart.dueDate,
      paid: billPaid(subject, text, hints.dueDate ?? labeled.dueDate(all) ?? smart.dueDate, receivedAt),
      recurring: /month/i.test(all) ? 'monthly' : /annual|yearly/i.test(all) ? 'yearly' : 'none',
      reference: all.match(/(?:account|consumer|policy|customer|CA|loan)\s*(?:no|number|id)\.?\s*[:\-]?\s*([A-Z0-9\-/]{5,20})/i)?.[1]
    };
    const missing = (['amount', 'dueDate'] as const).filter(k => data[k] == null && !(k === 'dueDate' && data.paid));
    return { section, confidence: missing.length ? 0.55 : 0.85, entity: { type: 'bill', data }, summary: `${who}`, missing };
  }
  if (section === 'orders') {
    const o = parseOrder(who, from, subject, text, receivedAt ?? new Date().toISOString());
    if (!o) return undefined;
    return { section, confidence: 0.85, entity: { type: 'order', data: o }, summary: `${o.merchant}: ${o.items} · ${STATUS_LABEL[o.status]}`, missing: [] };
  }
  if (section === 'investments') return undefined; // handled by the investments extractor
  return { section: 'notes', confidence: 0.2, entity: { type: 'note', data: { title: subject || 'Email', body: text.slice(0, 800) } }, summary: subject || 'Unclassified email' };
}

/** Is this mail a payment confirmation (rather than a new bill)? Statements routinely print
 *  "Last payment received", "Thank you for your payment of …" for the previous cycle, so body wording
 *  only counts when the mail carries no due date still ahead of it. */
export function billPaid(subject: string, text: string, dueDate?: string, receivedAt?: string): boolean {
  const PAID = /payment\s+(?:received|successful|confirmation|confirmed)|thank\s+you\s+for\s+(?:your\s+)?payment|has\s+been\s+paid|paid\s+successfully|receipt\s+for\s+(?:your\s+)?payment/i;
  if (PAID.test(subject)) return true;
  if (/\b(?:bill|statement|invoice|due|reminder)\b/i.test(subject) && !/receipt|paid/i.test(subject) && dueDate) return false;
  const body = text.replace(/(?:last|previous|prev\.?)\s+(?:month'?s?\s+)?payment[^\n]{0,60}/gi, ' ');
  if (!PAID.test(body)) return false;
  const day = (receivedAt ?? new Date().toISOString()).slice(0, 10);
  return !(dueDate && dueDate >= day);
}

/** Classify, then build. Investment emails without parseable data return undefined. */
export function extractGeneric(from: string | undefined, subject: string, text: string, receivedAt?: string, forceSection?: SectionId, hints?: Hints): Extracted | undefined {
  const section = forceSection ?? classify(subject, text).section;
  return buildEntity(section, from, subject, text, receivedAt, hints);
}
