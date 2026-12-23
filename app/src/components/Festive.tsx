// Seasonal touches, 1 December – 6 January: a slow, light snowfall, an evergreen-and-holly sprig with a
// gold star, a string of warm twinkling lights on Today, and a greeting on the day. Pale and quiet so
// every screen stays easy to read; still (no motion) when the phone asks for reduced motion; can be
// turned off in Settings → Appearance.

import { useMemo } from 'react';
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

/** Six-pointed snow crystal. */
const Crystal = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    {[0, 60, 120].map(a => <path key={a} d="M12 2v20M12 5l-2.2-2M12 5l2.2-2M12 19l-2.2 2M12 19l2.2 2" transform={`rotate(${a} 12 12)`} />)}
  </svg>
);

/** Falling snow behind everything (never takes taps). */
export function Snowfall() {
  // A fixed, calm pattern: positions, sizes, speeds and sway vary per flake.
  const flakes = useMemo(() => Array.from({ length: 22 }, (_, i) => {
    const r = (k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
    return { left: r(1) * 100, size: 3 + r(2) * 5, dur: 16 + r(3) * 14, delay: -r(4) * 30, sway: 10 + r(5) * 26, crystal: i % 7 === 3, opacity: 0.55 + r(6) * 0.4 };
  }), []);
  return (
    <div aria-hidden className="nv-snow pointer-events-none absolute inset-0 overflow-hidden">
      {flakes.map((f, i) => (
        <span key={i} className="nv-flake absolute top-[-24px]" style={{ left: `${f.left}%`, animationDuration: `${f.dur}s, ${(f.dur / 3).toFixed(1)}s`, animationDelay: `${f.delay}s, ${f.delay}s`, ['--sway' as string]: `${f.sway}px`, ['--top' as string]: `${(i * 37) % 92}%`, opacity: f.opacity }}>
          {f.crystal
            ? <span className="nv-crystal block text-[#BCD0EA]"><Crystal size={f.size * 2.6} /></span>
            : <span className="block rounded-full bg-white shadow-[0_0_6px_rgba(150,175,210,.85)]" style={{ width: f.size, height: f.size }} />}
        </span>
      ))}
    </div>
  );
}

/** Evergreen sprig with holly berries and a small gold star, in place of the summer leaves. */
export function FestiveSprig() {
  return (
    <svg className="nv-sway absolute -top-4 -right-6 h-[220px] w-[200px] origin-top-right opacity-[.85]" viewBox="0 0 200 220">
      <g fill="none" strokeLinecap="round">
        <path d="M188 0 C150 50 132 110 150 214" stroke="#7FA68B" strokeWidth="3" />
        {/* fir needles */}
        {Array.from({ length: 14 }, (_, i) => {
          const t = i / 13, y = 14 + t * 190, x = 186 - 40 * Math.sin(t * 1.4) - t * 10;
          return <g key={i} stroke={i % 2 ? '#9DC0A6' : '#86AE93'} strokeWidth="2.2">
            <path d={`M${x} ${y} l-${26 - t * 8} ${10 - t * 3}`} /><path d={`M${x} ${y} l${18 - t * 6} ${12 - t * 3}`} />
          </g>;
        })}
      </g>
      {/* holly leaves and berries */}
      <path d="M112 70 C122 58 138 60 146 70 C138 72 136 80 128 80 C124 76 118 78 112 70Z" fill="#A8C8A0" />
      <path d="M146 70 C154 80 152 94 142 100 C140 92 132 90 132 84 C136 80 140 76 146 70Z" fill="#B8D4AE" />
      <circle cx="134" cy="76" r="5" fill="#C8574F" /><circle cx="143" cy="80" r="4.2" fill="#D46A60" /><circle cx="138" cy="86" r="3.8" fill="#B94A44" />
      <circle cx="132.5" cy="74.5" r="1.3" fill="#fff" opacity=".7" /><circle cx="141.8" cy="78.6" r="1.1" fill="#fff" opacity=".7" />
      {/* hanging gold star */}
      <path d="M100 96 L100 128" stroke="#D9B66A" strokeWidth="1" />
      <g className="nv-twinkle" style={{ transformOrigin: '100px 140px' }}>
        <path d="M100 128 l4 8.5 9.3 1.2 -6.8 6.4 1.8 9.2 -8.3-4.6 -8.3 4.6 1.8-9.2 -6.8-6.4 9.3-1.2Z" fill="#E7C877" stroke="#C9A24E" strokeWidth=".8" />
      </g>
    </svg>
  );
}

/** A soft drift of snow resting on the water at the bottom. */
export function SnowBank() {
  return (
    <svg className="absolute right-0 bottom-0 left-0 h-[120px] w-full" viewBox="0 0 400 120" preserveAspectRatio="none">
      <path d="M0 70 C50 56 90 78 150 66 C220 52 280 80 340 64 C370 56 390 60 400 62 L400 120 L0 120Z" fill="#FFFFFF" opacity=".78" />
      <path d="M0 92 C70 80 130 100 200 88 C270 76 330 98 400 86 L400 120 L0 120Z" fill="#F4F8FD" opacity=".9" />
    </svg>
  );
}

/** A thin string of warm lights, gently twinkling, across the top of Today. */
export function Garland() {
  const bulbs = ['#E7C877', '#D46A60', '#9DC0A6', '#E7C877', '#C9B6E8', '#D46A60', '#9DC0A6', '#E7C877', '#D46A60', '#C9B6E8', '#9DC0A6'];
  return (
    <svg aria-hidden className="pointer-events-none -mt-1 mb-1 block h-[26px] w-full" viewBox="0 0 330 26" preserveAspectRatio="none">
      <path d="M0 4 Q 82 22 165 8 T 330 6" fill="none" stroke="#B7A78E" strokeWidth="1" opacity=".7" />
      {bulbs.map((c, i) => {
        const x = 15 + i * 30, y = 4 + 9 * Math.sin((i / (bulbs.length - 1)) * Math.PI) - (i > 5 ? 2 : 0);
        return <g key={i}>
          <rect x={x - 1.2} y={y} width="2.4" height="2.6" rx=".6" fill="#8E8170" />
          <ellipse className="nv-bulb" cx={x} cy={y + 6.4} rx="3" ry="4.2" fill={c} style={{ animationDelay: `${(i * 0.37) % 2.4}s` }} />
        </g>;
      })}
    </svg>
  );
}
