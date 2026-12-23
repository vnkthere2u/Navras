// Navras Knowledge (relay side): company email formats learned on phones (labels only, never values;
// see app/src/lib/knowledge.ts). A phone only shares a format that re-read its mail to exactly what the
// engine found, so formats are published at once: a format the engine read once is never sent to the
// engine again, on any phone. Alternatives are ranked by how many phones confirmed them. Published
// knowledge is served in 256 buckets of many companies each, so a request reveals no company.
import { sha256Hex } from './crypto';

export const KNOW_V = 2;
const KINDS = new Set(['doc_policy', 'doc_iddoc', 'doc_ticket', 'doc_trip', 'doc_bill', 'doc_subscription', 'doc_card', 'doc_order', 'card_statement', 'bill', 'subscription', 'payment_receipt', 'order', 'event_ticket', 'travel', 'investment', 'insurance', 'loan', 'bank_statement', 'promotion', 'newsletter', 'security_alert']);
// Document formats (learned from a review of a shared document) use the item's own field names.
const FIELDS = new Set(['policyNo', 'insured', 'sumInsured', 'premium', 'start', 'renewal', 'nominee', 'number', 'name', 'validFrom', 'validTo', 'type', 'title', 'venue', 'seats', 'ref', 'pnr', 'bookingNo', 'end', 'payee', 'dueDate', 'merchant', 'validTill', 'institution', 'outstanding', 'minDue', 'statementDate', 'orderId', 'items', 'total_due', 'minimum_due', 'credit_limit', 'available_limit', 'due_date', 'statement_date', 'amount', 'valid_till', 'reference', 'plan', 'event_name', 'venue', 'event_start', 'seats', 'booking_ref', 'fund_scheme', 'folio', 'units', 'nav', 'txn_date']);
const PERSONAL = /(^|\.)(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|zoho|gmx|mail|yandex|rediffmail|qq|163)\.[a-z.]+$/;
const MIN_PEOPLE = 1;               // every shared format already passed the phone's cross-check
const PER_FIELD = 3;
const MAX_IDS = 12;

interface Rec {   // what contributed, by (salted, shortened) contributor id; n = mails seen
  senders: Record<string, Record<string, { n: number; ids: string[] }>>;
  tpl: Record<string, { company: Record<string, string[]>; anchors: Record<string, Record<string, string[]>> }>;
}
export interface Published { senders?: Record<string, Record<string, number>>; tpl?: Record<string, { company?: string; anchors: Record<string, string[]> }> }

const add = (list: string[] | undefined, id: string) => { const l = list ?? []; if (!l.includes(id)) l.push(id); return l.slice(-MAX_IDS); };
const clean = (s: unknown, re: RegExp, max: number) => (typeof s === 'string' && s.length <= max && re.test(s) ? s : undefined);

/** One learned format, checked: only label words, known kinds/fields, company domains. */
function valid(x: any) {
  const domain = clean(x?.domain, /^[a-z0-9.-]+\.[a-z]{2,}$/, 100);
  const sender = clean(x?.sender, /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/, 120);
  if (!domain || !sender || PERSONAL.test(domain) || sender.split('@')[1] !== domain || !KINDS.has(x?.kind)) return undefined;
  const anchors: Record<string, string> = {};
  for (const [f, a] of Object.entries(x?.anchors ?? {})) { const ok = clean(a, /^[a-z][a-z -]{1,59}$/, 60); if (FIELDS.has(f) && ok) anchors[f] = ok; }
  const company = clean(x?.company, /^[^\d<>{}]{2,60}$/, 60);
  return { domain, sender, kind: x.kind as string, company, anchors };
}

export function publish(r: Rec): Published {
  const out: Published = {};
  for (const [addr, kinds] of Object.entries(r.senders)) for (const [k, c] of Object.entries(kinds)) if (c.ids.length >= MIN_PEOPLE) ((out.senders ??= {})[addr] ??= {})[k] = c.n;
  for (const [k, t] of Object.entries(r.tpl)) {
    const anchors: Record<string, string[]> = {};
    for (const [f, opts] of Object.entries(t.anchors)) {
      const best = Object.entries(opts).filter(([, ids]) => ids.length >= MIN_PEOPLE).sort((a, b) => b[1].length - a[1].length).slice(0, PER_FIELD).map(([a]) => a);
      if (best.length) anchors[f] = best;
    }
    if (!Object.keys(anchors).length) continue;
    const company = Object.entries(t.company).filter(([, ids]) => ids.length >= MIN_PEOPLE).sort((a, b) => b[1].length - a[1].length)[0]?.[0];
    (out.tpl ??= {})[k] = { company, anchors };
  }
  return out;
}

const bucketOf = async (domain: string) => (await sha256Hex(domain.toLowerCase())).slice(0, 2);

/** POST /v1/knowledge/share/:alias {items} — formats a phone learned (authorised by its address token). */
export async function share(env: { BLOBS: R2Bucket }, alias: string, body: any): Promise<number> {
  const who = (await sha256Hex(`navras-know|${alias}`)).slice(0, 10);
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 50).map(valid).filter(Boolean) as NonNullable<ReturnType<typeof valid>>[];
  const byDomain = new Map<string, typeof items>();
  for (const i of items) byDomain.set(i.domain, [...(byDomain.get(i.domain) ?? []), i]);
  let n = 0;
  for (const [domain, list] of [...byDomain].slice(0, 10)) {           // ≤ 4 storage calls per domain
    const o = await env.BLOBS.get(`know/d/${domain}.json`);
    const r: Rec = o ? await o.json<Rec>() : { senders: {}, tpl: {} };
    const before = JSON.stringify(publish(r));
    for (const i of list) {
      const s = (r.senders[i.sender] ??= {}); const c = (s[i.kind] = Array.isArray(s[i.kind]) ? { n: (s[i.kind] as any).length, ids: s[i.kind] as any } : (s[i.kind] ?? { n: 0, ids: [] })); c.n++; c.ids = add(c.ids, who);
      if (Object.keys(i.anchors).length) {
        const t = (r.tpl[i.kind] ??= { company: {}, anchors: {} });
        if (i.company) t.company[i.company] = add(t.company[i.company], who);
        for (const [f, a] of Object.entries(i.anchors)) { const opts = (t.anchors[f] ??= {}); opts[a] = add(opts[a], who); }
      }
      n++;
    }
    await env.BLOBS.put(`know/d/${domain}.json`, JSON.stringify(r));
    const now = publish(r);
    if (JSON.stringify(now) !== before) {
      const key = `know/b/${await bucketOf(domain)}.json`;
      const bo = await env.BLOBS.get(key);
      const b = bo ? await bo.json<{ v: number; domains: Record<string, Published> }>() : { v: KNOW_V, domains: {} };
      b.domains[domain] = now;
      await env.BLOBS.put(key, JSON.stringify({ v: KNOW_V, domains: b.domains }));
    }
  }
  return n;
}

/** One company's published formats, asked for by the SHA-256 of its domain (the phone that asks must
 *  already know the company: a mail from it is in front of it). Nothing is ever listed in bulk, so the
 *  learned formats can't be copied wholesale. */
export async function lookup(env: { BLOBS: R2Bucket }, domainHash: string): Promise<{ v: number; domain?: string; knowledge?: unknown }> {
  if (!/^[0-9a-f]{64}$/.test(domainHash)) return { v: KNOW_V };
  const o = await env.BLOBS.get(`know/b/${domainHash.slice(0, 2)}.json`);
  const b = o ? await o.json<{ domains?: Record<string, unknown> }>().catch(() => ({ domains: {} })) : { domains: {} };
  for (const [d, k] of Object.entries(b.domains ?? {})) {
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(d.toLowerCase())))].map(x => x.toString(16).padStart(2, '0')).join('');
    if (h === domainHash) return { v: KNOW_V, domain: d, knowledge: k };
  }
  return { v: KNOW_V };
}
