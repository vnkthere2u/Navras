// Medicine timing: meal-relative slots ("after breakfast") resolved with the user's own meal
// times, plus any custom clock times. Change a meal time once in Profile and every medicine follows.

import type { MealSlot, MealTimes, Medicine } from './types';

export const DEFAULT_MEALS: MealTimes = { wake: '07:00', breakfast: '08:30', lunch: '13:30', dinner: '20:30', bedtime: '22:30', beforeMins: 30, afterMins: 15 };

export const SLOT_LABEL: Record<MealSlot, string> = {
  wake: 'On waking', before_breakfast: 'Before breakfast', after_breakfast: 'After breakfast',
  before_lunch: 'Before lunch', after_lunch: 'After lunch', before_dinner: 'Before dinner', after_dinner: 'After dinner', bedtime: 'At bedtime'
};
export const SLOT_ORDER: MealSlot[] = ['wake', 'before_breakfast', 'after_breakfast', 'before_lunch', 'after_lunch', 'before_dinner', 'after_dinner', 'bedtime'];

const shift = (hhmm: string, mins: number) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (((h * 60 + m + mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export function slotTime(slot: MealSlot, meals: MealTimes = DEFAULT_MEALS): string {
  switch (slot) {
    case 'wake': return meals.wake;
    case 'bedtime': return meals.bedtime;
    default: {
      const [when, meal] = slot.split('_') as ['before' | 'after', 'breakfast' | 'lunch' | 'dinner'];
      return shift(meals[meal], when === 'before' ? -meals.beforeMins : meals.afterMins);
    }
  }
}

export interface Dose { time: string; label: string; slot?: MealSlot }

/** All doses of a medicine in a day, sorted by time. */
export function dosesOf(m: Pick<Medicine, 'times' | 'slots'>, meals?: MealTimes): Dose[] {
  const out: Dose[] = [
    ...(m.slots ?? []).map(s => ({ time: slotTime(s, meals ?? DEFAULT_MEALS), label: SLOT_LABEL[s], slot: s })),
    ...(m.times ?? []).filter(t => /^\d{2}:\d{2}$/.test(t)).map(t => ({ time: t, label: t }))
  ];
  const seen = new Set<string>();
  return out.filter(d => (seen.has(d.time) ? false : (seen.add(d.time), true))).sort((a, b) => a.time.localeCompare(b.time));
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const daysLabel = (d?: number[]) => (!d?.length || d.length === 7 ? 'Every day' : d.length === 5 && !d.includes(0) && !d.includes(6) ? 'Weekdays' : d.length === 2 && d.includes(0) && d.includes(6) ? 'Weekends' : [...d].sort().map(i => DAY_NAMES[i]).join(' & '));
