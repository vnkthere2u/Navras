import { useEffect, useMemo, useRef, useState } from 'react';

let autoRefreshed = false;
import clsx from 'clsx';
import { RefreshCw, TrendingUp, Info, FileUp, Lock, ChevronRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { inr, pct, shortDate } from '../lib/format';
import { holdingValue, portfolioXirr } from '../lib/market';
import { Screen, Card, Donut, SectionTitle, Empty, Button, Segmented, SourceChip, Sparkline } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Holding } from '../lib/types';

const CLASS_META: Record<Holding['assetClass'], { label: string; color: string }> = {
  mutual_fund: { label: 'Mutual funds', color: '#10B981' },
  equity: { label: 'Stocks', color: '#6366F1' },
  etf: { label: 'ETFs', color: '#06B6D4' },
  gold: { label: 'Gold', color: '#F59E0B' },
  bond: { label: 'Bonds', color: '#8B5CF6' },
  nps: { label: 'NPS', color: '#EC4899' },
  deposit: { label: 'Deposits', color: '#64748B' }
};

export function Investments() {
  const data = useStore(s => s.data);
  const refresh = useStore(s => s.refreshPrices);
  const update = useStore(s => s.update);
  const [view, setView] = useState<'class' | 'platform'>('class');
  const [open, setOpen] = useState<Holding | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = section('investments');
  const h = data.holdings;
  useEffect(() => {
    // Auto-refresh prices once per session when they are older than a day.
    const newest = h.map(x => x.pricedAt ?? '').sort().pop() ?? '';
    if (!autoRefreshed && h.length && data.settings.relayUrl && (!newest || Date.now() - new Date(newest).getTime() > 30 * 3600e3)) {
      autoRefreshed = true;
      refresh();
    }
  }, [h.length]); // eslint-disable-line
  const lockedCount = data.pending.filter(p => p.locked).length;
  const reviewCount = data.pending.filter(p => p.entity.type === 'holding').length;
  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const rs = await useStore.getState().ingestFiles(files);
    setBusy(false);
    const found = rs.reduce((n, r) => n + r.items.filter(i => i.entity.type === 'holding').length, 0);
    const locked = rs.reduce((n, r) => n + (r.lockedPdf?.length ?? 0), 0);
    useStore.getState().toast(found ? `${found} holding${found > 1 ? 's' : ''} found — confirm them in Review` : locked ? 'The PDF is locked — enter its password in Review' : 'No holdings found in that file', found ? 'ok' : 'warn');
    if (found || locked) useStore.getState().go({ name: 'inbox' });
  };

  const totals = useMemo(() => {
    const value = h.reduce((s, x) => s + holdingValue(x), 0);
    const known = h.filter(x => !x.costUnknown);
    const invested = known.reduce((s, x) => s + x.invested, 0);
    const knownValue = known.reduce((s, x) => s + holdingValue(x), 0);
    return { value, invested, gain: knownValue - invested, xirr: portfolioXirr(known), partial: known.length < h.length };
  }, [h]);

  const groups = useMemo(() => {
    const m = new Map<string, { label: string; color: string; value: number; items: Holding[] }>();
    const palette = ['#10B981', '#6366F1', '#F59E0B', '#06B6D4', '#EC4899', '#8B5CF6', '#64748B'];
    for (const x of h) {
      const key = view === 'class' ? x.assetClass : x.platform ?? 'Other';
      const label = view === 'class' ? CLASS_META[x.assetClass].label : key;
      const g = m.get(key) ?? { label, color: view === 'class' ? CLASS_META[x.assetClass].color : palette[m.size % palette.length], value: 0, items: [] };
      g.value += holdingValue(x);
      g.items.push(x);
      m.set(key, g);
    }
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [h, view]);

  const history = data.history ?? [];
  const lastPriced = h.map(x => x.pricedAt).filter(Boolean).sort().pop();

  return (
    <Screen title="Investments" subtitle="Mutual funds, stocks and gold in one place" accent={meta} back={false}
      actions={<button onClick={async () => { setBusy(true); await refresh(); setBusy(false); }} className="pressable grid h-9 w-9 place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-900/5" aria-label="Refresh prices"><RefreshCw size={16} className={clsx(busy && 'spin')} /></button>}>
      <input ref={fileRef} type="file" multiple accept="application/pdf,.pdf,.eml" className="hidden" onChange={e => importFiles([...(e.target.files ?? [])])} />
      {(lockedCount > 0 || reviewCount > 0) && (
        <Card onClick={() => useStore.getState().go({ name: 'inbox' })} className="flex items-center gap-3 p-4">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-slate-900 text-white"><Lock size={17} /></div>
          <div className="flex-1 text-[13px]"><b>{reviewCount ? `${reviewCount} holding${reviewCount > 1 ? 's' : ''} to confirm` : ''}{reviewCount && lockedCount ? ' · ' : ''}{lockedCount ? `${lockedCount} locked statement${lockedCount > 1 ? 's' : ''}` : ''}</b><div className="text-[12px] text-slate-500">Open Review to finish importing</div></div>
          <ChevronRight size={18} className="text-slate-300" />
        </Card>
      )}
      {h.length === 0 ? (
        <Empty icon={<TrendingUp size={26} />} title="No investments yet" body="Import a Consolidated Account Statement (CAS) PDF from CAMS, KFintech, NSDL or CDSL, or a broker holdings statement. Locked PDFs are fine. Everything is read on this phone."
          action={<Button onClick={() => fileRef.current?.click()} disabled={busy}><FileUp size={16} /> {busy ? 'Reading…' : 'Import statement PDF'}</Button>} />
      ) : (
        <>
          <div className="rise overflow-hidden rounded-[26px] p-5 text-white shadow-[0_24px_48px_-24px_rgba(5,150,105,.7)]" style={{ background: 'radial-gradient(120% 140% at 0% 0%,#34D399 0%,transparent 55%),radial-gradient(120% 140% at 100% 100%,#0EA5E9 0%,transparent 55%),#059669' }}>
            <div className="text-[12.5px] font-medium text-white/80">Current value</div>
            <div className="num text-[36px] leading-tight font-bold">{inr(totals.value)}</div>
            <div className="mt-1 flex items-center gap-2 text-[13px] font-semibold">
              <span className="rounded-full bg-white/20 px-2 py-0.5">{totals.gain >= 0 ? '+' : ''}{inr(totals.gain)}</span>
              <span className="text-white/85">{pct(totals.invested ? totals.gain / totals.invested : 0)} overall{totals.partial ? ' (where cost is known)' : ''}</span>
            </div>
            {history.length > 1 && (
              <div className="mt-4 -mb-1"><Sparkline points={history.map(x => x.value)} color="#fff" width={300} height={56} /></div>
            )}
            <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-2xl p-2.5" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">Invested</div><div className="num text-[14px] font-bold">{inr(totals.invested, { compact: true })}</div></div>
              <div className="rounded-2xl p-2.5" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">XIRR</div><div className="num text-[14px] font-bold">{totals.xirr != null ? pct(totals.xirr) : '—'}</div></div>
              <div className="rounded-2xl p-2.5" style={{ background: 'rgba(255,255,255,.14)' }}><div className="text-white/70">Prices as of</div><div className="text-[14px] font-bold">{shortDate(lastPriced)}</div></div>
            </div>
          </div>

          <Card className="p-5">
            <Segmented value={view} onChange={setView} options={[{ value: 'class', label: 'By type' }, { value: 'platform', label: 'By AMC / broker' }]} />
            <div className="mt-5 flex items-center gap-5">
              <Donut parts={groups.map(g => ({ value: g.value, color: g.color }))} size={124} stroke={15}
                center={<div><div className="text-[10px] font-semibold text-slate-400 uppercase">Holdings</div><div className="text-[22px] font-bold">{h.length}</div></div>} />
              <div className="flex-1 space-y-2">
                {groups.map(g => (
                  <div key={g.label} className="flex items-center gap-2 text-[12.5px]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: g.color }} />
                    <span className="flex-1 truncate text-slate-600">{g.label}</span>
                    <span className="num font-semibold">{Math.round((g.value / (totals.value || 1)) * 100)}%</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {groups.map(g => (
            <div key={g.label}>
              <SectionTitle action={<span className="num text-[12.5px] font-semibold text-slate-500">{inr(g.value, { compact: true })}</span>}>{g.label}</SectionTitle>
              <div className="card mt-1.5 overflow-hidden">
                {g.items.map((x, i) => {
                  const v = holdingValue(x);
                  const gain = v - x.invested;
                  return (
                    <div key={x.id} onClick={() => setOpen(x)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3 active:bg-slate-50', i && 'border-t border-slate-100')}>
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[12px] font-bold text-white" style={{ background: CLASS_META[x.assetClass].color }}>
                        {(x.symbol ?? x.name).slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-semibold">{x.name}</div>
                        <div className="flex gap-2 truncate text-[11.5px] text-slate-500">
                          <span className="num">{x.units.toLocaleString('en-IN', { maximumFractionDigits: 3 })} units</span>
                          <SourceChip source={x.source} />
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="num text-[14px] font-bold">{inr(v)}</div>
                        {x.costUnknown ? <div className="text-[11px] text-slate-400">cost n/a</div> : <div className={clsx('num text-[11.5px] font-semibold', gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{pct(x.invested ? gain / x.invested : 0)}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="flex gap-2 rounded-2xl bg-slate-100/70 p-3.5 text-[11.5px] leading-relaxed text-slate-500">
            <Info size={15} className="mt-0.5 shrink-0" />
            <span>Information only, not investment advice. Fund prices (NAV) come from AMFI’s public file and stock prices from end-of-day exchange data. Your phone downloads the full price list and finds your holdings itself, so no server learns what you own.</span>
          </div>
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.name}
          rows={[
            ['Current value', inr(holdingValue(open))], ['Invested', open.costUnknown ? 'Not in statement' : inr(open.invested)],
            ['Gain', open.costUnknown ? '—' : `${inr(holdingValue(open) - open.invested)} (${pct(open.invested ? (holdingValue(open) - open.invested) / open.invested : 0)})`],
            ['Units as of', shortDate(open.asOf)], ['Folio', open.folio], ['Transactions', open.transactions?.length ? String(open.transactions.length) : undefined],
            ['Units', open.units.toLocaleString('en-IN', { maximumFractionDigits: 4 })], ['Latest price', open.price != null ? inr(open.price, { decimals: 2 }) : '—'],
            ['Priced on', shortDate(open.pricedAt)], ['ISIN', open.isin], ['Held with', open.platform]
          ]}
          source={open.source}
          onDelete={() => update(d => { d.holdings = d.holdings.filter(x => x.id !== open.id); })}
        />
      )}
      {h.length > 0 && <Button full variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}><FileUp size={16} /> {busy ? 'Reading…' : 'Import another statement'}</Button>}
      <p className="px-2 text-center text-[11.5px] text-slate-400">Tip: ask for a CAS at camsonline.com (Mailback) or NSDL/CDSL e-CAS. It arrives by email and comes straight here if that inbox is linked.</p>
    </Screen>
  );
}
