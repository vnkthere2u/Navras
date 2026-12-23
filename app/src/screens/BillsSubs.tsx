import { useState } from 'react';
import { ReceiptText, Repeat, CheckCircle2, ExternalLink, CalendarCheck2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { daysUntil, relDay, shortDate, todayIso, longDate, addDays } from '../lib/format';
import { billDues, SUB_PER_MONTH, subUntil, liveSubscription } from '../lib/dues';
import { fmtMoney, addTotal, type Totals } from '../lib/money';
import { Screen, SectionTitle, Empty, Button, Segmented, StatTile, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { Art } from '../components/Art';
import { DetailSheet } from '../components/Detail';
import { Amt, TotalAmt } from '../components/Amt';
import { ShareButton } from '../components/ShareButton';
import { billPackage } from '../lib/sharebuild';
import type { Bill, Subscription } from '../lib/types';
import { takeFocus } from '../lib/search';


export function Bills() {
  const bills = useStore(s => s.data.bills);
  const update = useStore(s => s.update);
  const [tab, setTab] = useState<'due' | 'paid'>('due');
  const [open, setOpen] = useState<Bill | null>(() => takeFocus(useStore.getState().data.bills));
  const meta = section('bills');
  const due = bills.filter(b => !b.paid).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  // Newest first, so the latest bill of each payee is on top.
  const paid = bills.filter(b => b.paid).sort((a, b) => (b.dueDate ?? b.createdAt.slice(0, 10)).localeCompare(a.dueDate ?? a.createdAt.slice(0, 10)));
  // Next cycles of paid repeating bills (no bill for them yet) — the same ones Today shows.
  const expected = billDues(bills, todayIso(), addDays(todayIso(), 31)).filter(x => x.expected);
  const list = tab === 'due' ? due : paid;
  const totalDue = due.reduce((t, b) => addTotal(t, b.amount, b.currency), {} as Totals);
  const overdue = due.filter(b => (daysUntil(b.dueDate) ?? 1) < 0).length;
  const noDate = due.filter(b => !b.dueDate).length;
  const month = todayIso().slice(0, 7);
  const paidThisMonth = paid.filter(b => (b.dueDate ?? b.createdAt).slice(0, 7) === month).reduce((t, b) => addTotal(t, b.amount, b.currency), {} as Totals);

  return (
    <Screen lead="Bills that need" title="paying soon" accent={meta}>
      {bills.length === 0 ? (
        <Empty icon={<ReceiptText size={26} />} title="No bills yet" body="Electricity, broadband, insurance and loan emails from any company will appear here." />
      ) : (
        <>
          <div className="grid grid-cols-[1.3fr_1fr] gap-2">
            <StatTile big label="To pay" value={<TotalAmt totals={totalDue} />} sub={`${due.length} bill${due.length === 1 ? '' : 's'}${overdue ? ` · ${overdue} overdue` : ''}`} bg={meta.pastel} />
            <StatTile big label={`Paid ${new Date().toLocaleDateString('en-IN', { month: 'short' })}`} value={<TotalAmt totals={paidThisMonth} compact />} sub={noDate ? `${noDate} need a date` : 'all on time'} bg="#CBE4DD" art="bulb" />
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'due', label: `Due (${due.length})` }, { value: 'paid', label: `Paid (${paid.length})` }]} />
          <SectionTitle action={<span>Amount</span>}>{tab === 'due' ? 'Due next' : 'Paid'}</SectionTitle>
          {list.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">Nothing here</div> : (
            <Ledger>
              {list.map(b => {
                const d = daysUntil(b.dueDate);
                return (
                  <LedgerRow key={b.id} onClick={() => setOpen(b)} name={b.payee}
                    detail={<>{b.category} · {b.paid ? `paid · ${b.dueDate ? `due ${shortDate(b.dueDate)}` : `received ${shortDate(b.createdAt.slice(0, 10))}`}` : b.dueDate ? (d! < 0 ? <span className="!text-[#B4441C]">overdue</span> : relDay(b.dueDate)) : <span className="!text-[#B4441C]">no due date</span>}</>}
                    tag={b.source.sample ? <SampleTag /> : undefined}
                    amount={<Amt amount={b.amount} currency={b.currency} />} amountClass={!b.paid && d != null && d < 0 ? 'text-[#B4441C]' : undefined} />
                );
              })}
            </Ledger>
          )}
          {tab === 'due' && expected.length > 0 && (
            <>
              <SectionTitle>Expected next</SectionTitle>
              <Ledger>
                {expected.map(x => (
                  <LedgerRow key={x.bill.id + x.date} onClick={() => setOpen(x.bill)} name={x.bill.payee}
                    detail={<>expected · {relDay(x.date)}{x.estimate ? ' · amount as last time' : ''}</>}
                    tag={x.bill.source.sample ? <SampleTag /> : undefined}
                    amount={<Amt amount={x.amount} currency={x.currency} />} amountClass="text-[#6E675D]" />
                ))}
              </Ledger>
            </>
          )}
          {noDate > 0 && tab === 'due' && (
            <div className="rise relative flex items-center gap-3 rounded-[24px] bg-[#F3D9A4] p-4">
              <Art name="bulb" size={42} />
              <div className="display text-[14.5px] font-semibold leading-snug">Tip: {noDate} bill{noDate > 1 ? 's have' : ' has'} no due date in the email. Tap it to add one.</div>
            </div>
          )}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.payee}
          rows={[
            ['Amount', <Amt inline amount={open.amount} currency={open.currency} />],
            ['Due date', open.dueDate ? longDate(open.dueDate) : 'Not found in the email'], ['Received', open.createdAt ? longDate(open.createdAt.slice(0, 10)) : undefined], ['Category', <span className="capitalize">{open.category}</span>], ['Repeats', open.recurring], ['Reference', open.reference]
          ]}
          source={open.source}
          move={{ type: 'bill', id: open.id, current: 'bills' }}
          actions={<>
            <ShareButton build={() => billPackage(open)} />
            <DueDateEditor value={open.dueDate} onSave={v => { update(d => { d.bills.find(x => x.id === open.id)!.dueDate = v; }); setOpen(null); }} />
            <Button full variant={open.paid ? 'secondary' : 'primary'} onClick={() => { update(d => { const b = d.bills.find(x => x.id === open.id)!; b.paid = !b.paid; b.paidBy = 'you'; }); setOpen(null); }}><CheckCircle2 size={17} /> {open.paid ? 'Mark as unpaid' : 'Mark as paid'}</Button>
          </>}
          onDelete={() => update(d => { d.bills = d.bills.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}

function DueDateEditor({ value, onSave, label = 'Due date' }: { value?: string; onSave: (v: string) => void; label?: string }) {
  const [v, setV] = useState(value ?? '');
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-slate-50 p-2 pl-3">
      <span className="shrink-0 text-[12.5px] font-semibold text-slate-500">{label}</span>
      <input type="date" className="field !py-2" value={v} onChange={e => setV(e.target.value)} />
      <button disabled={!v || v === value} onClick={() => onSave(v)} className="pressable h-10 shrink-0 rounded-xl bg-slate-900 px-3 text-[12.5px] font-semibold text-white disabled:opacity-30">Save</button>
    </div>
  );
}

const STORE_LINK: Record<string, string> = {
  google_play: 'https://play.google.com/store/account/subscriptions',
  app_store: 'https://apps.apple.com/account/subscriptions'
};
const PER_MONTH = SUB_PER_MONTH;
const until = subUntil;

export function Subscriptions() {
  const subs = useStore(s => s.data.subscriptions);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Subscription | null>(() => takeFocus(useStore.getState().data.subscriptions));
  const meta = section('subscriptions');
  const t = todayIso();
  const isLive = (s: Subscription) => liveSubscription(s, t);
  const live = subs.filter(isLive).sort((a, b) => (until(a) ?? '9').localeCompare(until(b) ?? '9'));
  const ended = subs.filter(s => !isLive(s));
  const perMonth = live.reduce((t, x) => addTotal(t, x.amount, x.currency, PER_MONTH[x.cycle]), {} as Totals);
  const perYear = Object.fromEntries(Object.entries(perMonth).map(([c, v]) => [c, v * 12])) as Totals;
  const unknownValidity = live.filter(s => !until(s)).length;

  return (
    <Screen lead="What’s active," title="and until when" accent={meta}>
      {subs.length === 0 ? (
        <Empty icon={<Repeat size={26} />} title="No subscriptions yet" body="Receipts from Google Play, the App Store, streaming apps and software services are picked up automatically." />
      ) : (
        <>
          <div className="grid grid-cols-[1fr_1.3fr] gap-2">
            <StatTile big label="Active now" value={live.length} sub={unknownValidity ? `${unknownValidity} without end date` : 'all with validity'} bg={meta.pastel} art="loop" />
            <StatTile big label="Spend" value={<TotalAmt totals={perMonth} sub={<span className="text-[18px]">/mo</span>} />} sub={<>{Object.entries(perYear).map(([c, v]) => fmtMoney(v, c)).join(' + ')} a year</>} bg="#F3D9A4" />
          </div>
          <SectionTitle action={<span>Price</span>}>Active · by valid-till</SectionTitle>
          <Ledger>
            {live.map(s => {
              const d = daysUntil(until(s));
              return (
                <LedgerRow key={s.id} onClick={() => setOpen(s)} name={s.merchant}
                  detail={<>{until(s) ? <span className={d != null && d <= 3 ? '!text-[#B4441C]' : undefined}>valid till {shortDate(until(s))}{s.validEstimated ? ' (est.)' : ''}</span> : <span className="!text-[#B4441C]">no end date</span>}{s.store !== 'direct' ? ` · ${s.store === 'google_play' ? 'Play Store' : 'App Store'}` : ''}</>}
                  tag={s.source.sample ? <SampleTag /> : undefined}
                  amount={<Amt amount={s.amount} currency={s.currency} suffix={<span className="text-[13px] text-[#6E675D]">/{s.cycle === 'yearly' ? 'yr' : s.cycle === 'quarterly' ? 'qtr' : s.cycle === 'weekly' ? 'wk' : 'mo'}</span>} />} />
              );
            })}
          </Ledger>
          {ended.length > 0 && (<>
            <SectionTitle>Expired or cancelled</SectionTitle>
            <Ledger>{ended.map(s => <LedgerRow key={s.id} onClick={() => setOpen(s)} name={<span className="text-[#6E675D]">{s.merchant}</span>} detail={until(s) ? `ended ${shortDate(until(s))}` : 'cancelled'} amount="—" />)}</Ledger>
          </>)}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.merchant}
          header={<div className="mb-4 flex items-center gap-3 rounded-2xl p-4" style={{ background: meta.soft }}>
            <CalendarCheck2 size={22} style={{ color: meta.color }} />
            <div><div className="text-[12px] font-semibold text-slate-500">Access valid till</div><div className="text-[17px] font-bold">{until(open) ? longDate(until(open)) : 'Not found in emails'}{open.validEstimated ? ' (estimated)' : ''}</div></div>
          </div>}
          rows={[
            ['Price', <Amt inline amount={open.amount} currency={open.currency} suffix={` / ${open.cycle}`} />],
            ['Per year', <Amt inline amount={(open.amount ?? 0) * PER_MONTH[open.cycle] * 12} currency={open.currency} />],
            ['Plan', open.plan], ['Last charged', shortDate(open.lastCharged)],
            ['Auto-renew', open.autoRenew === false ? 'Off — will expire' : 'On'],
            ['Billed via', open.store === 'google_play' ? 'Google Play' : open.store === 'app_store' ? 'App Store' : 'Direct'],
            ...(open.history ?? []).slice(0, 6).map((h, i): [string, React.ReactNode] => [i === 0 ? 'Earlier periods' : '', <span>{h.from ? `${shortDate(h.from)} – ` : 'till '}{shortDate(h.to)}{h.amount != null ? <> · <Amt inline amount={h.amount} currency={h.currency} /></> : null} · ended</span>])
          ]}
          source={open.source}
          move={{ type: 'subscription', id: open.id, current: 'subscriptions' }}
          actions={<>
            <DueDateEditor label="Valid till" value={until(open)} onSave={v => { update(d => { const s = d.subscriptions.find(x => x.id === open.id)!; s.validTill = v; s.renewsOn = v; s.validEstimated = false; }); setOpen(null); }} />
            {open.store && STORE_LINK[open.store] && <Button full variant="secondary" onClick={() => window.open(STORE_LINK[open.store!], '_blank')}><ExternalLink size={16} /> Manage in {open.store === 'google_play' ? 'Play Store' : 'App Store'}</Button>}
            <Button full variant="ghost" onClick={() => { update(d => { const s = d.subscriptions.find(x => x.id === open.id)!; s.active = !s.active; }); setOpen(null); }}>{open.active ? 'I’ve cancelled this' : 'Mark as active'}</Button>
          </>}
          onDelete={() => update(d => { d.subscriptions = d.subscriptions.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
