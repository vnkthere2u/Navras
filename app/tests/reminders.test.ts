import { describe, it, expect, vi, afterEach } from 'vitest';
import { planNotifications } from '../src/lib/notify';
import { occurrences } from '../src/lib/repeat';
import { emptyVault } from '../src/lib/vault';

afterEach(() => vi.useRealTimers());

describe('reminders', () => {
  it('repeat dates', () => {
    expect(occurrences('2026-12-05', 'quarterly', '2026-12-01', '2027-07-01')).toEqual(['2026-12-05', '2027-03-05', '2027-06-05']);
    expect(occurrences('2026-01-31', 'monthly', '2026-02-01', '2026-03-31')).toEqual(['2026-02-28', '2026-03-31']);
  });
  it('no time → morning brief time; repeating rent; days-before; flight 3 h before departure (airport time)', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 3, 6, 0));
    const v = emptyVault();
    v.settings.morningBriefTime = '07:15';
    v.notes.push({ id: 'n1', source: { channel: 'manual' }, createdAt: '', title: 'Pay rent', body: '', remindAt: '2026-12-05', repeat: 'monthly', before: [1] } as any);
    v.trips.push({ id: 't1', source: { channel: 'manual' }, createdAt: '', mode: 'flight', title: 'X', start: '2026-12-04T17:45', legs: [{ from: 'DXB', to: 'BOM', depart: '2026-12-04T17:45', number: 'EK500' }] } as any);
    const plan = planNotifications(v, 14, 200);
    const rent = plan.filter(p => p.title === 'Pay rent').map(p => `${p.at.getDate()}/${p.at.getMonth() + 1} ${p.at.getHours()}:${p.at.getMinutes()}`);
    expect(rent).toContain('5/12 7:15');
    expect(plan.some(p => p.title === 'Pay rent in 1 day')).toBe(true);
    const dep = plan.find(p => p.title.startsWith('✈ EK500'))!;
    expect(dep.at.toISOString()).toBe('2026-12-04T10:45:00.000Z');    // 17:45 Dubai (UTC+4) − 3 h
  });
});
