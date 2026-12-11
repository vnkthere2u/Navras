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
    expect(plan.some(p => p.title === 'Tomorrow: Pay rent')).toBe(true);
    // International: leave 4 h before take-off, be at the airport 3 h before.
    const dep = plan.find(p => p.title.startsWith('✈ Leave for the airport now · EK500'))!;
    expect(dep.at.toISOString()).toBe('2026-12-04T09:45:00.000Z');    // 17:45 Dubai (UTC+4) − 4 h
    expect(dep.body).toContain('be at the airport by 14:45');
  });

  it('domestic flight: leave 3 h before, be there 2 h before', () => {
    const v = emptyVault();
    v.trips.push({ id: 't2', source: { channel: 'manual' }, createdAt: '', mode: 'flight', title: 'Y', start: '2026-12-20T09:30', legs: [{ from: 'CCU', to: 'DEL', depart: '2026-12-20T09:30', number: '6E2001', pnr: 'ABC123' }] } as any);
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    const dep = planNotifications(v, 30, 200).find(p => p.title.includes('6E2001') && p.title.startsWith('✈'))!;
    expect(dep.at.toISOString()).toBe('2026-12-20T01:00:00.000Z');    // 09:30 IST (04:00 UTC) − 3 h
    expect(dep.body).toContain('be at the airport by 07:30');
    expect(dep.body).toContain('PNR ABC123');
  });
});
