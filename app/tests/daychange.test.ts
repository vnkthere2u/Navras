// Day's change: one trading day, per part (stocks / funds) with dates; previous NAV from the relay.
import { describe, it, expect } from 'vitest';
import { portfolioReturns, revalue, parseAmfi, parsePrevNavs, dayMove } from '../src/lib/market';
import { rollPrev } from '../../relay/src/amfi';
import type { Holding } from '../src/lib/types';

const H = (o: Partial<Holding>): Holding => ({ id: Math.random().toString(36), name: 'X', assetClass: 'equity', units: 10, invested: 1000, source: { channel: 'manual' }, createdAt: '', ...o } as Holding);
const amfi = (date: string, nav: number) => `Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date\n119551;INF209KA12Z1;-;Fund A Growth;${nav};${date}\n120001;INF000000002;-;Fund B Growth;50;${date}\n`;

describe("day's change", () => {
  it('stocks and funds on different days are reported separately with their dates', () => {
    const r = portfolioReturns([
      H({ assetClass: 'equity', isin: 'INE1', price: 110, prevPrice: 100, pricedAt: '2026-12-09', prevPricedAt: '2026-12-08' }),
      H({ assetClass: 'mutual_fund', units: 100, price: 21, prevPrice: 20, pricedAt: '2026-12-08', prevPricedAt: '2026-12-05' })
    ]);
    expect(r.day!.parts).toEqual([
      { kind: 'stocks', on: '2026-12-09', from: '2026-12-08', change: 100, pct: 0.1, count: 1, skipped: 0 },
      { kind: 'funds', on: '2026-12-08', from: '2026-12-05', change: 100, pct: 0.05, count: 1, skipped: 0 }
    ]);
    expect(r.day!.change).toBe(200);
    expect(r.day!.pct).toBeCloseTo(200 / 3000);
  });
  it('a move over several days (app not opened) is not called a day’s change', () => {
    const r = portfolioReturns([H({ assetClass: 'mutual_fund', price: 25, prevPrice: 20, pricedAt: '2026-12-09', prevPricedAt: '2026-12-01' })]);
    expect(r.day).toBeUndefined();
  });
  it('a holding still on an older price is left out and counted as skipped', () => {
    const r = portfolioReturns([
      H({ isin: 'A', price: 110, prevPrice: 100, pricedAt: '2026-12-09', prevPricedAt: '2026-12-08' }),
      H({ isin: 'B', price: 50, prevPrice: 40, pricedAt: '2026-12-08', prevPricedAt: '2026-12-05' })
    ]);
    expect(r.day!.parts[0]).toMatchObject({ change: 100, count: 1, skipped: 1 });
  });
  it('per-holding move carries its dates (stock previous close defaults to the previous weekday)', () => {
    expect(dayMove(H({ price: 105, prevPrice: 100, pricedAt: '2026-12-07' }))).toMatchObject({ change: 50, on: '2026-12-07', from: '2026-12-04' });
  });
  it('fund NAV uses the relay’s previous NAV, even when the phone missed days', () => {
    const navs = parseAmfi(amfi('09-Dec-2026', 21));
    const prev = parsePrevNavs('119551;20;08-Dec-2026\n');
    const [h] = revalue([H({ assetClass: 'mutual_fund', isin: 'INF209KA12Z1', price: 15, pricedAt: '2026-11-20' })], navs, prev).holdings;
    expect(h).toMatchObject({ price: 21, pricedAt: '2026-12-09', prevPrice: 20, prevPricedAt: '2026-12-08' });
    expect(portfolioReturns([h]).day!.change).toBe(10);
  });
});

describe('relay previous-NAV roll', () => {
  it('keeps the NAV before each scheme’s latest one', () => {
    const p1 = rollPrev(amfi('05-Dec-2026', 19), amfi('08-Dec-2026', 20), '');
    expect(p1).toBe('119551;19;05-Dec-2026\n120001;50;05-Dec-2026');
    // Same date fetched again (AMFI not updated yet): the earlier previous NAV is kept.
    expect(rollPrev(amfi('08-Dec-2026', 20), amfi('08-Dec-2026', 20), p1)).toBe(p1);
    expect(rollPrev(amfi('08-Dec-2026', 20), amfi('09-Dec-2026', 21), p1).split('\n')[0]).toBe('119551;20;08-Dec-2026');
  });
});

describe('previous price must be a real close', () => {
  it('a statement/sample price is not used as yesterday’s NAV', () => {
    const navs = parseAmfi(amfi('08-Dec-2026', 21));
    const [h] = revalue([H({ assetClass: 'mutual_fund', isin: 'INF209KA12Z1', price: 17, pricedAt: '2026-12-07' })], navs).holdings;
    expect(h.prevPrice).toBeUndefined();
    expect(portfolioReturns([h]).day).toBeUndefined();
    // Next day, the stored price came from the market file, so it is a valid previous NAV.
    const [h2] = revalue([h], parseAmfi(amfi('09-Dec-2026', 22))).holdings;
    expect(h2).toMatchObject({ prevPrice: 21, prevPricedAt: '2026-12-08' });
  });
});
describe('sample/statement previous prices', () => {
  it('are dropped when the real price for the same day arrives', () => {
    const navs = parseAmfi(amfi('08-Dec-2026', 21));
    const [h] = revalue([H({ assetClass: 'mutual_fund', isin: 'INF209KA12Z1', price: 17, prevPrice: 16.9, pricedAt: '2026-12-08', prevPricedAt: '2026-12-07' })], navs).holdings;
    expect(h.prevPrice).toBeUndefined();
  });
});
