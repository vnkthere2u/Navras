import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildTimeline } from '../src/lib/timeline';
import { emptyVault } from '../src/lib/vault';

afterEach(() => vi.useRealTimers());

describe('timeline', () => {
  it('a flown leg is not overdue; the return leg still shows', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-05T10:00:00'));
    const v = emptyVault();
    v.trips.push({ id: 't', createdAt: '', source: { channel: 'manual' }, mode: 'flight', title: 'BLR → DEL', start: '2026-12-03T06:40', legs: [
      { from: 'BLR', to: 'DEL', depart: '2026-12-03T06:40', arrive: '2026-12-03T09:25' },
      { from: 'DEL', to: 'BLR', depart: '2026-12-07T20:10', arrive: '2026-12-07T23:00' }] } as any);
    const t = buildTimeline(v, 5);
    expect(t.filter(x => x.section === 'travel').map(x => x.date)).toEqual(['2026-12-07']);
    // The calendar still shows the trip on the day it happened.
    expect(buildTimeline(v, 41, '2026-11-29', true).filter(x => x.section === 'travel').map(x => x.date)).toEqual(['2026-12-03', '2026-12-07']);
  });
  it('calendar lists every occurrence of a monthly bill', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-05T10:00:00'));
    const v = emptyVault();
    v.bills.push({ id: 'b', createdAt: '', source: { channel: 'manual' }, payee: 'Rent', category: 'rent', amount: 1, dueDate: '2026-10-01', recurring: 'monthly', paid: true } as any);
    expect(buildTimeline(v, 90, '2026-11-01', true).map(x => x.date)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
  });
});

describe('round trip in one booking', () => {
  it('stays upcoming until the return flight, and points at it', async () => {
    const { tripUpcoming, nextLeg } = await import('../src/lib/ingest/flights');
    const t = { id: 't', createdAt: '', source: { channel: 'manual' }, mode: 'flight', title: 'BLR ⇄ DEL', start: '2026-12-03T06:40', legs: [
      { from: 'BLR', to: 'DEL', depart: '2026-12-03T06:40', arrive: '2026-12-03T09:25' },
      { from: 'DEL', to: 'BLR', depart: '2026-12-07T20:10', arrive: '2026-12-07T23:00' }] } as any;
    expect(tripUpcoming(t, '2026-12-05')).toBe(true);
    expect(nextLeg(t, '2026-12-05')?.from).toBe('DEL');
    expect(tripUpcoming(t, '2026-12-08')).toBe(false);
  });
});
