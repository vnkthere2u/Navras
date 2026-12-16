// Navras Knowledge: what Navras has learned about how companies write their emails, so a mail from a
// known company is read on the phone with no AI at all.
//
// • After the engine reads a company's mail, the phone keeps its *format*: where the amount and the
//   due date are written ("after 'Total Amount Due'"), which company it is, and what kind of mail
//   that sender sends. Never a value: no amounts, dates, names or numbers. Personal senders
//   (gmail.com and the like) are never learned.
// • Your own phone uses what it learned straight away (kept in your locked data). The format alone is
//   also shared, anonymously; the relay publishes a format once two or more people's phones have
//   learned the same one, and every phone fetches published formats in buckets of many companies
//   (so nobody can tell which companies you deal with).
// • A value read with a learned format is taken from the mail's own text next to its label, so it
//   needs no further proof. Anything incomplete goes to the engine as before.
import type { EngineResult, EngineKind } from './engine';
import { allDates, parseAmount, isPersonalMailDomain, findLast4 } from './ingest/extract';
import { dominantCurrency } from './money';

export const KNOW_V = 1;

/** The fields a format can carry, per kind of mail, and those that must be found to skip the engine. */
export const FIELDS: Partial<Record<EngineKind, { money: (keyof EngineResult)[]; dates: (keyof EngineResult)[]; need: (keyof EngineResult)[] }>> = {
  card_statement: { money: ['total_due', 'minimum_due', 'credit_limit', 'available_limit'], dates: ['due_date', 'statement_date'], need: ['total_due', 'due_date'] },
  bill: { money: ['amount'], dates: ['due_date'], need: ['amount', 'due_date'] },
  subscription: { money: ['amount'], dates: ['valid_till'], need: ['amount', 'valid_till'] },
  payment_receipt: { money: ['amount'], dates: [], need: ['amount'] }
};
/** Kinds whose sender pattern is shared (business mail only: never personal or unknown mail). */
const SHARED_KINDS: EngineKind[] = ['card_statement', 'bill', 'subscription', 'payment_receipt', 'order', 'event_ticket', 'travel', 'investment', 'insurance', 'loan', 'bank_statement', 'promotion', 'newsletter', 'security_alert'];
const NOISE_KINDS: EngineKind[] = ['promotion', 'newsletter', 'security_alert'];
/** Subjects that are never filed away on a sender's history alone. */
const TRANSACTIONAL = /\b(bill|statement|invoice|receipt|payment|paid|due|order|shipped|deliver|booking|ticket|itinerary|e-?ticket|renew|subscription|policy|premium|emi|folio|nav|refund|debited|credited)\b/i;

// Words a label may be made of. Anything else (a name, a number) ends the label, so a learned label
// can never carry personal details.
const LABEL = new Set(('total amount due payment date minimum min statement balance outstanding bill billing invoice net payable pay by before on of the your this current previous new charges charge credit limit available card account period from to till until valid validity expiry expires renewal renews next plan subscription premium instalment installment emi order value grand subtotal sub tax vat gst paid received receipt transaction booking reference last final closing opening monthly annual price fee fees cost due-date total-due rent service usage amt dt cash purchase').split(' '));
const STRONG = /\b(total|amount|due|balance|outstanding|payable|minimum|min|limit|available|premium|price|value|fee|charges|date|renewal|renews|expiry|valid|validity|until|till|next|amt|dt)\b/;

/** The label just before position `at`: on the same line, or alone on the line above. */
function labelBefore(text: string, at: number): string | undefined {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const words = (s: string) => s.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const trailing = (ws: string[]) => { const out: string[] = []; for (let i = ws.length - 1; i >= 0 && out.length < 5; i--) { if (!LABEL.has(ws[i])) break; out.unshift(ws[i]); } return out; };
  // Same line: only this table cell (PDF columns are 3+ spaces apart), after any earlier figure, and
  // without the currency right before the value ("Total Amount Due AED 6,787.60").
  const cell = (text.slice(Math.max(start, at - 80), at).split(/\s{3,}|\t/).pop() ?? '').replace(/^.*\d/, '').replace(/(?:\b[A-Z]{3}\b|[₹$€£])\s*$/, '');
  let ws = trailing(words(cell));
  if (!ws.length && cell.trim() === '') {
    const prevEnd = start - 1, prevStart = text.lastIndexOf('\n', prevEnd - 1) + 1;
    ws = trailing(words(text.slice(prevStart, prevEnd)));
  }
  const label = ws.join(' ');
  return label && STRONG.test(label) ? label : undefined;
}

const MONEY_RE = /\d[\d,]*(?:\.\d{1,2})?/g;
const cents = (n: number) => Math.round(n * 100);

/** One email's format, from what the engine read in it (values are located, then only their labels kept). */
export interface Learned { v: 1; domain: string; sender: string; kind: EngineKind; company?: string; anchors?: Record<string, string> }

export function learnFrom(r: EngineResult, text: string, from: string | undefined): Learned | undefined {
  const addr = (from?.match(/<([^>]+)>/)?.[1] ?? from ?? '').trim().toLowerCase();
  const domain = addr.split('@')[1];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || isPersonalMailDomain(domain) || !SHARED_KINDS.includes(r.kind)) return undefined;
  const out: Learned = { v: 1, domain, sender: addr, kind: r.kind };
  if (r.company && r.company.length <= 60 && !/\d/.test(r.company)) out.company = r.company;
  const spec = FIELDS[r.kind];
  if (spec) {
    const anchors: Record<string, string> = {};
    for (const f of spec.money) {
      const v = r[f] as number | undefined;
      if (typeof v !== 'number') continue;
      for (const m of text.matchAll(MONEY_RE)) {
        const n = parseAmount(m[0]);
        if (n == null || cents(n) !== cents(v)) continue;
        const l = labelBefore(text, m.index!);
        if (l) { anchors[f] = l; break; }
      }
    }
    if (spec.dates.length) {
      const dates = allDates(text);
      for (const f of spec.dates) {
        const v = (r[f] as string | undefined)?.slice(0, 10);
        if (!v) continue;
        const hit = dates.find(d => d.date === v && labelBefore(text, d.index));
        if (hit) anchors[f] = labelBefore(text, hit.index)!;
      }
    }
    if (Object.keys(anchors).length) out.anchors = anchors;
  }
  return out;
}

/** What is known about one company domain: its senders' kinds of mail, and its formats per kind. */
export interface DomainKnowledge { senders?: Record<string, Record<string, number>>; tpl?: Record<string, { company?: string; anchors: Record<string, string> }> }

/** Adds one learned format to (private) knowledge. */
export function absorb(k: Record<string, DomainKnowledge>, l: Learned) {
  const d = (k[l.domain] ??= {});
  const s = ((d.senders ??= {})[l.sender] ??= {});
  s[l.kind] = (s[l.kind] ?? 0) + 1;
  if (l.anchors && Object.keys(l.anchors).length) {
    const t = ((d.tpl ??= {})[l.kind] ??= { anchors: {} });
    Object.assign(t.anchors, l.anchors);
    if (l.company) t.company = l.company;
  }
}

/** Merges published (shared) and own knowledge for a domain; own learning wins where both exist. */
export function merged(shared?: DomainKnowledge, own?: DomainKnowledge): DomainKnowledge | undefined {
  if (!shared && !own) return undefined;
  const senders: Record<string, Record<string, number>> = {};
  for (const src of [shared?.senders, own?.senders]) for (const [a, ks] of Object.entries(src ?? {})) { const t = (senders[a] ??= {}); for (const [kk, n] of Object.entries(ks)) t[kk] = (t[kk] ?? 0) + n; }
  const tpl: DomainKnowledge['tpl'] = {};
  for (const src of [shared?.tpl, own?.tpl]) for (const [kk, t] of Object.entries(src ?? {})) tpl[kk] = { company: t.company ?? tpl[kk]?.company, anchors: { ...(tpl[kk]?.anchors ?? {}), ...t.anchors } };
  return { senders, tpl };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The value written right after a label (same line, or the start of the next line). */
function after(text: string, label: string, kind: 'money' | 'date'): number | string | undefined {
  const re = new RegExp(`${label.split(' ').map(esc).join('[\\s:-]+')}\\b[^\\n\\d]{0,24}(?:\\n\\s*)?`, 'gi');
  for (const m of text.matchAll(re)) {
    const rest = text.slice(m.index! + m[0].length, m.index! + m[0].length + 40);
    if (kind === 'money') { const n = rest.match(/^(?:[A-Z]{3}\s*|[₹$€£]\s*)?(\d[\d,]*(?:\.\d{1,2})?)/); const v = n ? parseAmount(n[1]) : undefined; if (v != null) return v; }
    else { const d = allDates(rest).find(x => x.index < 4); if (d) return d.date; }
  }
  return undefined;
}

/** Reads a mail with what is known about its sender. Returns an engine-shaped answer when Navras is
 *  sure (a known noise sender, or a known format with every needed value found), else undefined. */
export function readWithKnowledge(k: DomainKnowledge | undefined, mail: { from?: string; subject?: string; text: string }): EngineResult | undefined {
  if (!k) return undefined;
  const addr = (mail.from?.match(/<([^>]+)>/)?.[1] ?? mail.from ?? '').trim().toLowerCase();
  const seen = k.senders?.[addr] ?? {};
  const total = Object.values(seen).reduce((a, b) => a + b, 0);
  const subject = mail.subject ?? '';
  // A sender that only ever sends promotions / newsletters / security notices (3+ seen).
  const noise = NOISE_KINDS.reduce((a, kk) => a + (seen[kk] ?? 0), 0);
  if (total >= 3 && noise / total >= 0.9 && !TRANSACTIONAL.test(subject)) {
    const top = NOISE_KINDS.slice().sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0))[0];
    return { kind: top, confidence: 0.9 };
  }
  // A known format: the kinds this sender sends most come first.
  const kinds = Object.keys(k.tpl ?? {}).sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0)) as EngineKind[];
  for (const kind of kinds) {
    const spec = FIELDS[kind], t = k.tpl![kind];
    if (!spec || !t) continue;
    const out: EngineResult = { kind, confidence: 0.9, company: t.company };
    for (const f of spec.money) if (t.anchors[f]) { const v = after(mail.text, t.anchors[f], 'money'); if (typeof v === 'number') (out as any)[f] = v; }
    for (const f of spec.dates) if (t.anchors[f]) { const v = after(mail.text, t.anchors[f], 'date'); if (typeof v === 'string') (out as any)[f] = v; }
    if (!spec.need.every(f => out[f] != null)) continue;
    out.currency = dominantCurrency(mail.text, mail.from);
    if (kind === 'card_statement') out.card_last4 = findLast4(mail.text);
    return out;
  }
  return undefined;
}

/** The bucket a domain's published knowledge is fetched in (256 buckets: many companies each). */
export async function bucketOf(domain: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(domain.toLowerCase())));
  return h[0].toString(16).padStart(2, '0');
}
