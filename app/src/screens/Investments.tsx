import { useEffect, useMemo, useRef, useState } from 'react';
import { TrendingUp, Info, FileUp, Lock, ChevronRight } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { inr, pct, shortDate, timeOf } from '../lib/format';
import { holdingValue, portfolioReturns, isoDay } from '../lib/market';
import { Screen, Card, Donut, SectionTitle, Empty, Button, Segmented, Sparkline, StatTile, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { fmtMoney } from '../lib/money';
import { DetailSheet } from '../components/Detail';
import type { Holding } from '../lib/types';

const CLASS_META: Record<Holding['assetClass'], { label: string; color: string }> = {
  mutual_fund: { label: 'Mutual funds', color: '#BEC5F4' },
  equity: { label: 'Stocks', color: '#EAD67F' },
  etf: { label: 'ETFs', color: '#CBE4DD' },
  gold: { label: 'Gold', color: '#F3D9A4' },
  bond: { label: 'Bonds', color: '#DCD6F7' },
  nps: { label: 'NPS', color: '#F2DED5' },
  deposit: { label: 'Deposits', color: '#D9E0C8' }
};

export function Investments() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const [view, setView] = useState<'class' | 'platform'>('class');
  const [open, setOpen] = useState<Holding | null>(null);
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
  const tone = (n?: number) => (n == null ? undefined : n >= 0 ? 'text-[#2F6B2A]' : 'text-[#B4441C]');
  const sign = (n: number) => (n >= 0 ? '+' : '−');
  const since = totals.since ? new Date(totals.since).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : undefined;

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
    <Screen lead="Your money," title="growing" accent={meta} back={false}>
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
            <StatTile big label="Current value" value={fmtMoney(totals.value, 'INR', { compact: true })} sub={`invested ${fmtMoney(totals.invested, 'INR', { compact: true })}`} bg={meta.pastel} art="plant" />
            <StatTile big label="Day’s change" value={totals.day ? <span className={tone(totals.day.change)}>{sign(totals.day.change)}{fmtMoney(Math.abs(totals.day.change), 'INR', { compact: true })}</span> : '—'}
              sub={totals.day ? <span className={tone(totals.day.change)}>{pct(totals.day.pct, 2)}{totals.day.count < h.length ? ` · ${totals.day.count} of ${h.length}` : ''}</span> : 'after the next close'} bg="#CBE4DD" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label={since ? `Overall · since ${since}` : 'Overall return'} value={<span className={tone(totals.gain)}>{sign(totals.gain)}{fmtMoney(Math.abs(totals.gain), 'INR', { compact: true })}</span>}
              sub={<span className={tone(totals.gain)}>{totals.gainPct != null ? pct(totals.gainPct) : '—'}{h.some(x => x.costUnknown) ? ' · excl. cost n/a' : ''}</span>} bg="#F3D9A4" />
            <StatTile label="Annualised" value={totals.annualised != null ? <span className={tone(totals.annualised)}>{pct(totals.annualised)}<span className="text-[14px]"> p.a.</span></span> : '—'} sub={totals.annualisedNote} bg="#DCD6F7" />
          </div>
          <div className="px-2 text-[12px] font-medium leading-snug text-[#6E675D]">
            Valued at closing prices of {totals.pricesOn ? shortDate(isoDay(totals.pricesOn)) : '—'}{data.prices?.at ? ` · checked ${shortDate(data.prices.at.slice(0, 10))}, ${timeOf(data.prices.at)}` : ''}. Updates once a day after the market closes.
          </div>
          {history.length > 1 && (
            <div className="rise rounded-[24px] bg-white p-4"><div className="kicker mb-2">Value over time</div><Sparkline points={history.map(x => x.value)} color="#191714" width={330} height={60} /></div>
          )}
          <div className="rise rounded-[26px] bg-white p-4">
            <Segmented value={view} onChange={setView} options={[{ value: 'class', label: 'By type' }, { value: 'platform', label: 'By AMC / broker' }]} />
            <div className="mt-4 flex items-center gap-5">
              <Donut parts={groups.map(g => ({ value: g.value, color: g.color }))} size={118} stroke={18}
                center={<div><div className="kicker">Holdings</div><div className="serif text-[26px] leading-none">{h.length}</div></div>} />
              <div className="flex-1 space-y-2">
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
          {groups.map(g => (
            <div key={g.label} className="space-y-1">
              <SectionTitle action={<span>{fmtMoney(g.value, 'INR', { compact: true })}</span>}>{g.label}</SectionTitle>
              <Ledger>
                {g.items.map(x => {
                  const v = holdingValue(x);
                  const gain = v - x.invested;
                  return (
                    <LedgerRow key={x.id} onClick={() => setOpen(x)} name={x.name}
                      detail={<>{x.units.toLocaleString('en-IN', { maximumFractionDigits: 3 })} units · {x.costUnknown ? 'cost n/a' : <span className={gain >= 0 ? '!text-[#2F6B2A]' : '!text-[#B4441C]'}>{pct(x.invested ? gain / x.invested : 0)}</span>}{x.platform ? ` · ${x.platform}` : ''}</>}
                      tag={x.source.sample ? <SampleTag /> : undefined}
                      amount={fmtMoney(v)} />
                  );
                })}
              </Ledger>
            </div>
          ))}
          <div className="flex gap-2 rounded-2xl bg-[#191714]/[.04] p-3.5 text-[11.5px] leading-relaxed text-[#6E675D]">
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
            ['Day’s change', open.prevPrice != null && open.price != null ? `${inr(open.units * (open.price - open.prevPrice))} (${pct((open.price - open.prevPrice) / open.prevPrice, 2)})` : '—'],
            ['Priced on', shortDate(isoDay(open.pricedAt))], ['ISIN', open.isin], ['Held with', open.platform]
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
