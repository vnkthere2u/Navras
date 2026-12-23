// Seasonal touch, 1 December – 6 January: a faint gold glow with a few fine stars (Backdrop.tsx) and a
// greeting on Today. Still and quiet; can be turned off in Settings → Appearance.

import { useStore } from '../lib/store';

/** Is it the festive season (local date)? */
export function festiveSeason(now = new Date()): boolean {
  const m = now.getMonth(), d = now.getDate();
  return m === 11 || (m === 0 && d <= 6);
}
/** The greeting for today, if there is one. */
export function festiveGreeting(now = new Date()): string | undefined {
  const m = now.getMonth(), d = now.getDate();
  if (m === 11 && d >= 24 && d <= 26) return 'Merry Christmas';
  if ((m === 11 && d === 31) || (m === 0 && d <= 2)) return 'Happy New Year';
  if (m === 11 && d < 24) return 'Season’s greetings';
  return undefined;
}
export function useFestive(): boolean {
  const off = useStore(s => s.data.settings.festiveOff);
  return !off && festiveSeason();
}
