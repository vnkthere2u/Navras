// Small reference strip on Today: FX, indices, gold. Off by default (Settings → Market strip).
import { useEffect } from 'react';
import clsx from 'clsx';
import { useStore } from '../lib/store';
import type { TickerItem } from '../lib/types';

/** What the relay can serve. Ids must match relay/src/ticker.ts CATALOG. */
export const TICKER_OPTIONS: { id: string; label: string }[] = [
  { id: 'aedinr', label: 'AED/INR' }, { id: 'usdinr', label: 'USD/INR' }, { id: 'nifty', label: 'Nifty 50' }, { id: 'sensex', label: 'Sensex' },
  { id: 'banknifty', label: 'Bank Nifty' }, { id: 'gold_aed', label: 'Gold 24k AED/g' }, { id: 'silver_aed', label: 'Silver AED/g' },
  { id: 'gold_usd', label: 'Gold USD/oz' }, { id: 'brent', label: 'Brent crude' }, { id: 'sp500', label: 'S&P 500' }, { id: 'nasdaq', label: 'Nasdaq' }, { id: 'btc', label: 'Bitcoin' }
];
export const TICKER_DEFAULT = ['aedinr', 'nifty', 'sensex', 'gold_aed'];

const num = (v: number, dp: number) => v.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });

function Row({ it }: { it: TickerItem }) {
  if (it.price == null) return <div className="flex items-baseline justify-between gap-2"><span className="truncate">{it.label}</span><span className="text-[#9A9183]">—</span></div>;
  const ch = it.prev ? it.price - it.prev : 0;
  const pc = it.prev ? (ch / it.prev) * 100 : 0;
  const tone = ch > 0 ? 'text-[#2F6B2A]' : ch < 0 ? 'text-[#B4441C]' : 'text-[#6E675D]';
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2">
      <span className="min-w-0 truncate font-semibold text-[#191714]">{it.label}{it.unit && it.unit !== '₹' ? <span className="font-normal text-[#9A9183]"> {it.unit}</span> : ''}</span>
      <span className="num shrink-0 text-right">
        <span className="text-[#191714]">{it.unit === '₹' ? '₹' : ''}{num(it.price, it.dp)}</span>{' '}
        <span className={tone}>{ch >= 0 ? '+' : '−'}{num(Math.abs(ch), it.dp)} ({ch >= 0 ? '+' : '−'}{Math.abs(pc).toFixed(2)}%)</span>
      </span>
    </div>
  );
}

export function MarketStrip() {
  const on = useStore(s => s.data.settings.ticker?.on);
  const ids = useStore(s => s.data.settings.ticker?.ids) ?? TICKER_DEFAULT;
  const snap = useStore(s => s.data.ticker);
  const refresh = useStore(s => s.refreshTicker);
  useEffect(() => {
    if (!on) return;
    refresh().catch(() => {});
    const t = setInterval(() => refresh().catch(() => {}), 10 * 60e3);
    return () => clearInterval(t);
  }, [on, refresh]);
  if (!on) return null;
  const items = ids.map(id => {
    const got = snap?.items.find(i => i.id === id);
    const opt = TICKER_OPTIONS.find(o => o.id === id);
    return got ?? (opt ? { id, label: opt.label, dp: 2 } : undefined);
  }).filter(Boolean) as TickerItem[];
  if (!items.length) return null;
  const at = snap?.at ? new Date(snap.at) : undefined;
  return (
    <div className="px-2">
      <div className={clsx('grid gap-x-4 gap-y-1 text-[11.5px] leading-snug text-[#6E675D]', items.length > 1 && 'min-[400px]:grid-cols-2')}>
        {items.map(it => <Row key={it.id} it={it} />)}
      </div>
      <div className="mt-1 text-right text-[9.5px] text-[#9A9183]">
        {at ? `Refreshed ${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })} · change vs previous close` : 'Fetching prices…'}
      </div>
    </div>
  );
}
