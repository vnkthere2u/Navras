import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { emptyVault } from '../src/lib/vault';
import { planNotifications, reminderLeads } from '../src/lib/notify';

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T07:00:00')); });
afterAll(() => vi.useRealTimers());
const src = { channel: 'manual' as const };

describe('a reminder also comes 1 day before', () => {
  it('monthly rent note: day before at the same time, and on the day', () => {
    const v = emptyVault();
    v.notes.push({ id: 'r', createdAt: '', source: src, title: 'Pay rent', body: '', remindAt: '2026-12-13T10:00', repeat: 'monthly' } as any);
    const n = planNotifications(v, 7).filter(x => /rent/.test(x.title) && x.at.getMonth() === 11);
    expect(n.map(x => [x.title, x.at.getDate(), x.at.getHours()])).toEqual([['Tomorrow: Pay rent', 12, 10], ['Pay rent', 13, 10]]);
  });
  it('kept with other picks, not doubled; skipped for daily reminders', () => {
    expect(reminderLeads({ before: [1, 7] })).toEqual([7, 1]);
    expect(reminderLeads({ repeat: 'daily' })).toEqual([]);
  });
  it('subscriptions and birthdays get a day-before alert too', () => {
    const v = emptyVault();
    v.subscriptions.push({ id: 's', createdAt: '', source: src, merchant: 'StreamCo', amount: 199, currency: 'INR', cycle: 'monthly', active: true, validTill: '2026-12-14' } as any);
    v.people.push({ id: 'p', createdAt: '', source: src, name: 'Asha', birthday: '1990-12-14' } as any);
    const t = planNotifications(v, 7).map(x => x.title);
    expect(t).toContain('StreamCo renews tomorrow');
    expect(t).toContain("Asha's birthday is tomorrow");
  });
});
