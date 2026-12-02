import { it, expect } from 'vitest';
import { status, cycleLength, logStart, logEnd, skipExpected, dayKind } from '../src/lib/cycle';
import { dosesOf, slotTime } from '../src/lib/meds';

const hist = { periods: [{ start: '2026-08-01', end: '2026-08-05' }, { start: '2026-08-30', end: '2026-09-03' }, { start: '2026-09-29', end: '2026-10-03' }, { start: '2026-10-28', end: '2026-11-01' }] };

it('learns cycle length from history', () => {
  expect(cycleLength(hist)).toMatchObject({ days: 29, learned: true, samples: 3 });
});
it('predicts next period and phase', () => {
  const s = status(hist, '2026-11-10');
  expect(s.nextStart).toBe('2026-11-26');
  expect(s.day).toBe(14);
  expect(s.phase).toBe('fertile');
  expect(s.ovulation).toBe('2026-11-12');
});
it('handles late periods and skipped cycles', () => {
  const late = status(hist, '2026-11-30');
  expect(late.phase).toBe('late');
  expect(late.lateBy).toBe(4);
  const skipped = status(skipExpected(hist, '2026-11-26'), '2026-11-30');
  expect(skipped.lateBy).toBeUndefined();
  expect(skipped.nextStart).toBe('2026-12-25');
});
it('logging start/end and retroactive (missed) entries', () => {
  let c = logStart(hist, '2026-12-01');
  c = logEnd(c, '2026-12-05');
  expect(c.periods.at(-1)).toEqual({ start: '2026-12-01', end: '2026-12-05' });
  // a forgotten earlier period logged later is inserted in order
  const back = logStart({ periods: [{ start: '2026-10-01' }] }, '2026-09-02');
  expect(back.periods.map(p => p.start)).toEqual(['2026-09-02', '2026-10-01']);
  expect(dayKind(c, '2026-12-03', status(c, '2026-12-10'))).toBe('logged');
});
it('meal-relative medicine slots resolve with profile meal times', () => {
  const meals = { wake: '06:30', breakfast: '08:00', lunch: '13:00', dinner: '21:00', bedtime: '23:00', beforeMins: 30, afterMins: 15 };
  expect(slotTime('before_breakfast', meals)).toBe('07:30');
  expect(slotTime('after_dinner', meals)).toBe('21:15');
  expect(dosesOf({ slots: ['after_dinner', 'before_breakfast'], times: ['14:00'] }, meals).map(d => d.time)).toEqual(['07:30', '14:00', '21:15']);
});
