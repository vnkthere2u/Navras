import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { TrendingUp, Info, FileUp, Lock, ChevronRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { inr, pct, shortDate, timeOf } from '../lib/format';
import { holdingValue, portfolioReturns, isoDay, dayMove } from '../lib/market';
import { DayTotal, DayBreakdown, dayPeriod } from '../components/DayChange';
import { Screen, Card, Donut, Empty, Button, Segmented, Sparkline, StatTile, SampleTag } from '../components/ui';
import { fmtMoney } from '../lib/money';
import { DetailSheet } from '../components/Detail';
import { useApproxInr } from '../components/Amt';
import { DepositsPanel, LoansPanel } from './DepositsLoans';
import type { Holding } from '../lib/types';
import { takeFocus } from '../lib/search';

const CLASS_META: Record<Holding['assetClass'], { label: string; color: string }> = {
  mutual_fund: { label: 'Mutual funds', color: '#BEC5F4' },
  equity: { label: 'Stocks', color: '#EAD67F' },
  etf: { label: 'ETFs', color: '#CBE4DD' },
  gold: { label: 'Gold', color: '#F3D9A4' },
  bond: { label: 'Bonds', color: '#DCD6F7' },
  nps: { label: 'NPS', color: '#F2DED5' },
  deposit: { label: 'Deposits', color: '#D9E0C8' }
};

/** Gain/loss = (closing price − cost price) × units, aggregated; % = gain ÷ cost (cost price × units). */
function gl(items: Holding[]) {
  const known = items.filter(x => !x.costUnknown && x.invested > 0);
  const cost = known.reduce((s, x) => s + x.invested, 0);
  const gain = known.reduce((s, x) => s + holdingValue(x) - x.invested, 0);
  return { cost, gain, pct: cost ? gain / cost : undefined };
}
const toneOf = (n?: number) => (n == null ? undefined : n >= 0 ? 'text-[#2F6B2A]' : 'text-[#B4441C]');

function HoldingCard({ x, onOpen }: { x: Holding; onOpen: () => void }) {
  const v = holdingValue(x);
  const known = !x.costUnknown && x.invested > 0;
  const gain = v - x.invested;
  const cell = (k: string, val: string, cls?: string) => <div><div className="text-[11px] font-semibold text-[#6E675D]">{k}</div><div className={clsx('num text-[13.5px] font-bold', cls)}>{val}</div></div>;
  return (
    <button onClick={onOpen} className="pressable block w-full rounded-[20px] bg-white p-3.5 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)]">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[14.5px] font-bold leading-snug">{x.name}</div>
        {x.source.sample && <SampleTag />}
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-2">
        {cell('Units', x.units.toLocaleString('en-IN', { maximumFractionDigits: 3 }))}
        {cell('Cost price', known && x.units ? inr(x.invested / x.units, { decimals: 2 }) : '—')}
        {cell('Invested', known ? inr(x.invested) : '—')}
        {cell('Current price', x.price != null ? inr(x.price, { decimals: 2 }) : '—')}
        {cell('Current value', inr(v))}
        {cell('Gain / loss', known ? `${inr(gain)} · ${pct(gain / x.invested)}` : '—', known ? toneOf(gain) : undefined)}
      </div>
      {(() => {
        const m = dayMove(x);
        const day = (iso: string) => shortDate(iso);
        return (
          <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-[#EDE6DB] pt-2 text-[11.5px]">
            <span className="font-semibold text-[#6E675D]">Day’s change{m ? ` · ${day(m.on)} vs ${day(m.from)}` : ''}</span>
            <span className={clsx('num font-bold', m ? toneOf(m.change) : 'text-[#6E675D]')}>{m ? `${m.change >= 0 ? '+' : ''}${inr(m.change)} · ${pct(m.pct, 2)}` : 'needs two prices'}</span>
          </div>
        );
      })()}
    </button>
  );
}

export function Investments() {
  const data = useStore(s => s.data);
  const [tab, setTab] = useState<'holdings' | 'deposits' | 'loans'>(() => (sessionStorage.getItem('navras.investTab') as any) || 'holdings');
  const deps = data.deposits?.length ?? 0;
  const loans = data.loans?.length ?? 0;
  const update = useStore(s => s.update);
  const [view, setView] = useState<'class' | 'platform'>('class');
  const [open, setOpen] = useState<Holding | null>(() => takeFocus(useStore.getState().data.holdings));
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = section('investments');
  const h = data.holdings;
  // Prices refresh by themselves once a day after the market closes (no manual refresh).
  useEffect(() => { useStore.getState().dailyPrices().catch(() => {}); }, [h.length]);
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

  const totals = useMemo(() => portfolioReturns(h), [h]);
  const approx = useApproxInr();
  const tone = (n?: number) => (n == null ? undefined : n >= 0 ? 'text-[#2F6B2A]' : 'text-[#B4441C]');
  const sign = (n: number) => (n >= 0 ? '+' : '−');

  const groups = useMemo(() => {
    const m = new Map<string, { label: string; color: string; value: number; items: Holding[] }>();
    const palette = ['#BEC5F4', '#EAD67F', '#CBE4DD', '#F2DED5', '#DCD6F7', '#F3D9A4', '#D9E0C8'];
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

  return (
    <Screen lead="Your money," title="growing" accent={meta}>
      <Segmented value={tab} onChange={v => { setTab(v); sessionStorage.setItem('navras.investTab', v); }} options={[{ value: 'holdings', label: 'Holdings' }, { value: 'deposits', label: `Deposits${deps ? ` ${deps}` : ''}` }, { value: 'loans', label: `Loans${loans ? ` ${loans}` : ''}` }]} />
      {tab === 'deposits' ? <DepositsPanel /> : tab === 'loans' ? <LoansPanel /> : (<>
      <input ref={fileRef} type="file" multiple accept="application/pdf,.pdf,.eml,.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e => importFiles([...(e.target.files ?? [])])} />
      {(lockedCount > 0 || reviewCount > 0) && (
        <Card onClick={() => useStore.getState().go({ name: 'inbox' })} className="flex items-center gap-3 p-4">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-slate-900 text-white"><Lock size={17} /></div>
          <div className="flex-1 text-[13px]"><b>{reviewCount ? `${reviewCount} holding${reviewCount > 1 ? 's' : ''} to confirm` : ''}{reviewCount && lockedCount ? ' · ' : ''}{lockedCount ? `${lockedCount} locked statement${lockedCount > 1 ? 's' : ''}` : ''}</b><div className="text-[12px] text-slate-500">Open Review to finish importing</div></div>
          <ChevronRight size={18} className="text-slate-300" />
        </Card>
      )}
      {h.length === 0 ? (
        <Empty icon={<TrendingUp size={26} />} title="No investments yet" body="Import a CAS or transaction statement PDF (CAMS, KFintech, NSDL, CDSL or your distributor), or a broker holdings file in Excel or CSV (Zerodha, Groww, Upstox…). Locked PDFs are fine. Everything is read on this phone."
          action={<Button onClick={() => fileRef.current?.click()} disabled={busy}><FileUp size={16} /> {busy ? "Reading…" : "Import PDF, Excel or CSV"}</Button>} />
      ) : (
        <>
          <div className="grid grid-cols-[1.3fr_1fr] gap-2">
            <StatTile big label="Current value" value={fmtMoney(totals.value, 'INR', { compact: true })} sub={`cost ${fmtMoney(gl(h).cost, 'INR', { compact: true })}${approx(totals.value, 'INR') ? ` · value ${approx(totals.value, 'INR')}` : ''}`} bg={meta.pastel} art="plant" />
            <StatTile big label="Gain / loss" value={<span className={tone(gl(h).gain)}>{sign(gl(h).gain)}{fmtMoney(Math.abs(gl(h).gain), 'INR', { compact: true })}</span>}
              sub={<span className={tone(gl(h).gain)}>{gl(h).pct != null ? pct(gl(h).pct) : '—'} of cost{h.some(x => x.costUnknown) ? ' · excl. cost n/a' : ''}</span>} bg="#CBE4DD" />
          </div>
          <div className="rise rounded-[24px] bg-white p-4">
            <div className="flex items-baseline justify-between gap-3">
              <div className="kicker">Day’s change</div>
              <div className="serif num text-[22px] leading-tight"><DayTotal day={totals.day} /></div>
            </div>
            <div className="mb-2.5 text-right text-[11.5px] font-semibold text-[#6E675D]">{dayPeriod(totals.day)}</div>
            <DayBreakdown day={totals.day} />
          </div>
          <div className="px-2 text-[12px] font-medium leading-snug text-[#6E675D]">
            Valued at closing prices of {totals.pricesOn ? shortDate(isoDay(totals.pricesOn)) : '—'}{data.prices?.at ? ` · checked ${shortDate(data.prices.at.slice(0, 10))}, ${timeOf(data.prices.at)}` : ''}. Updates once a day after the market closes.
          </div>
          {history.length > 1 && (
            <div className="rise rounded-[24px] bg-white p-4">
              <div className="kicker mb-2">Value over time</div>
              <Sparkline points={history.map(x => x.value)} color="#191714" width={330} height={60} />
              <div className="mt-1.5 flex justify-between text-[11.5px] font-semibold text-[#6E675D]">
                <span>{shortDate(history[0].date)} · {fmtMoney(history[0].value, 'INR', { compact: true })}</span>
                <span className="text-right">{shortDate(history[history.length - 1].date)} · {fmtMoney(history[history.length - 1].value, 'INR', { compact: true })}</span>
              </div>
            </div>
          )}
          <div className="rise rounded-[26px] bg-white p-4">
            <Segmented value={view} onChange={setView} options={[{ value: 'class', label: 'By type' }, { value: 'platform', label: 'By AMC / broker' }]} />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-5">
              <Donut parts={groups.map(g => ({ value: g.value, color: g.color }))} size={118} stroke={18}
                center={<div><div className="kicker">Holdings</div><div className="serif text-[26px] leading-none">{h.length}</div></div>} />
              <div className="min-w-[150px] flex-1 space-y-2">
                {groups.map(g => (
                  <div key={g.label} className="flex items-center gap-2 text-[12.5px]">
                    <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-[#191714]/15" style={{ background: g.color }} />
                    <span className="flex-1 truncate">{g.label}</span>
                    <span className="serif num text-[16px]">{Math.round((g.value / (totals.value || 1)) * 100)}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {groups.map(g => {
            const t = gl(g.items);
            return (
              <div key={g.label} className="space-y-2">
                <div className="flex items-end justify-between px-1 pt-3">
                  <div><div className="display text-[19px] font-bold">{g.label}</div><div className="text-[12.5px] font-medium text-[#6E675D]">cost {fmtMoney(t.cost, 'INR', { compact: true })} · value {fmtMoney(g.value, 'INR', { compact: true })}</div></div>
                  <div className={clsx('text-right', tone(t.gain))}><div className="serif num text-[19px]">{sign(t.gain)}{fmtMoney(Math.abs(t.gain), 'INR', { compact: true })}</div><div className="text-[12px] font-bold">{t.pct != null ? pct(t.pct) : '—'}</div></div>
                </div>
                {g.items.map(x => <HoldingCard key={x.id} x={x} onOpen={() => setOpen(x)} />)}
              </div>
            );
          })}
          <div className="flex gap-2 rounded-2xl bg-[#191714]/[.04] p-3.5 text-[11.5px] leading-relaxed text-[#6E675D]">
            <Info size={15} className="mt-0.5 shrink-0" />
            <span>Information only, not investment advice. Fund prices (NAV) come from AMFI’s public file and stock prices from end-of-day exchange data. Your phone downloads the full price list and finds your holdings itself, so no server learns what you own.</span>
          </div>
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.name}
          rows={[
            ['Units', open.units.toLocaleString('en-IN', { maximumFractionDigits: 4 })],
            ['Cost price', open.costUnknown || !open.units ? '—' : inr(open.invested / open.units, { decimals: 2 })],
            ['Investment value', open.costUnknown ? '—' : inr(open.invested)],
            ['Current price', open.price != null ? inr(open.price, { decimals: 2 }) : '—'],
            ['Current value', inr(holdingValue(open))],
            ['Gain / loss', open.costUnknown ? '—' : <span className={tone(holdingValue(open) - open.invested)}>{inr(holdingValue(open) - open.invested)} ({pct(open.invested ? (holdingValue(open) - open.invested) / open.invested : 0)})</span>],
            ['Priced on', shortDate(isoDay(open.pricedAt))], ['ISIN', open.isin], ['Folio', open.folio]
          ]}
          onDelete={() => update(d => { d.holdings = d.holdings.filter(x => x.id !== open.id); })}
        />
      )}
      {h.length > 0 && <Button full variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}><FileUp size={16} /> {busy ? 'Reading…' : 'Import another statement'}</Button>}
      <p className="px-2 text-center text-[11.5px] text-slate-400">Tip: ask for a CAS at camsonline.com (Mailback) or NSDL/CDSL e-CAS. It arrives by email and comes straight here if that inbox is linked.</p>
      </>)}
    </Screen>
  );
}
