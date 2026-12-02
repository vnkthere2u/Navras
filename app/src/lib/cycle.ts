// P-Track: menstrual cycle tracking. Learns cycle & period length from the user's own history,
// predicts the next periods, shows the current phase, and handles late / missed cycles.

import type { CycleData } from './types';
import { addDays, daysUntil, todayIso } from './format';

export type Phase = 'period' | 'follicular' | 'fertile' | 'ovulation' | 'luteal' | 'late';

export const PHASE_META: Record<Phase, { label: string; color: string; soft: string; note: string }> = {
  period: { label: 'Period', color: '#E11D48', soft: '#FFE4E6', note: 'Menstruation. Rest, hydrate and keep iron-rich food handy.' },
  follicular: { label: 'Follicular', color: '#7C3AED', soft: '#EDE9FE', note: 'Energy usually rises after the period ends.' },
  fertile: { label: 'Fertile window', color: '#0EA5E9', soft: '#E0F2FE', note: 'Higher chance of pregnancy in these days.' },
  ovulation: { label: 'Ovulation', color: '#0284C7', soft: '#BAE6FD', note: 'Estimated ovulation day.' },
  luteal: { label: 'Luteal', color: '#D97706', soft: '#FEF3C7', note: 'PMS symptoms can appear towards the end of this phase.' },
  late: { label: 'Late', color: '#DC2626', soft: '#FEE2E2', note: 'Your period is later than expected.' }
};

const diff = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 864e5);

export function starts(c?: CycleData): string[] {
  return [...new Set((c?.periods ?? []).map(p => p.start))].sort();
}

/** Average of recent cycle lengths (ignoring implausible gaps, e.g. a forgotten month). */
export function cycleLength(c?: CycleData): { days: number; learned: boolean; samples: number } {
  if (c?.cycleLength) return { days: c.cycleLength, learned: false, samples: 0 };
  const s = starts(c);
  const gaps = s.slice(1).map((d, i) => diff(s[i], d)).filter(g => g >= 18 && g <= 50).slice(-6);
  if (!gaps.length) return { days: 28, learned: false, samples: 0 };
  return { days: Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length), learned: true, samples: gaps.length };
}

export function periodLength(c?: CycleData): number {
  if (c?.periodLength) return c.periodLength;
  const lens = (c?.periods ?? []).filter(p => p.end).map(p => diff(p.start, p.end!) + 1).filter(n => n >= 1 && n <= 10).slice(-6);
  return lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 5;
}

/** Cycle regularity: max deviation of recent cycles from the average. */
export function variability(c?: CycleData): number {
  const s = starts(c);
  const gaps = s.slice(1).map((d, i) => diff(s[i], d)).filter(g => g >= 18 && g <= 50).slice(-6);
  if (gaps.length < 2) return 0;
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return Math.round(Math.max(...gaps.map(g => Math.abs(g - avg))));
}

export interface CycleStatus {
  hasData: boolean;
  lastStart?: string;
  day?: number;               // day of current cycle (1-based)
  phase?: Phase;
  cycleLen: number;
  periodLen: number;
  nextStart?: string;         // next expected period start
  daysToNext?: number;
  lateBy?: number;            // days late, when the expected start has passed
  ovulation?: string;
  fertile?: [string, string];
  upcoming: string[];         // next 3 predicted starts
  onPeriod: boolean;
}

export function status(c?: CycleData, today = todayIso()): CycleStatus {
  const len = cycleLength(c).days;
  const plen = periodLength(c);
  const s = starts(c).filter(d => d <= today);
  const last = s[s.length - 1];
  if (!last) return { hasData: false, cycleLen: len, periodLen: plen, upcoming: [], onPeriod: false };
  const lastPeriod = (c?.periods ?? []).find(p => p.start === last)!;
  const day = diff(last, today) + 1;
  // Expected start, skipping cycles the user marked as missed.
  let expected = addDays(last, len);
  const skipped = new Set(c?.skipped ?? []);
  while (skipped.has(expected)) expected = addDays(expected, len);
  const lateBy = today > expected ? diff(expected, today) : undefined;
  const periodEnd = lastPeriod.end ?? addDays(last, plen - 1);
  const onPeriod = today >= last && today <= periodEnd && (!lastPeriod.end || today <= lastPeriod.end);
  const ovDay = addDays(expected, -14);
  const fertile: [string, string] = [addDays(ovDay, -5), addDays(ovDay, 1)];
  let phase: Phase;
  if (lateBy !== undefined) phase = 'late';
  else if (onPeriod) phase = 'period';
  else if (today === ovDay) phase = 'ovulation';
  else if (today >= fertile[0] && today <= fertile[1]) phase = 'fertile';
  else if (today < fertile[0]) phase = 'follicular';
  else phase = 'luteal';
  const base = lateBy !== undefined ? today : expected;
  const upcoming = [lateBy !== undefined ? today : expected, addDays(base, len), addDays(base, 2 * len)];
  return { hasData: true, lastStart: last, day, phase, cycleLen: len, periodLen: plen, nextStart: expected, daysToNext: daysUntil(expected, today), lateBy, ovulation: ovDay, fertile, upcoming, onPeriod };
}

/** What to paint on a calendar day. */
export function dayKind(c: CycleData | undefined, date: string, st: CycleStatus): 'logged' | 'predicted' | 'ovulation' | 'fertile' | null {
  for (const p of c?.periods ?? []) {
    const end = p.end ?? addDays(p.start, (st.periodLen || 5) - 1);
    if (date >= p.start && date <= end) return 'logged';
  }
  if (!st.hasData) return null;
  for (const ns of st.upcoming) {
    if (date >= ns && date <= addDays(ns, st.periodLen - 1) && date > todayIso()) return 'predicted';
    const ov = addDays(ns, -14);
    if (date === ov) return 'ovulation';
    if (date >= addDays(ov, -5) && date <= addDays(ov, 1)) return 'fertile';
  }
  return null;
}

// ---------- Mutations (pure; return a new CycleData) ----------

export function logStart(c: CycleData | undefined, date: string): CycleData {
  const periods = (c?.periods ?? []).filter(p => p.start !== date);
  // If the date falls inside or right after an existing period, treat it as the same period.
  const near = periods.find(p => date > p.start && diff(p.start, date) <= 9 && (!p.end || date <= addDays(p.end, 1)));
  if (near) { near.end = date > (near.end ?? near.start) ? date : near.end; return { ...c, periods: [...periods] }; }
  return { ...c, periods: [...periods, { start: date }].sort((a, b) => a.start.localeCompare(b.start)), skipped: (c?.skipped ?? []).filter(s => Math.abs(diff(s, date)) > 10) };
}

export function logEnd(c: CycleData | undefined, date: string): CycleData {
  const periods = [...(c?.periods ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const p = [...periods].reverse().find(x => x.start <= date);
  if (p && diff(p.start, date) <= 12) p.end = date;
  return { ...c, periods };
}

export function removePeriodAt(c: CycleData | undefined, date: string, plen = 5): CycleData {
  return { ...c, periods: (c?.periods ?? []).filter(p => !(date >= p.start && date <= (p.end ?? addDays(p.start, plen - 1)))) };
}

/** User confirms the expected period didn't come this cycle (e.g. stress, travel). */
export function skipExpected(c: CycleData | undefined, expected: string): CycleData {
  return { ...c, periods: c?.periods ?? [], skipped: [...new Set([...(c?.skipped ?? []), expected])] };
}
