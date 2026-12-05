// Deposit and loan arithmetic (Indian bank conventions: FDs compound quarterly; EMIs are
// reducing-balance, monthly).

import type { Deposit, Loan } from './types';

const DAY = 864e5;
const yearsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / (365.25 * DAY);
export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(y, m - 1 + n, Math.min(d, last)));
  return t.toISOString().slice(0, 10);
};
const monthsBetween = (a: string, b: string) => {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
};

export function emiOf(principal: number, ratePct: number, months: number): number {
  const i = ratePct / 1200;
  if (!i) return principal / months;
  const f = Math.pow(1 + i, months);
  return (principal * i * f) / (f - 1);
}

export interface LoanStatus { emi: number; paid: number; left: number; outstanding: number; nextDue?: string; lastEmi: string; interestLeft: number }
export function loanStatus(l: Loan, today = new Date().toISOString().slice(0, 10)): LoanStatus {
  const emi = l.emi ?? emiOf(l.principal, l.rate, l.tenureMonths);
  const i = l.rate / 1200;
  // EMIs whose date is before today count as paid; today's EMI is still due (so it shows and alerts today).
  const yesterday = new Date(Date.parse(today.slice(0, 10) + 'T00:00:00Z') - DAY).toISOString().slice(0, 10);
  const paid = today.slice(0, 10) <= l.firstEmi ? 0 : Math.min(l.tenureMonths, monthsBetween(l.firstEmi, yesterday) + 1);
  const growth = Math.pow(1 + i, paid);
  const outstanding = Math.max(0, i ? l.principal * growth - emi * (growth - 1) / i : l.principal - emi * paid);
  const left = l.tenureMonths - paid;
  return { emi, paid, left, outstanding, nextDue: left > 0 ? addMonths(l.firstEmi, paid) : undefined, lastEmi: addMonths(l.firstEmi, l.tenureMonths - 1), interestLeft: Math.max(0, emi * left - outstanding) };
}

/** Next EMI dates from today (for reminders). */
export function upcomingEmis(l: Loan, count: number, today = new Date().toISOString().slice(0, 10)): string[] {
  const s = loanStatus(l, today);
  return Array.from({ length: Math.min(count, s.left) }, (_, k) => addMonths(l.firstEmi, s.paid + k));
}

/** Maturity value: the printed one, else quarterly compounding (FD) or RD formula. */
export function maturityOf(d: Deposit): number {
  if (d.maturityAmount) return d.maturityAmount;
  const r = (d.rate ?? 0) / 400;
  if (d.kind === 'rd') {
    const n = Math.max(1, monthsBetween(d.start, d.maturity));
    let sum = 0;
    for (let k = n; k >= 1; k--) sum += d.principal * Math.pow(1 + r, (4 * k) / 12);
    return sum;
  }
  if (d.payout && d.payout !== 'cumulative') return d.principal;
  return d.principal * Math.pow(1 + r, 4 * yearsBetween(d.start, d.maturity));
}

/** Value today (interest accrued so far, cumulative deposits). */
export function depositValueToday(d: Deposit, today = new Date().toISOString().slice(0, 10)): number {
  const r = (d.rate ?? 0) / 400;
  const end = today > d.maturity ? d.maturity : today;
  if (d.kind === 'rd') {
    const n = Math.max(0, monthsBetween(d.start, end) + 1);
    let sum = 0;
    for (let k = 0; k < n; k++) sum += d.principal * Math.pow(1 + r, (4 * (n - k)) / 12);
    return sum;
  }
  if (d.payout && d.payout !== 'cumulative') return d.principal;
  return d.principal * Math.pow(1 + r, 4 * Math.max(0, yearsBetween(d.start, end)));
}
