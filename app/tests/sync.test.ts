import { describe, it, expect } from 'vitest';
import { merge3 } from '../src/lib/sync';

const bill = (id: string, extra = {}) => ({ id, payee: id, amount: 1, ...extra });

describe('three-way merge', () => {
  const base = { bills: [bill('a'), bill('b')], notes: [], seenMessageIds: ['m1'], settings: { morningBriefTime: '07:30', theme: 'x' } };
  it('keeps additions from both devices', () => {
    const l = { ...base, bills: [...base.bills, bill('c')] };
    const r = { ...base, notes: [{ id: 'n1', title: 'iPad note' }], seenMessageIds: ['m1', 'm2'] };
    const m = merge3(base, l, r) as any;
    expect(m.bills.map((b: any) => b.id)).toEqual(['a', 'b', 'c']);
    expect(m.notes.map((n: any) => n.id)).toEqual(['n1']);
    expect(m.seenMessageIds).toEqual(['m1', 'm2']);
  });
  it('a delete on one device wins unless the other edited the item', () => {
    const l = { ...base, bills: [bill('b')] };                               // deleted a
    const r = { ...base, bills: [bill('a'), bill('b', { paid: true })] };     // edited b
    const m = merge3(base, l, r) as any;
    expect(m.bills).toEqual([bill('b', { paid: true })]);
    const r2 = { ...base, bills: [bill('a', { amount: 9 }), bill('b')] };     // edited a meanwhile
    expect((merge3(base, l, r2) as any).bills.map((b: any) => b.id)).toEqual(['b', 'a']);
  });
  it('different fields of the same item both survive', () => {
    const l = { ...base, settings: { ...base.settings, morningBriefTime: '08:00' } };
    const r = { ...base, settings: { ...base.settings, theme: 'y' } };
    expect((merge3(base, l, r) as any).settings).toEqual({ morningBriefTime: '08:00', theme: 'y' });
  });
  it('first link merges two separate vaults (no base)', () => {
    const m = merge3(undefined, { bills: [bill('a')] }, { bills: [bill('z')] }) as any;
    expect(m.bills.map((b: any) => b.id)).toEqual(['a', 'z']);
  });
});
