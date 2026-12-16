// Three-way merge of two edited copies against the copy both started from: item by item, so
// additions on both sides are kept; a deletion wins only if the other side didn't edit that item.
type Obj = Record<string, unknown>;
const J = (v: unknown) => JSON.stringify(v ?? null);
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const keyOf = (x: unknown): string => (isObj(x) ? (typeof x.id === 'string' ? `id:${x.id}` : typeof x.sender === 'string' ? `s:${x.sender}` : typeof x.date === 'string' && Object.keys(x).length <= 3 ? `d:${x.date}` : `j:${J(x)}`) : `v:${J(x)}`);

export function mergeArray(b: unknown[], l: unknown[], r: unknown[]): unknown[] {
  // Entries without an id that look alike (two purchases on the same date) are told apart by their
  // position among equals ("#2"), so a merge never folds two of them into one.
  const keyed = (a: unknown[]) => { const seen = new Map<string, number>(); return new Map(a.map(x => { const k = keyOf(x); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return [n > 1 ? `${k}#${n}` : k, x] as [string, unknown]; })); };
  const B = keyed(b), L = keyed(l), R = keyed(r);
  const order = [...L.keys(), ...[...R.keys()].filter(k => !L.has(k))];
  const out: unknown[] = [];
  for (const k of order) {
    const bv = B.get(k), lv = L.get(k), rv = R.get(k);
    if (lv === undefined) { if (bv !== undefined && J(rv) === J(bv)) continue; out.push(rv); continue; }   // deleted here (unless edited there)
    if (rv === undefined) { if (bv !== undefined && J(lv) === J(bv)) continue; out.push(lv); continue; }   // deleted there (unless edited here)
    out.push(merge3(bv, lv, rv));
  }
  return out;
}

export function merge3(b: unknown, l: unknown, r: unknown): unknown {
  const sl = J(l), sr = J(r);
  if (sl === sr) return l;
  const sb = J(b);
  if (sl === sb) return r;
  if (sr === sb) return l;
  if (Array.isArray(l) && Array.isArray(r)) return mergeArray(Array.isArray(b) ? b : [], l, r);
  if (isObj(l) && isObj(r)) {
    const bo = isObj(b) ? b : {};
    const out: Obj = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (!(k in l) && k in bo && J(r[k]) === J(bo[k])) continue;
      if (!(k in r) && k in bo && J(l[k]) === J(bo[k])) continue;
      const v = merge3(bo[k], l[k], r[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return l; // both changed the same value: this device wins
}

