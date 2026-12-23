// The storage guard keeps every month inside R2's free tier: counts operations, skips bookkeeping from
// 70%, refuses all but erasing from 90%, alerts the owner at 50 / 70 / 90 %.
import { describe, it, expect, beforeEach } from 'vitest';
import { guarded, QuotaError, FREE, resetOpsCache } from '../../relay/src/opsguard';

beforeEach(() => resetOpsCache());

function fakeBucket(start: { a: number; b: number; alerted?: number }) {
  const store = new Map<string, string>();
  store.set(`r2ops/${new Date().toISOString().slice(0, 7)}`, JSON.stringify(start));
  const b: any = {
    async get(k: string) { const v = store.get(k); return v == null ? null : { json: async () => JSON.parse(v), text: async () => v }; },
    async head(k: string) { return store.has(k) ? {} : null; },
    async put(k: string, v: string) { store.set(k, v); return {}; },
    async delete(k: string | string[]) { for (const x of [k].flat()) store.delete(x); },
    async list() { return { objects: [], truncated: false }; }
  };
  return { b, store };
}

describe('the free-tier guard', () => {
  it('under 70%: everything goes through and is counted', async () => {
    const { b } = fakeBucket({ a: 1000, b: 1000 });
    const g = guarded(b, 'optional');
    await g.put('diag/x', '1');
    expect(await g.get('diag/x')).not.toBeNull();
  });
  it('from 70%: diagnostics and bookkeeping are skipped, normal writes still go', async () => {
    const { b } = fakeBucket({ a: FREE.a * 0.75, b: 0 });
    await expect(guarded(b, 'optional').put('diag/x', '1')).rejects.toBeInstanceOf(QuotaError);
    await expect(guarded(b, 'normal').put('sync/x', '1')).resolves.toBeTruthy();
  });
  it('from 90%: all writes refused except erasing; reads that aren\'t needed return nothing', async () => {
    const { b } = fakeBucket({ a: FREE.a * 0.93, b: FREE.b * 0.95 });
    await expect(guarded(b, 'normal').put('sync/x', '1')).rejects.toBeInstanceOf(QuotaError);
    await expect(guarded(b, 'essential').put('erase/x', '1')).resolves.toBeTruthy();
    expect(await guarded(b, 'normal').get('anything')).toBeNull();
  });
  it('the owner is alerted once when a threshold is crossed', async () => {
    const { b } = fakeBucket({ a: FREE.a * 0.5 - 50, b: 0 });
    const alerts: number[] = [];
    const g = guarded(b, 'normal', async p => { alerts.push(p); });
    for (let i = 0; i < 120; i++) await g.put(`k${i}`, '1');
    expect(alerts).toEqual([50]);
  });
});
