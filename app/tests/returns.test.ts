import { describe, it, expect } from 'vitest';
import { portfolioReturns, marketDay, revalue, revalueEquity, parseEquityCsv, isoDay } from '../src/lib/market';
import type { Holding } from '../src/lib/types';

const H = (o: Partial<Holding>): Holding => ({ id: Math.random().toString(36), source: {} as any, createdAt: '', assetClass: 'mutual_fund', name: 'F', units: 100, invested: 10000, ...o } as Holding);

describe('portfolio returns', () => {
  it('day change uses previous close; overall return excludes unknown cost', () => {
    const r = portfolioReturns([
      H({ price: 120, prevPrice: 118, pricedAt: '2026-12-01' }),
      H({ assetClass: 'equity', units: 10, invested: 0, costUnknown: true, price: 500, prevPrice: 510, pricedAt: '2026-12-01' })
    ], '2026-12-02');
    expect(r.value).toBe(12000 + 5000);
    expect(r.day!.change).toBe(200 - 100);
    expect(r.day!.pct).toBeCloseTo(100 / (11800 + 5100), 6);
    expect(r.gain).toBe(2000);
    expect(r.gainPct).toBeCloseTo(0.2);
  });

  it('no annualised figure under a year; XIRR once past a year', () => {
    const young = portfolioReturns([H({ price: 150, transactions: [{ date: '2026-06-01', amount: -10000 }] })], '2026-12-02');
    expect(young.annualised).toBeUndefined();
    expect(young.annualisedNote).toMatch(/Under a year/);
    const old = portfolioReturns([H({ price: 121, transactions: [{ date: '2024-12-02', amount: -10000 }] })], '2026-12-02');
    expect(old.annualised).toBeCloseTo(0.1, 2);           // 10,000 → 12,100 in 2 years = 10% p.a.
    expect(old.since).toBe('2024-12-02');
  });

  it('holdings without purchase history are not annualised (the old XIRR blew up here)', () => {
    const r = portfolioReturns([H({ price: 150 }), H({ price: 200, transactions: [{ date: '2026-11-01', amount: -500 }] })], '2026-12-02');
    expect(r.annualised).toBeUndefined();
    expect(r.annualisedNote).toMatch(/purchase history/);
  });
});

describe('daily price refresh', () => {
  it('market day rolls over at 8:30 pm IST and skips weekends', () => {
    expect(marketDay(new Date('2026-12-02T14:00:00Z'))).toBe('2026-12-01'); // Wed 7:30 pm IST → Tue's close
    expect(marketDay(new Date('2026-12-02T15:30:00Z'))).toBe('2026-12-02'); // Wed 9 pm IST → Wed's close
    expect(marketDay(new Date('2026-12-06T06:00:00Z'))).toBe('2026-12-04'); // Sunday → Friday
  });
  it('keeps the previous NAV as the previous close when the date moves on', () => {
    const navs = new Map([['INF1', { schemeCode: '1', isins: ['INF1'], name: 'F', nav: 101, date: '02-Dec-2026' }]]);
    const [h] = revalue([H({ isin: 'INF1', price: 100, pricedAt: '2026-12-01', priceSrc: 'market' })], navs).holdings;
    expect(h).toMatchObject({ price: 101, pricedAt: '2026-12-02', prevPrice: 100, prevPricedAt: '2026-12-01' });
    const [same] = revalue([h], navs).holdings;
    expect(same.prevPrice).toBe(100);
  });
  it('uses the exchange previous close for stocks', () => {
    const px = parseEquityCsv('ISIN,SYMBOL,CLOSE,DATE,PREV\nINE1,ABC,250.5,2026-12-02,245');
    const [h] = revalueEquity([H({ assetClass: 'equity', isin: 'INE1', price: 240, pricedAt: '2026-11-30' })], px).holdings;
    expect(h).toMatchObject({ price: 250.5, prevPrice: 245, pricedAt: '2026-12-02' });
    expect(isoDay('20261202')).toBe('2026-12-02');
  });
});
