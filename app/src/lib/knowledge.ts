// Navras Knowledge: how companies write their emails, learned once and used by every phone, so a
// format the engine has read once is never sent to the engine again, on any device.
//
// • When the engine reads a company's mail, the phone keeps its *format*: the label written before
//   each value ("Total Amount Due", "Booking reference", "Screen"), the company, and what kind of
//   mail that sender sends. Never a value: no amounts, dates, names, seats or references.
// • A format is accepted only if it re-reads that same mail to exactly what the engine found (every
//   value checked against the mail first). A careless or invented engine answer can't become a rule.
// • Your corrections in Review teach it too, under the same rule: your value must be written in the
//   mail, next to its label.
// • Accepted formats are shared at once (anonymously) and every phone fetches them in buckets of many
//   companies, so nobody can tell which companies you deal with. Personal senders are never learned.
import type { EngineResult, EngineKind } from './engine';
import { allDates, parseAmount, isPersonalMailDomain, findLast4 } from './ingest/extract';
import { dominantCurrency } from './money';

export const KNOW_V = 2;

type F = keyof EngineResult;
interface Spec { money?: F[]; num?: F[]; dates?: F[]; text?: F[]; need: F[] }
/** The fields a format can carry per kind of mail, and those that must be found to skip the engine. */
export const FIELDS: Partial<Record<EngineKind, Spec>> = {
  card_statement: { money: ['total_due', 'minimum_due', 'credit_limit', 'available_limit'], dates: ['due_date', 'statement_date'], need: ['total_due', 'due_date'] },
  bill: { money: ['amount'], dates: ['due_date'], text: ['reference'], need: ['amount', 'due_date'] },
  subscription: { money: ['amount'], dates: ['valid_till'], text: ['plan'], need: ['amount', 'valid_till'] },
  payment_receipt: { money: ['amount'], text: ['reference'], need: ['amount'] },
  event_ticket: { money: ['amount'], dates: ['event_start'], text: ['event_name', 'venue', 'seats', 'booking_ref'], need: ['event_name', 'event_start'] },
  investment: { money: ['amount'], num: ['units', 'nav'], dates: ['txn_date'], text: ['fund_scheme', 'folio'], need: ['fund_scheme', 'units'] }
};
/** What a text value may look like (anything else read after a label is not taken). */
const SHAPE: Partial<Record<F, RegExp>> = {
  booking_ref: /^[A-Z0-9][A-Z0-9-]{3,19}$/i, reference: /^[A-Z0-9][A-Z0-9/-]{3,29}$/i, folio: /^[0-9][0-9/ ]{3,24}$/,
  seats: /^[A-Z0-9][A-Z0-9 ,-]{0,40}$/i, event_name: /^.{2,90}$/, venue: /^.{3,90}$/, fund_scheme: /^.{6,120}$/, plan: /^.{2,60}$/
};
/** Kinds whose sender pattern is shared (business mail only: never personal or unknown mail). */
const SHARED_KINDS: EngineKind[] = ['card_statement', 'bill', 'subscription', 'payment_receipt', 'order', 'event_ticket', 'travel', 'investment', 'insurance', 'loan', 'bank_statement', 'promotion', 'newsletter', 'security_alert'];
const NOISE_KINDS: EngineKind[] = ['promotion', 'newsletter', 'security_alert'];
/** Subjects that are never filed away on a sender's history alone. */
export const TRANSACTIONAL = /\b(bill|statement|invoice|receipt|payment|paid|due|order|shipped|deliver|booking|booked|ticket|itinerary|e-?ticket|renew|subscription|policy|premium|emi|folio|nav|refund|debited|credited|confirm|reservation|pnr|flight|boarding|units|allot)/i;

// Words a label may be made of. Anything else (a name, a number) ends the label, so a learned label
// can never carry personal details.
const LABEL = new Set(('total amount due payment date minimum min statement balance outstanding bill billing invoice net payable pay by before on of the your this current previous new charges charge credit limit available card account period from to till until valid validity expiry expires renewal renews next plan subscription premium instalment installment emi order value grand subtotal sub tax vat gst paid received receipt transaction booking reference ref last final closing opening monthly annual price fee fees cost rent service usage amt dt cash purchase id no number confirmation code pnr movie film event show showtime time venue cinema location theatre theater screen hall seat seats row tickets ticket experience scheme fund name folio units unit allotted nav applicable processed redemption switch sip investment at for in is are has been name').split(' '));
const STRONG = /\b(total|amount|due|balance|outstanding|payable|minimum|min|limit|available|premium|price|value|fee|charges|date|renewal|renews|expiry|valid|validity|until|till|next|amt|dt|reference|ref|booking|confirmation|code|pnr|movie|film|event|show|showtime|venue|cinema|location|theatre|theater|screen|hall|seat|seats|scheme|fund|folio|units|nav|plan|id|number|no)\b/;
const words = (s: string) => s.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(Boolean);
const trailing = (ws: string[]) => { const out: string[] = []; for (let i = ws.length - 1; i >= 0 && out.length < 5; i--) { if (!LABEL.has(ws[i])) break; out.unshift(ws[i]); } return out; };

/** The label just before position `at`: in the same table cell, or alone on the line above. */
function labelBefore(text: string, at: number): string | undefined {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const cell = (text.slice(Math.max(start, at - 80), at).split(/\s{3,}|\t/).pop() ?? '').replace(/^.*\d/, '').replace(/(?:\b[A-Z]{3}\b|[₹$€£]|\bRs\.?|\bDhs?\.?)\s*$/i, '');
  let ws = trailing(words(cell));
  if (!ws.length && cell.trim().replace(/[:\-–|]/g, '') === '') {
    const prevEnd = start - 1, prevStart = text.lastIndexOf('\n', prevEnd - 1) + 1;
    ws = trailing(words(text.slice(prevStart, prevEnd)));
  }
  const label = ws.join(' ');
  return label && STRONG.test(label) ? label : undefined;
}

const NUM_RE = /\d[\d,]*(?:\.\d+)?/g;
/** Units and NAV: always a plain decimal ("109.461" is never a thousands separator). */
const plain = (s: string) => { const v = Number(s.replace(/,/g, '')); return Number.isFinite(v) ? v : undefined; };
const same = (a: number, b: number) => Math.abs(a - b) < 0.0005 * Math.max(1, Math.abs(b)) || Math.round(a * 100) === Math.round(b * 100);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelRe = (label: string) => new RegExp(`${label.split(' ').map(esc).join('[\\s:-]+')}\\b`, 'gi');
const TIME = /(\d{1,2}):(\d{2})\s*(am|pm)?/i;
const withTime = (date: string, rest: string) => { const t = rest.match(TIME); if (!t) return date; let h = Number(t[1]); if (t[3]) h = (h % 12) + (/pm/i.test(t[3]) ? 12 : 0); return h < 24 ? `${date}T${String(h).padStart(2, '0')}:${t[2]}` : date; };

/** The value written after a label (same line, or the start of the next line). */
function after(text: string, label: string, type: 'money' | 'num' | 'date' | 'text', timed = false): number | string | undefined {
  for (const m of text.matchAll(labelRe(label))) {
    const from = m.index! + m[0].length;
    if (type === 'text') {
      // Rest of the cell: up to the end of the line or the next column (3+ spaces).
      let rest = text.slice(from, from + 140).replace(/^[\s:–|-]*(?:is\s+)?/i, '');
      if (!rest || rest.startsWith('\n')) rest = text.slice(from, from + 160).replace(/^[^\n]*\n\s*/, '');
      const v = rest.split(/\n|\s{3,}|\t/)[0].trim().replace(/[.,;]$/, '');
      if (v) return v;
      continue;
    }
    const rest = text.slice(from, from + 60).replace(/^[^\n\d]{0,24}(?:\n\s*)?/, '');
    // A date, with the time written right after it when there is one ("21 Dec 2026, 7:30 PM").
    if (type === 'date') { const d = allDates(rest).find(x => x.index < 4); if (d) return timed ? withTime(d.date, rest.slice(d.index, d.index + 40).split('\n')[0]) : d.date; continue; }
    const n = rest.match(/^(?:[A-Z]{3}\s*|[₹$€£]\s*|Rs\.?\s*)?(\d[\d,]*(?:\.\d+)?)/i);
    const v = n ? (type === 'num' ? plain(n[1]) : parseAmount(n[1])) : undefined;
    if (v != null) return v;
  }
  return undefined;
}

/** One email's format (labels only) — what is shared. */
export interface Learned { v: 2; domain: string; sender: string; kind: EngineKind; company?: string; anchors?: Record<string, string> }
/** What is known about one company domain: its senders' kinds of mail, and its formats per kind. */
export interface DomainKnowledge { senders?: Record<string, Record<string, number>>; tpl?: Record<string, { company?: string; anchors: Record<string, string[] | string> }> }

const addrOf = (from?: string) => (from?.match(/<([^>]+)>/)?.[1] ?? from ?? '').trim().toLowerCase();
const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : v);
const sameVal = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? same(a, b) : typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d{2}-\d{2}/.test(b) ? a.slice(0, a.length >= b.length ? b.length : 10) === b.slice(0, a.length >= b.length ? b.length : 10) : norm(a) === norm(b));

/** Learns a format from a reading the checks accepted (the engine's, or yours in Review). Only labels
 *  that re-read this very mail to the same values are kept. */
export function learnFrom(r: EngineResult, text: string, from: string | undefined, subject = ''): Learned | undefined {
  const addr = addrOf(from);
  const domain = addr.split('@')[1];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || isPersonalMailDomain(domain) || !SHARED_KINDS.includes(r.kind)) return undefined;
  const out: Learned = { v: 2, domain, sender: addr, kind: r.kind };
  if (r.company && r.company.length <= 60 && !/\d/.test(r.company)) out.company = r.company;
  const spec = FIELDS[r.kind];
  if (!spec) return out;
  const full = `${subject}\n${text}`;
  const anchors: Record<string, string> = {};
  const tryLabel = (f: F, label: string | undefined, type: 'money' | 'num' | 'date' | 'text') => {
    if (!label || anchors[f]) return;
    if (sameVal(after(full, label, type, f === 'event_start'), r[f])) anchors[f] = label;
  };
  for (const [type, fs] of [['money', spec.money], ['num', spec.num]] as const) for (const f of fs ?? []) {
    const v = r[f]; if (typeof v !== 'number') continue;
    for (const m of full.matchAll(NUM_RE)) { const n = type === 'num' ? plain(m[0]) : parseAmount(m[0]); if (n != null && same(n, v)) tryLabel(f, labelBefore(full, m.index!), type); if (anchors[f]) break; }
  }
  if (spec.dates?.length) {
    const dates = allDates(full);
    for (const f of spec.dates) { const v = (r[f] as string | undefined)?.slice(0, 10); if (!v) continue; for (const d of dates) if (d.date === v) { tryLabel(f, labelBefore(full, d.index), 'date'); if (anchors[f]) break; } }
  }
  for (const f of spec.text ?? []) {
    const v = r[f]; if (typeof v !== 'string' || v.trim().length < 2) continue;
    const at = full.toLowerCase().indexOf(v.trim().toLowerCase());
    if (at >= 0) tryLabel(f, labelBefore(full, at), 'text');
  }
  if (Object.keys(anchors).length) out.anchors = anchors;
  return out;
}

/** Adds one learned format to knowledge (alternative labels per field kept, most recent first). */
export function absorb(k: Record<string, DomainKnowledge>, l: Learned) {
  const d = (k[l.domain] ??= {});
  const s = ((d.senders ??= {})[l.sender] ??= {});
  s[l.kind] = (s[l.kind] ?? 0) + 1;
  if (l.anchors && Object.keys(l.anchors).length) {
    const t = ((d.tpl ??= {})[l.kind] ??= { anchors: {} });
    for (const [f, a] of Object.entries(l.anchors)) t.anchors[f] = [a, ...list(t.anchors[f]).filter(x => x !== a)].slice(0, 3);
    if (l.company) t.company = l.company;
  }
}
const list = (a: string[] | string | undefined) => (Array.isArray(a) ? a : a ? [a] : []);

/** Merges published (shared) and own knowledge for a domain; own labels are tried first. */
export function merged(shared?: DomainKnowledge, own?: DomainKnowledge): DomainKnowledge | undefined {
  if (!shared && !own) return undefined;
  const senders: Record<string, Record<string, number>> = {};
  for (const src of [shared?.senders, own?.senders]) for (const [a, ks] of Object.entries(src ?? {})) { const t = (senders[a] ??= {}); for (const [kk, n] of Object.entries(ks)) t[kk] = (t[kk] ?? 0) + n; }
  const tpl: NonNullable<DomainKnowledge['tpl']> = {};
  for (const src of [own?.tpl, shared?.tpl]) for (const [kk, t] of Object.entries(src ?? {})) {
    const cur = (tpl[kk] ??= { company: t.company, anchors: {} });
    cur.company ??= t.company;
    for (const [f, a] of Object.entries(t.anchors)) cur.anchors[f] = [...new Set([...list(cur.anchors[f]), ...list(a)])];
  }
  return { senders, tpl };
}

/** Reads a mail with what is known about its sender. Returns an engine-shaped answer when Navras is
 *  sure (a known noise sender, or a known format with every needed value found), else undefined. */
export function readWithKnowledge(k: DomainKnowledge | undefined, mail: { from?: string; subject?: string; text: string }): EngineResult | undefined {
  if (!k) return undefined;
  const addr = addrOf(mail.from);
  const seen = k.senders?.[addr] ?? {};
  const total = Object.values(seen).reduce((a, b) => a + b, 0);
  const subject = mail.subject ?? '';
  const noise = NOISE_KINDS.reduce((a, kk) => a + (seen[kk] ?? 0), 0);
  if (total >= 3 && noise / total >= 0.9 && !TRANSACTIONAL.test(subject)) {
    const top = NOISE_KINDS.slice().sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0))[0];
    return { kind: top, confidence: 0.9 };
  }
  const full = `${subject}\n${mail.text}`;
  const kinds = Object.keys(k.tpl ?? {}).sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0)) as EngineKind[];
  for (const kind of kinds) {
    const spec = FIELDS[kind], t = k.tpl![kind];
    if (!spec || !t) continue;
    const out: EngineResult = { kind, confidence: 0.9, company: t.company };
    const read = (fs: F[] | undefined, type: 'money' | 'num' | 'date' | 'text') => {
      for (const f of fs ?? []) for (const label of list(t.anchors[f])) {
        const v = after(full, label, type, f === 'event_start');
        if (v == null || (type === 'text' && (typeof v !== 'string' || (SHAPE[f] && !SHAPE[f]!.test(v))))) continue;
        (out as any)[f] = v; break;
      }
    };
    read(spec.money, 'money'); read(spec.num, 'num'); read(spec.dates, 'date'); read(spec.text, 'text');
    if (!spec.need.every(f => out[f] != null)) continue;
    out.currency = dominantCurrency(mail.text, mail.from);
    if (kind === 'card_statement') out.card_last4 = findLast4(mail.text);
    if (kind === 'event_ticket') out.event_kind = /cinema|movie|film|screen\s*\d/i.test(full) ? 'movie' : undefined;
    return out;
  }
  return undefined;
}

/** The bucket a domain's published knowledge is fetched in (256 buckets: many companies each). */
export async function bucketOf(domain: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(domain.toLowerCase())));
  return h[0].toString(16).padStart(2, '0');
}

/** An item as kept in Review, in the engine's terms, so your corrections can teach the format. */
export function fromEntity(type: string, d: Record<string, any>): EngineResult | undefined {
  switch (type) {
    case 'card': return { kind: 'card_statement', confidence: 1, company: d.institution, total_due: d.outstanding, minimum_due: d.minDue, due_date: d.dueDate, statement_date: d.statementDate, credit_limit: d.limit };
    case 'bill': return { kind: 'bill', confidence: 1, company: d.payee, amount: d.amount, due_date: d.dueDate, reference: d.reference };
    case 'subscription': return { kind: 'subscription', confidence: 1, company: d.merchant, amount: d.amount, valid_till: d.validTill ?? d.renewsOn, plan: d.plan };
    case 'ticket': return { kind: 'event_ticket', confidence: 1, company: d.provider, event_name: d.title, venue: d.venue, event_start: d.start, seats: d.seats, booking_ref: d.ref, amount: d.amount };
    default: return undefined;
  }
}
