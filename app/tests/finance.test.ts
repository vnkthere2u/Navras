import { describe, it, expect } from 'vitest';
import { emiOf, loanStatus, maturityOf, addMonths, upcomingEmis } from '../src/lib/finance';

describe('loans and deposits', () => {
  it('EMI and outstanding', () => {
    expect(Math.round(emiOf(5000000, 8.5, 240))).toBe(43391);          // ₹50 L, 8.5%, 20 years
    const s = loanStatus({ id: 'l', source: {} as any, createdAt: '', kind: 'home', lender: 'Bank', principal: 5000000, rate: 8.5, tenureMonths: 240, firstEmi: '2025-01-05' }, '2026-12-03');
    expect(s.paid).toBe(23);
    expect(s.nextDue).toBe('2026-12-05');
    expect(Math.round(s.outstanding / 1000)).toBe(4802);               // ≈ ₹48.0 L after 23 EMIs
  });
  it('FD maturity (quarterly compounding)', () => {
    expect(Math.round(maturityOf({ id: 'd', source: {} as any, createdAt: '', kind: 'fd', bank: 'SBI', principal: 100000, rate: 7, start: '2025-01-01', maturity: '2026-01-01' }))).toBe(107181);
  });
  it('month arithmetic keeps month ends sane', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('EMI on its due day', () => {
  const l = { id: 'l', source: {} as any, createdAt: '', kind: 'home' as const, lender: 'Bank', principal: 500000, rate: 9, tenureMonths: 24, firstEmi: '2026-12-05' };
  it('first EMI is still due on the day', () => {
    expect(upcomingEmis(l, 1, '2026-12-05')[0]).toBe('2026-12-05');
    expect(loanStatus(l, '2026-12-05').paid).toBe(0);
    expect(upcomingEmis(l, 1, '2026-12-06')[0]).toBe('2027-01-05');
  });
  it('a later EMI is due on its day, not skipped', () => {
    const m = { ...l, firstEmi: '2026-01-05' };
    expect(loanStatus(m, '2026-12-05').paid).toBe(11);
    expect(upcomingEmis(m, 1, '2026-12-05')[0]).toBe('2026-12-05');
    expect(upcomingEmis(m, 1, '2026-12-04')[0]).toBe('2026-12-05');
  });
});
