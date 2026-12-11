import type { Repeat } from './types';
import { addMonths } from './finance';

const STEP: Record<Exclude<Repeat, 'none'>, { months?: number; days?: number }> = {
  daily: { days: 1 }, weekly: { days: 7 }, monthly: { months: 1 }, quarterly: { months: 3 }, 'half-yearly': { months: 6 }, yearly: { months: 12 }
};
export const REPEAT_LABEL: Record<Repeat, string> = { none: 'Once', daily: 'Every day', weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', 'half-yearly': 'Every 6 months', yearly: 'Every year' };

const addDaysIso = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stepOnce = (r: Exclude<Repeat, 'none'>, k: number, start: string) => (STEP[r].months ? addMonths(start, STEP[r].months! * k) : addDaysIso(start, STEP[r].days! * k));

/** Dates of a (possibly repeating) item between from and to (inclusive). */
export function occurrences(start: string, repeat: Repeat | undefined, from: string, toIn: string, max = 60, until?: string): string[] {
  const s = start.slice(0, 10);
  const to = until && until < toIn ? until : toIn;
  if (!repeat || repeat === 'none') return s >= from && s <= to ? [s] : [];
  const out: string[] = [];
  for (let k = 0; k < 2000 && out.length < max; k++) {
    const d = k === 0 ? s : stepOnce(repeat, k, s);
    if (d > to) break;
    if (d >= from) out.push(d);
  }
  return out;
}

/** The next date on/after `from` (repeating items roll forward). */
export const nextOccurrence = (start: string, repeat: Repeat | undefined, from: string, until?: string) => occurrences(start, repeat, from, addDaysIso(from, 400), 1, until)[0];

/** End date for "for N months / N times". */
export function endAfter(start: string, repeat: Repeat, times: number): string {
  return occurrences(start, repeat, start, addDaysIso(start, 366 * 30), times).pop() ?? start;
}

/** "Mark done" on a reminder. A repeating one completes only the occurrence now due (or the next one,
 *  when done ahead of time) and moves on to the following date; it stays active until its end date.
 *  A one-time reminder is simply done. Mutates and returns the note. */
export function completeReminder<T extends { remindAt?: string; repeat?: Repeat; until?: string; done?: boolean }>(n: T, today: string): T {
  if (!n.remindAt || !n.repeat || n.repeat === 'none') { n.done = true; return n; }
  const start = n.remindAt.slice(0, 10), time = n.remindAt.slice(10);
  const current = nextOccurrence(start, n.repeat, addDaysIso(today, -3), n.until);
  const following = current ? nextOccurrence(start, n.repeat, addDaysIso(current, 1), n.until) : undefined;
  if (!following) { n.done = true; return n; }
  n.remindAt = following + time;
  n.done = false;
  return n;
}
