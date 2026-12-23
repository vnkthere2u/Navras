// Google Calendar sync: only real news is announced, and what you remove stays removed — including
// every repeat of a repeating event (fictitious events).
import { describe, it, expect } from 'vitest';
import { calendarIcs } from '../src/lib/googlemail';
import { parseCalendar, applyCalendar } from '../src/lib/calendar';
import { emptyVault } from '../src/lib/vault';

const src = { channel: 'calendar' as const, sender: 'me@example.com' };
const occ = (day: string, extra: Record<string, unknown> = {}) => ({ id: `ser1_${day.replace(/-/g, '')}`, iCalUID: 'ser1@google.com', recurringEventId: 'ser1', summary: 'Pay rent', status: 'confirmed', start: { date: day }, end: { date: day }, created: '2026-01-10T08:00:00Z', updated: '2026-01-10T08:00:00Z', ...extra });
const sync = (v: ReturnType<typeof emptyVault>, items: any[], since?: string) => applyCalendar(v, parseCalendar(calendarIcs(items, '2026-12-01', '2027-04-30', null)), src, ['me@example.com'], true, since);

describe('Google Calendar sync', () => {
  it('a repeat coming into the window, or an old event, is added quietly; a newly made event is announced', () => {
    const v = emptyVault();
    sync(v, [occ('2027-01-01'), occ('2027-02-01')]);
    const next = sync(v, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01')], '2026-12-22T00:00:00Z');
    expect(next).toEqual([]);                                                                    // a repeat of a known series
    const old = sync(v, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01'), { id: 'x1', iCalUID: 'x1@g', summary: 'Dentist', status: 'confirmed', start: { date: '2027-04-20' }, created: '2026-06-01T00:00:00Z' }], '2026-12-22T00:00:00Z');
    expect(old).toEqual([]);                                                                     // made months ago, only now in range
    const fresh = sync(v, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01'), { id: 'x1', iCalUID: 'x1@g', summary: 'Dentist', status: 'confirmed', start: { date: '2027-04-20' }, created: '2026-06-01T00:00:00Z' }, { id: 'n1', iCalUID: 'n1@g', summary: 'Board call', status: 'confirmed', start: { dateTime: '2027-01-05T10:00:00Z' }, end: { dateTime: '2027-01-05T11:00:00Z' }, created: '2026-12-23T09:00:00Z' }], '2026-12-22T00:00:00Z');
    expect(fresh.map(c => [c.kind, c.title])).toEqual([['new', 'Board call']]);
  });
  it('"remove all repeats": future repeats never come back with a sync', () => {
    const v = emptyVault();
    sync(v, [occ('2027-01-01'), occ('2027-02-01')]);
    v.calendarHiddenSeries = ['ser1'];
    for (const e of v.events!) e.hidden = true;
    sync(v, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01')], '2026-12-22T00:00:00Z');
    expect(v.events!.filter(e => !e.hidden)).toEqual([]);
  });
  it('an occurrence removed before (older version) takes its series with it; "remove this one" keeps the rest', () => {
    const v = emptyVault();
    sync(v, [occ('2027-01-01'), occ('2027-02-01')]);
    v.events!.forEach(e => { delete e.series; });                                               // saved by the older version
    v.events!.find(e => e.start.startsWith('2027-01-01'))!.hidden = true;
    sync(v, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01')], '2026-12-22T00:00:00Z');
    expect(v.events!.filter(e => !e.hidden)).toEqual([]);
    const w = emptyVault();
    sync(w, [occ('2027-01-01'), occ('2027-02-01')]);
    w.events!.find(e => e.start.startsWith('2027-01-01'))!.hidden = true;
    w.calendarKeepSeries = ['ser1'];
    sync(w, [occ('2027-01-01'), occ('2027-02-01'), occ('2027-03-01')], '2026-12-22T00:00:00Z');
    expect(w.events!.filter(e => !e.hidden).map(e => e.start.slice(0, 10))).toEqual(['2027-02-01', '2027-03-01']);
  });
});
