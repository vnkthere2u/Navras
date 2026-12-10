// The same item must show the same date and amount on every screen and in reminders.
// Every screen reads lib/dues (Today tiles, Today "Due 7d", timeline, calendar, Bills list) — these
// tests pin the shared answers for the cases that used to disagree.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { emptyVault } from '../src/lib/vault';
import { billDues, payeeKey, samePayee, liveSubscription } from '../src/lib/dues';
import { buildTimeline, snapshot } from '../src/lib/timeline';
import { planNotifications } from '../src/lib/notify';
import { commit } from '../src/lib/store';
import type { Bill, Subscription, VaultData } from '../src/lib/types';

const T = '2026-12-10';
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${T}T07:00:00`)); });
afterAll(() => vi.useRealTimers());

const src = { channel: 'email' as const };
const bill = (o: Partial<Bill>): Bill => ({ id: Math.random().toString(36).slice(2), createdAt: '', source: src, payee: 'X', category: 'other', ...o } as Bill);
const vault = (bills: Bill[], subs: Subscription[] = []): VaultData => { const v = emptyVault(); v.bills = bills; v.subscriptions = subs; return v; };
const amountsFor = (items: { title: string; amount?: number }[], re: RegExp) => items.filter(i => re.test(i.title)).map(i => i.amount);

describe('CESC: last month paid (repeating), this month’s bill arrived with a new amount', () => {
  const oldPaid = bill({ payee: 'CESC Ltd', category: 'utility', amount: 1500, dueDate: '2026-11-12', paid: true, recurring: 'monthly' });
  const fresh = bill({ payee: 'CESC Limited', category: 'utility', amount: 1840, dueDate: '2026-12-12' });
  const v = vault([oldPaid, fresh]);

  it('names with Ltd/Limited are the same payee', () => {
    expect(payeeKey('CESC Ltd')).toBe(payeeKey('CESC Limited — Electricity'));
    expect(samePayee({ payee: 'Airtel', reference: '9810011111' }, { payee: 'Airtel', reference: '9810022222' })).toBe(false);
  });
  it('Today tiles / Bills / reminders source: one CESC due, ₹1,840', () => {
    const d = billDues(v.bills, T, '2026-12-13', T);
    expect(d.map(x => [x.bill.payee, x.amount, x.date, x.expected])).toEqual([['CESC Limited', 1840, '2026-12-12', false]]);
  });
  it('timeline (Today “Coming up”, Timeline screen) agrees', () => {
    expect(amountsFor(buildTimeline(v, 30), /CESC/)).toEqual([1840]);
  });
  it('calendar: November shows the paid ₹1,500, December only the new ₹1,840', () => {
    const cal = buildTimeline(v, 60, '2026-11-01', true).filter(i => /CESC/.test(i.title)).map(i => [i.date, i.amount]);
    expect(cal).toEqual([['2026-11-12', 1500], ['2026-12-12', 1840]]);
  });
  it('“Due 7d” total uses ₹1,840 once', () => {
    expect(snapshot(v).dueWeekBy).toEqual({ INR: 1840 });
  });
  it('reminders mention ₹1,840 only', () => {
    const cesc = planNotifications(v, 7).filter(n => /CESC/.test(n.title));
    expect(cesc.length).toBeGreaterThan(0);
    expect(cesc.every(n => n.body.includes('1,840'))).toBe(true);
  });
});

describe('a paid repeating bill with no newer bill shows its next cycle everywhere, same amount', () => {
  const rent = bill({ payee: 'Rent', category: 'rent', amount: 25000, dueDate: '2026-11-12', paid: true, recurring: 'monthly' });
  const v = vault([rent]);
  it('expected on 12 Dec for ₹25,000 in Today/Bills, timeline and Due 7d', () => {
    expect(billDues(v.bills, T, '2026-12-13', T).map(x => [x.date, x.amount, x.expected])).toEqual([['2026-12-12', 25000, true]]);
    expect(buildTimeline(v, 30).filter(i => i.title === 'Rent').map(i => [i.date, i.amount])).toEqual([['2026-12-12', 25000]]);
    expect(snapshot(v).dueWeekBy).toEqual({ INR: 25000 });
  });
  it('a power bill’s expected amount is marked as an estimate', () => {
    const p = bill({ payee: 'Tata Power', category: 'utility', amount: 900, dueDate: '2026-11-12', paid: true, recurring: 'monthly' });
    expect(billDues([p], T, '2026-12-13', T)[0]).toMatchObject({ expected: true, estimate: true });
  });
});

describe('arrival: the same bill under a slightly different name updates, never duplicates', () => {
  it('“CESC Ltd” then a reminder from “CESC Limited” with a new amount → one bill', () => {
    const v = emptyVault();
    commit(v, { id: '1', source: src, section: 'bills', summary: '', confidence: 1, entity: { type: 'bill', data: { payee: 'CESC Ltd', amount: 1840, dueDate: '2026-12-12', category: 'utility' } } });
    commit(v, { id: '2', source: src, section: 'bills', summary: '', confidence: 1, entity: { type: 'bill', data: { payee: 'CESC Limited', amount: 1815, dueDate: '2026-12-12', category: 'utility' } } });
    expect(v.bills).toHaveLength(1);
    expect(v.bills[0].amount).toBe(1815);
  });
  it('next month’s bill under another spelling stops the old one repeating', () => {
    const v = emptyVault();
    v.bills.push(bill({ payee: 'CESC Ltd', amount: 1500, dueDate: '2026-11-12', paid: true, recurring: 'monthly' }));
    commit(v, { id: '3', source: src, section: 'bills', summary: '', confidence: 1, entity: { type: 'bill', data: { payee: 'CESC Limited', amount: 1840, dueDate: '2026-12-12', category: 'utility' } } });
    expect(v.bills.find(b => b.payee === 'CESC Ltd')!.recurring).toBe('none');
  });
});

describe('subscriptions: per-month total counts the same subscriptions everywhere', () => {
  const live = { id: 's1', createdAt: '', source: src, merchant: 'Netflix', amount: 649, currency: 'INR', cycle: 'monthly', active: true, renewsOn: '2026-12-20' } as Subscription;
  const lapsed = { id: 's2', createdAt: '', source: src, merchant: 'Old', amount: 299, currency: 'INR', cycle: 'monthly', active: true, validTill: '2026-11-01' } as Subscription;
  it('a lapsed one is not in Today/More “per month” (as on the Subscriptions screen)', () => {
    const v = vault([], [live, lapsed]);
    expect([live, lapsed].filter(s => liveSubscription(s, T)).map(s => s.merchant)).toEqual(['Netflix']);
    expect(snapshot(v).subsMonthlyBy).toEqual({ INR: 649 });
    expect(snapshot(v).subsMonthly).toBe(649);
  });
});

describe('the newer CESC bill had no due date in its email', () => {
  const older = bill({ payee: 'CESC ebill', category: 'utility', amount: 3257, dueDate: '2026-11-12', paid: true, recurring: 'monthly', createdAt: '2026-11-02T10:00:00Z' });
  const newer = bill({ payee: 'CESC ebill', category: 'utility', amount: 2380, paid: true, createdAt: '2026-12-02T10:00:00Z' });
  const v = vault([older, newer]);
  it('received later = next cycle: no “Pay CESC ₹3,257” anywhere', () => {
    expect(billDues(v.bills, T, '2026-12-13', T)).toEqual([]);
    expect(amountsFor(buildTimeline(v, 30), /CESC/)).toEqual([]);
    expect(snapshot(v).dueWeekBy).toEqual({});
    expect(planNotifications(v, 7).filter(n => /CESC/.test(n.title))).toEqual([]);
    expect(buildTimeline(v, 60, '2026-11-01', true).filter(i => /CESC/.test(i.title)).map(i => i.amount)).toEqual([3257]);
  });
  it('an old bill that arrives late does not cancel the newer cycle', () => {
    const late = bill({ payee: 'CESC ebill', amount: 2100, dueDate: '2026-10-12', paid: true, createdAt: '2026-12-03T10:00:00Z' });
    expect(billDues([older, late], T, '2026-12-13', T).map(x => x.amount)).toEqual([3257]);
  });
});
