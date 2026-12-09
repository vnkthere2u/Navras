// Display currency: equivalents and totals in the currency chosen in Settings.
import { describe, it, expect } from 'vitest';
import { toBase, fromINR, totalsIn, type FxTable } from '../src/lib/money';
import { parseQuick } from '../src/lib/ingest/quick';

const fx: FxTable = { inrPer: { INR: 1, USD: 90, AED: 24.5 }, at: '2026-12-09', source: 'live' };

describe('display currency', () => {
  it('converts any currency into the chosen one', () => {
    expect(toBase(900, 'INR', fx, 'USD')).toBeCloseTo(10);
    expect(toBase(100, 'AED', fx, 'USD')).toBeCloseTo(2450 / 90);
    expect(toBase(10, 'USD', fx, 'USD')).toBe(10);
    expect(toBase(10, 'USD', fx)).toBe(900);        // INR stays the default
    expect(fromINR(1800, fx, 'USD')).toBeCloseTo(20);
  });
  it('mixed-currency totals add up in the chosen currency', () => {
    expect(totalsIn({ INR: 9000, USD: 5 }, fx, 'USD')).toBeCloseTo(105);
    expect(totalsIn({ INR: 9000, USD: 5 }, fx)).toBeCloseTo(9450);
  });
  it('amounts typed without a currency are in the chosen currency', () => {
    expect(parseQuick('Pay rent 2000 on 5th', new Date(2026, 11, 9), 'USD')[0].data).toMatchObject({ amount: 2000, currency: 'USD' });
    expect(parseQuick('Pay rent ₹2000 on 5th', new Date(2026, 11, 9), 'USD')[0].data).toMatchObject({ amount: 2000, currency: 'INR' });
    expect(parseQuick('Pay rent 2000 on 5th', new Date(2026, 11, 9))[0].data.currency).toBe('INR');
  });
});

describe('amounts that look like years', () => {
  it('"rent 2000" is ₹2000, "15 March 2027" is a date', () => {
    const now = new Date(2026, 11, 9);
    expect(parseQuick('Pay rent 2000 on 5th', now)[0].data).toMatchObject({ amount: 2000 });
    expect(parseQuick('Pay electricity bill 1999 by 15th', now)[0].data).toMatchObject({ amount: 1999 });
    expect(parseQuick('Pay school fees 45000 by 15 March 2027', now)[0].data).toMatchObject({ amount: 45000, dueDate: '2027-03-15' });
  });
});
