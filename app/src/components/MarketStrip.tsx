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

function Cell({ it }: { it: TickerItem }) {
  const has = it.price != null;
  const ch = has && it.prev ? it.price! - it.prev : 0;
  const pc = has && it.prev ? (ch / it.prev) * 100 : 0;
  const tone = ch > 0 ? 'text-[#2F6B2A]' : ch < 0 ? 'text-[#B4441C]' : 'text-[#6E675D]';
  const sign = ch >= 0 ? '+' : '−';
  return (
    <div className="min-w-0 text-center">
      <div className="truncate text-[10.5px] font-semibold text-[#6E675D]">{it.label}{it.unit && it.unit !== '₹' ? <span className="font-normal text-[#9A9183]"> {it.unit}</span> : ''}</div>
      <div className="num truncate text-[13px] font-extrabold text-[#191714]">{has ? `${it.unit === '₹' ? '₹' : ''}${num(it.price!, it.dp)}` : '—'}</div>
      {has && <div className={clsx('num whitespace-nowrap text-[9.5px] leading-tight tracking-[-0.02em]', tone)}>{sign}{num(Math.abs(ch), it.dp)} ({sign}{Math.abs(pc).toFixed(2)}%)</div>}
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
      <div className="-mx-1 grid gap-x-1 gap-y-2 leading-snug" style={{ gridTemplateColumns: `repeat(${Math.min(4, items.length)}, minmax(0, 1fr))` }}>
        {items.map(it => <Cell key={it.id} it={it} />)}
      </div>
      <div className="mt-1.5 text-center text-[9.5px] text-[#9A9183]">
        {at ? `Refreshed ${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })} · change vs previous close` : 'Fetching prices…'}
      </div>
    </div>
  );
}
