// R2 is the one Cloudflare product Navras uses that bills past its free tier instead of stopping
// (free each month: 1,000,000 "Class A" operations — writes and listings — and 10,000,000 "Class B" —
// reads). This guard counts every operation the relay makes and keeps the month inside the free tier:
//   • from 70% of either allowance, writes that are only diagnostics or bookkeeping are skipped;
//   • from 90%, every write except erasing data is refused (the phone keeps its data and tries again
//     next month), and reads that aren't needed to deliver or erase are refused too;
//   • the owner is alerted at 50%, 70% and 90%.
// Counts are kept per Worker instance and added to a monthly total in R2 every 100 operations or
// 2 minutes (that bookkeeping write is counted too). The limits below leave a margin for counts lost
// when an instance stops before it flushes.

export const FREE = { a: 1_000_000, b: 10_000_000 } as const;
const LIMIT = { soft: 0.7, hard: 0.9 } as const;
const CLASS_A = new Set(['put', 'list', 'createMultipartUpload', 'resumeMultipartUpload']);   // delete is free
const CLASS_B = new Set(['get', 'head']);

const month = () => new Date().toISOString().slice(0, 7);
type Totals = { a: number; b: number; alerted?: number };
let pending = { a: 0, b: 0 };
let lastFlush = Date.now();
let cached: { m: string; t: Totals; at: number } | undefined;

export type Need = 'essential' | 'normal' | 'optional';

/** This month's operations so far (cached for a minute). */
export async function opsTotals(raw: R2Bucket): Promise<Totals> {
  const m = month();
  if (cached && cached.m === m && Date.now() - cached.at < 60e3) return { a: cached.t.a + pending.a, b: cached.t.b + pending.b, alerted: cached.t.alerted };
  const t = ((await (await raw.get(`r2ops/${m}`))?.json<Totals>().catch(() => undefined)) ?? { a: 0, b: 0 });
  cached = { m, t, at: Date.now() };
  return { a: t.a + pending.a, b: t.b + pending.b, alerted: t.alerted };
}

async function flush(raw: R2Bucket, onCross?: (pct: number, t: Totals) => Promise<void>) {
  if (!pending.a && !pending.b) return;
  const m = month(), key = `r2ops/${m}`;
  const cur = ((await (await raw.get(key))?.json<Totals>().catch(() => undefined)) ?? { a: 0, b: 0 });
  const next: Totals = { a: cur.a + pending.a + 1, b: cur.b + pending.b + 1, alerted: cur.alerted ?? 0 };
  pending = { a: 0, b: 0 };
  lastFlush = Date.now();
  const pct = Math.max(next.a / FREE.a, next.b / FREE.b) * 100;
  const crossed = [90, 70, 50].find(p => pct >= p && (next.alerted ?? 0) < p);
  if (crossed) next.alerted = crossed;
  await raw.put(key, JSON.stringify(next));
  cached = { m, t: next, at: Date.now() };
  if (crossed && onCross) await onCross(crossed, next).catch(() => {});
}

/** Is an operation of this class and need allowed right now? */
export async function allowed(raw: R2Bucket, cls: 'a' | 'b', need: Need): Promise<boolean> {
  if (need === 'essential') return true;
  const t = await opsTotals(raw);
  const used = cls === 'a' ? t.a / FREE.a : t.b / FREE.b;
  return used < (need === 'optional' ? LIMIT.soft : LIMIT.hard);
}

/** The bucket, counted. `need` says how much a write matters when the month runs short. */
export function guarded(raw: R2Bucket, need: Need, onCross?: (pct: number, t: Totals) => Promise<void>): R2Bucket {
  return new Proxy(raw, {
    get(target, prop: string) {
      const fn = (target as any)[prop];
      if (typeof fn !== 'function') return fn;
      return async (...args: any[]) => {
        const cls = CLASS_A.has(prop) ? 'a' : CLASS_B.has(prop) ? 'b' : undefined;
        if (cls) {
          if (!(await allowed(raw, cls, need))) {
            if (prop === 'get' || prop === 'head') return null;
            if (prop === 'list') return { objects: [], truncated: false, delimitedPrefixes: [] };
            throw new QuotaError();
          }
          pending[cls]++;
        }
        const out = await fn.apply(target, args);
        if (pending.a + pending.b >= 100 || Date.now() - lastFlush > 120e3) await flush(raw, onCross);
        return out;
      };
    }
  }) as R2Bucket;
}

/** A write refused to stay inside the free tier. */
export class QuotaError extends Error { constructor() { super('free_tier_limit'); } }
export const flushOps = (raw: R2Bucket) => flush(raw);

/** Tests: forget the cached month total and unflushed counts. */
export function resetOpsCache() { cached = undefined; pending = { a: 0, b: 0 }; lastFlush = Date.now(); }
