import { describe, it, expect } from 'vitest';
import { emiOf, loanStatus, maturityOf, addMonths } from '../src/lib/finance';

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
