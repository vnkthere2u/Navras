// Anything you still have to act on stays on Today, marked overdue, until it is closed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { emptyVault } from '../src/lib/vault';
import { buildTimeline } from '../src/lib/timeline';

const T = '2026-12-10';
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${T}T07:00:00`)); });
afterAll(() => vi.useRealTimers());
const src = { channel: 'manual' as const };

function vault() {
  const v = emptyVault();
  v.bills.push({ id: 'b1', createdAt: '', source: src, payee: 'Water Board', category: 'utility', amount: 640, dueDate: '2026-11-20' } as any);
  v.bills.push({ id: 'b2', createdAt: '', source: src, payee: 'Paid Gas', category: 'utility', amount: 300, dueDate: '2026-11-20', paid: true } as any);
  v.cards.push({ id: 'c1', createdAt: '', source: src, institution: 'Test Bank', last4: '0001', outstanding: 5000, dueDate: '2026-12-01' } as any);
  v.notes.push({ id: 'n1', createdAt: '', source: src, title: 'Renew car PUC', body: '', remindAt: '2026-11-28' } as any);
  v.notes.push({ id: 'n2', createdAt: '', source: src, title: 'Done thing', body: '', remindAt: '2026-11-28', done: true } as any);
  v.notes.push({ id: 'n3', createdAt: '', source: src, title: 'File form', body: '', expiry: '2026-12-02' } as any);
  v.policies = [{ id: 'p1', createdAt: '', source: src, insurer: 'Test Insure', kind: 'health', renewal: '2026-11-15' } as any];
  v.deposits = [{ id: 'd1', createdAt: '', source: src, bank: 'Test Bank', kind: 'fd', principal: 1000, start: '2025-11-01', maturity: '2026-11-01' } as any];
  v.trips.push({ id: 't1', createdAt: '', source: src, mode: 'flight', title: 'Old flight', start: '2026-11-30T06:00' } as any);
  return v;
}

describe('overdue items stay until closed', () => {
  const keys = () => buildTimeline(vault(), 14).map(i => i.title);
  it('unpaid bill, card, reminder, deadline, policy and matured deposit are listed weeks later', () => {
    const k = keys();
    expect(k).toEqual(expect.arrayContaining(['Water Board', 'Test Bank ••0001', 'Renew car PUC', 'File form', 'Test Insure policy renews', 'Test Bank FD matures']));
  });
  it('closed items and past travel are not', () => {
    const k = keys();
    expect(k).not.toContain('Paid Gas');
    expect(k).not.toContain('Done thing');
    expect(k).not.toContain('Old flight');
  });
  it('overdue items come first, oldest first', () => {
    expect(buildTimeline(vault(), 14)[0].date).toBe('2026-11-01');
  });
});

import { searchVault } from '../src/lib/search';
import { planNotifications } from '../src/lib/notify';

describe('switched-off sections', () => {
  it('drop out of the timeline, search and reminders but keep their data', () => {
    const v = vault();
    v.settings.hiddenSections = ['bills', 'notes'];
    const titles = buildTimeline(v, 14).map(i => i.title);
    expect(titles).not.toContain('Water Board');
    expect(titles).not.toContain('Renew car PUC');
    expect(titles).not.toContain('Test Insure policy renews');
    expect(titles).toContain('Test Bank ••0001');
    expect(searchVault(v, 'water')).toEqual([]);
    expect(v.bills.length).toBe(2);
    v.bills[0].dueDate = '2026-12-14';
    expect(planNotifications(v, 7).some(n => /Water Board/.test(n.title))).toBe(false);
    v.settings.hiddenSections = [];
    expect(planNotifications(v, 7).some(n => /Water Board/.test(n.title))).toBe(true);
    expect(searchVault(v, 'water').length).toBe(1);
  });
});
