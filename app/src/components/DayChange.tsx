// The portfolio's day's change, shown the same way everywhere, with the dates each part is from.
// Stocks close at ~3:30 pm (prices out by ~7:30 pm); fund NAVs come out late at night, so for part
// of the evening stocks are a day ahead of funds. Each part therefore says which day it covers.
import clsx from 'clsx';
import type { DayChange, DayPart } from '../lib/market';
import { pct } from '../lib/format';
import { fmtMoney } from '../lib/money';

const d = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const tone = (n: number) => (n >= 0 ? 'text-[#2F6B2A]' : 'text-[#B4441C]');
const signed = (n: number, compact?: boolean) => `${n >= 0 ? '+' : '−'}${fmtMoney(Math.abs(n), 'INR', { compact })}`;
const PART: Record<DayPart['kind'], string> = { stocks: 'Stocks, ETFs & SGBs', funds: 'Mutual funds' };

/** "9 Dec vs 8 Dec close" when every part covers the same day; "stocks 9 Dec · funds 8 Dec" when not. */
export function dayPeriod(day?: DayChange, short = false): string {
  if (!day) return short ? 'no prices yet' : 'Prices update after the market closes';
  const same = day.parts.every(p => p.on === day.parts[0].on && p.from === day.parts[0].from);
  if (same) return short ? `${d(day.parts[0].on)} vs ${d(day.parts[0].from)}` : `${d(day.parts[0].on)} close vs ${d(day.parts[0].from)} close`;
  return day.parts.map(p => `${p.kind} ${d(p.on)}`).join(' · ');
}

export function DayTotal({ day, compact, className }: { day?: DayChange; compact?: boolean; className?: string }) {
  if (!day) return <span className={className}>—</span>;
  return <span className={clsx(tone(day.change), className)}>{signed(day.change, compact)}{!compact && <span className="text-[0.6em]"> ({pct(day.pct, 2)})</span>}</span>;
}

/** Total, then each part with its own dates and the holdings it covers. */
export function DayBreakdown({ day }: { day?: DayChange }) {
  if (!day) return <div className="text-[12px] font-medium text-[#6E675D]">No day’s change yet — it needs two closing prices a trading day apart.</div>;
  return (
    <div className="space-y-1.5">
      {day.parts.map(p => (
        <div key={p.kind} className="flex items-baseline justify-between gap-3 text-[12.5px]">
          <div className="min-w-0">
            <div className="font-semibold">{PART[p.kind]} <span className="font-medium text-[#6E675D]">· {p.count} holding{p.count === 1 ? '' : 's'}</span></div>
            <div className="text-[11.5px] text-[#6E675D]">{p.kind === 'funds' ? 'NAV' : 'Close'} {d(p.on)} vs {d(p.from)}{p.skipped ? ` · ${p.skipped} not counted (no price for ${d(p.on)})` : ''}</div>
          </div>
          <div className={clsx('num shrink-0 text-right font-bold', tone(p.change))}>{signed(p.change)}<div className="text-[11px]">{pct(p.pct, 2)}</div></div>
        </div>
      ))}
    </div>
  );
}
