// Keeping fund and share holdings exact. Every transaction has a fingerprint (date, units, amount,
// type), so the same purchase arriving twice (a re-read email, the same mail forwarded from two
// accounts, a confirmation that a statement already covered) is counted once. A statement (CAS,
// holding statement) is the truth for its date: units and cost are set from it, and only
// transactions dated after it are added on top.
import type { Holding } from './types';

export type Txn = NonNullable<Holding['transactions']>[number];

const r3 = (n?: number) => (n == null ? '' : (Math.round(n * 1000) / 1000).toFixed(3));
const kindOf = (t: Txn) => {
  const k = (t.kind ?? '').toLowerCase();
  if (/redeem|redemption|sell|sale|switch.?out|withdraw/.test(k) || (t.units ?? 0) < 0) return 'out';
  if (/dividend|idcw|payout/.test(k)) return 'div';
  return 'in';
};
/** The fingerprint of a transaction within one holding: date, direction and units to 3 decimals
 *  (units are allotted to 3-4 decimals, so they identify a purchase; the rupee amount can differ by
 *  stamp duty between the confirmation and the statement). Amount only when there are no units. */
export const txnKey = (t: Txn) => `${t.date ?? ''}|${kindOf(t)}|${t.units ? 'u' + r3(Math.abs(t.units)) : 'a' + Math.round(Math.abs(t.amount ?? 0))}`;

/** Transactions with duplicates removed (first one kept). */
export function uniqueTxns(list: Txn[] = []): Txn[] {
  const seen = new Set<string>();
  return list.filter(t => { const k = txnKey(t); if (seen.has(k)) return false; seen.add(k); return true; });
}

const outflow = (t: Txn) => (kindOf(t) === 'in' ? Math.abs(t.amount ?? 0) : kindOf(t) === 'out' ? -Math.abs(t.amount ?? 0) : 0);

/** A confirmation email's transaction(s). Returns how many were new (0 = already counted). */
export function addTransactions(h: Holding, units: number, invested: number, txns: Txn[], price?: number, pricedAt?: string): number {
  const have = new Set((h.transactions ?? []).map(txnKey));
  // An email without a transaction date still gets a fingerprint (units, amount), so a re-read is caught.
  if (!txns.length) txns = [{ date: pricedAt ?? '', amount: -invested, units, kind: units < 0 ? 'Redemption' : 'Purchase' }];
  let added = 0;
  for (const t of txns) {
    if (have.has(txnKey(t))) continue;
    have.add(txnKey(t));
    h.transactions = [...(h.transactions ?? []), t];
    // A statement dated on/after this transaction already counts it in the units.
    if (h.asOf && t.date && t.date <= h.asOf) continue;
    h.units = +(h.units + (t.units || (txns.length === 1 ? units : 0))).toFixed(4);
    if (!h.costUnknown) h.invested += txns.length === 1 && invested ? invested : outflow(t);
    added++;
  }
  if (added && price) { h.price = price; h.pricedAt = pricedAt ?? h.pricedAt; }
  return added;
}

/** A statement for this holding: units (and cost, when given) as of its date, plus anything dated after.
 *  Returns the units before, so a correction can be shown. */
export function applyStatement(h: Holding, s: Partial<Holding>): { before: number; after: number } {
  const before = h.units;
  const asOf = s.asOf;
  const stmtTx = uniqueTxns(s.transactions ?? []);
  const inStmt = new Set(stmtTx.map(txnKey));
  // Transactions after the statement date (from confirmation emails) stay on top of its figures.
  const later = (h.transactions ?? []).filter(t => asOf && t.date && t.date > asOf && !inStmt.has(txnKey(t)));
  const earlier = (h.transactions ?? []).filter(t => !(asOf && t.date && t.date > asOf));
  for (const [k, v] of Object.entries(s)) if (v != null && k !== 'transactions' && k !== 'units' && k !== 'invested' && !(k === 'costUnknown' && v === true && !h.costUnknown)) (h as any)[k] = v;
  h.units = +((s.units ?? before) + later.reduce((n, t) => n + (t.units ?? 0), 0)).toFixed(4);
  if (s.invested != null && !s.costUnknown) { h.invested = s.invested + later.reduce((n, t) => n + outflow(t), 0); h.costUnknown = false; }
  h.transactions = uniqueTxns([...earlier.filter(t => !inStmt.has(txnKey(t))), ...stmtTx, ...later]).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  h.asOf = asOf ?? h.asOf;
  return { before, after: h.units };
}

/** One-time repair: transactions counted twice by older versions are removed, and their units and
 *  cost taken back out (only those after the last statement, which set the units itself). */
export function repairDuplicates(h: Holding): number {
  const seen = new Set<string>();
  let removed = 0;
  const keep: Txn[] = [];
  for (const t of h.transactions ?? []) {
    const k = txnKey(t);
    if (!seen.has(k)) { seen.add(k); keep.push(t); continue; }
    removed++;
    if (h.asOf && t.date && t.date <= h.asOf) continue;
    h.units = +(h.units - (t.units ?? 0)).toFixed(4);
    if (!h.costUnknown) h.invested -= outflow(t);
  }
  if (removed) h.transactions = keep;
  return removed;
}
