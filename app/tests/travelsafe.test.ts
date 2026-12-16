// Trips and legs with missing dates must never break Travel, Today, Timeline, reminders or search.
import { describe, it, expect } from 'vitest';
import { tripUpcoming, tripNextDate, nextLeg, legsOf, tripLastDay, sameTrip } from '../src/lib/ingest/flights';
import { planNotifications } from '../src/lib/notify';
import { searchVault } from '../src/lib/search';
import { buildTimeline } from '../src/lib/timeline';
import { emptyVault } from '../src/lib/vault';

const undated = { id: 'u', createdAt: '', source: { channel: 'email' }, mode: 'flight', title: 'DXB → BOM', from: 'DXB', to: 'BOM', pnr: 'TEST12' } as any;
const legNoTime = { id: 'l', createdAt: '', source: { channel: 'email' }, mode: 'flight', title: 'X', legs: [{ from: 'DXB', to: 'BOM' }] } as any;

describe('trips without dates', () => {
  it('helpers cope', () => {
    for (const t of [undated, legNoTime]) {
      expect(() => [tripUpcoming(t, '2026-12-16'), tripNextDate(t, '2026-12-16'), nextLeg(t, '2026-12-16'), legsOf(t), tripLastDay(t), sameTrip(t, undated)]).not.toThrow();
      expect(typeof tripNextDate(t, '2026-12-16')).toBe('string');
    }
    expect([undated, legNoTime].sort((a, b) => tripNextDate(a, '2026-12-16').localeCompare(tripNextDate(b, '2026-12-16')))).toHaveLength(2);
  });
  it('reminders, search and timeline cope', async () => {
    const v = emptyVault(); v.trips.push(undated, legNoTime);
    expect(() => planNotifications(v, 14, 140)).not.toThrow();
    expect(() => buildTimeline(v)).not.toThrow();
    expect(() => buildTimeline(v, 30, '2026-12-01', true)).not.toThrow();
    expect(() => searchVault(v, 'BOM')).not.toThrow();
  });
});
