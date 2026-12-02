import { useState } from 'react';
import clsx from 'clsx';
import { ReceiptText, Repeat, CheckCircle2, ExternalLink, Zap, Shield, Landmark, Home, GraduationCap, FileText, CalendarCheck2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { daysUntil, relDay, shortDate, todayIso, longDate } from '../lib/format';
import { fmtMoney, toINR } from '../lib/money';
import { Screen, Card, Pill, SectionTitle, Empty, Button, SourceChip, Segmented, dueTone } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Bill, Subscription } from '../lib/types';

const BILL_ICON = { utility: Zap, insurance: Shield, loan: Landmark, rent: Home, tax: FileText, education: GraduationCap, other: ReceiptText };

export function Bills() {
  const bills = useStore(s => s.data.bills);
  const fx = useStore(s => s.data.fx);
  const update = useStore(s => s.update);
  const [tab, setTab] = useState<'due' | 'paid'>('due');
  const [open, setOpen] = useState<Bill | null>(null);
  const meta = section('bills');
  const due = bills.filter(b => !b.paid).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const paid = bills.filter(b => b.paid);
  const list = tab === 'due' ? due : paid;
  const totalDue = due.reduce((s, b) => s + toINR(b.amount, b.currency, fx), 0);
  const overdue = due.filter(b => (daysUntil(b.dueDate) ?? 1) < 0).length;
  const noDate = due.filter(b => !b.dueDate).length;

  return (
    <Screen title="Bills" subtitle="Utilities, EMIs, premiums and rent" accent={meta}>
      {bills.length === 0 ? (
        <Empty icon={<ReceiptText size={26} />} title="No bills yet" body="Electricity, broadband, insurance and loan emails from any company will appear here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-4"><div className="text-[12px] font-semibold text-slate-500">To pay (in ₹)</div><div className="num text-[24px] font-bold">{fmtMoney(totalDue)}</div><div className="text-[11.5px] text-slate-400">{due.length} bills</div></Card>
            <Card className="p-4"><div className="text-[12px] font-semibold text-slate-500">Overdue</div><div className={clsx('num text-[24px] font-bold', overdue ? 'text-red-600' : 'text-emerald-600')}>{overdue}</div><div className="text-[11.5px] text-slate-400">{noDate ? `${noDate} without a due date` : overdue ? 'need attention' : 'all on time'}</div></Card>
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'due', label: `Due (${due.length})` }, { value: 'paid', label: `Paid (${paid.length})` }]} />
          <div className="card overflow-hidden">
            {list.length === 0 && <div className="p-6 text-center text-[13px] text-slate-400">Nothing here</div>}
            {list.map((b, i) => {
              const Icon = BILL_ICON[b.category];
              const d = daysUntil(b.dueDate);
              return (
                <div key={b.id} onClick={() => setOpen(b)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3.5 active:bg-slate-50', i && 'border-t border-slate-100')}>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl" style={{ background: meta.soft, color: meta.color }}><Icon size={18} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold">{b.payee}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-500"><span className="capitalize">{b.category}</span><SourceChip source={b.source} /></div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num text-[14.5px] font-bold">{fmtMoney(b.amount, b.currency)}</div>
                    {b.paid ? <Pill tone="green">Paid</Pill> : b.dueDate ? <Pill tone={dueTone(d) as any}>{d! < 0 ? 'Overdue' : relDay(b.dueDate)}</Pill> : <Pill tone="amber">No due date</Pill>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.payee}
          rows={[
            ['Amount', fmtMoney(open.amount, open.currency)],
            ['In ₹', open.currency && open.currency !== 'INR' ? `≈ ${fmtMoney(toINR(open.amount, open.currency, fx))}` : undefined],
            ['Due date', open.dueDate ? longDate(open.dueDate) : 'Not found in the email'], ['Category', <span className="capitalize">{open.category}</span>], ['Repeats', open.recurring], ['Reference', open.reference]
          ]}
          source={open.source}
          move={{ type: 'bill', id: open.id, current: 'bills' }}
          actions={<>
            <DueDateEditor value={open.dueDate} onSave={v => { update(d => { d.bills.find(x => x.id === open.id)!.dueDate = v; }); setOpen(null); }} />
            <Button full variant={open.paid ? 'secondary' : 'primary'} onClick={() => { update(d => { const b = d.bills.find(x => x.id === open.id)!; b.paid = !b.paid; }); setOpen(null); }}><CheckCircle2 size={17} /> {open.paid ? 'Mark as unpaid' : 'Mark as paid'}</Button>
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
const PER_MONTH = { weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 };
const until = (s: Subscription) => s.validTill ?? s.renewsOn;

export function Subscriptions() {
  const subs = useStore(s => s.data.subscriptions);
  const fx = useStore(s => s.data.fx);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Subscription | null>(null);
  const meta = section('subscriptions');
  const t = todayIso();
  const isLive = (s: Subscription) => s.active && (!until(s) || until(s)! >= t);
  const live = subs.filter(isLive).sort((a, b) => (until(a) ?? '9').localeCompare(until(b) ?? '9'));
  const ended = subs.filter(s => !isLive(s));
  const monthlyINR = (s: Subscription) => toINR(s.amount, s.currency, fx) * PER_MONTH[s.cycle];
  const perMonth = live.reduce((s, x) => s + monthlyINR(x), 0);
  const unknownValidity = live.filter(s => !until(s)).length;

  return (
    <Screen title="Subscriptions" subtitle="What’s active right now, and until when" accent={meta}>
      {subs.length === 0 ? (
        <Empty icon={<Repeat size={26} />} title="No subscriptions yet" body="Receipts from Google Play, the App Store, streaming apps and software services are picked up automatically." />
      ) : (
        <>
          <div className="rise overflow-hidden rounded-[26px] p-5 text-white" style={{ background: 'radial-gradient(120% 140% at 100% 0%,#C084FC 0%,transparent 55%),#7C3AED' }}>
            <div className="flex items-end justify-between">
              <div>
                <div className="text-[12.5px] text-white/80">Active now</div>
                <div className="num text-[40px] leading-none font-bold">{live.length}</div>
              </div>
              <div className="text-right">
                <div className="text-[12.5px] text-white/80">Spend (in ₹)</div>
                <div className="num text-[22px] font-bold">{fmtMoney(perMonth)}<span className="text-[13px] font-semibold text-white/70"> /mo</span></div>
                <div className="num text-[12px] text-white/75">{fmtMoney(perMonth * 12)} a year</div>
              </div>
            </div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-white/20">
              {live.map((s, i) => <div key={s.id} style={{ width: `${(monthlyINR(s) / (perMonth || 1)) * 100}%`, background: `rgba(255,255,255,${Math.max(0.25, 0.95 - i * 0.1)})` }} />)}
            </div>
          </div>

          <SectionTitle>Active now · sorted by valid-till</SectionTitle>
          <div className="card overflow-hidden">
            {live.map((s, i) => {
              const d = daysUntil(until(s));
              return (
                <div key={s.id} onClick={() => setOpen(s)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3.5 active:bg-slate-50', i && 'border-t border-slate-100')}>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl text-[15px] font-bold text-white" style={{ background: `hsl(${[...s.merchant].reduce((a, c) => a + c.charCodeAt(0), 0) % 360} 62% 52%)` }}>{s.merchant[0]}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold">{s.merchant}</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-500">
                      <span>{fmtMoney(s.amount, s.currency)} / {s.cycle === 'unknown' ? 'period' : s.cycle.replace('ly', '')}</span>
                      {s.store !== 'direct' && <Pill tone="slate">{s.store === 'google_play' ? 'Play Store' : 'App Store'}</Pill>}
                      <SourceChip source={s.source} />
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[10.5px] font-semibold tracking-wide text-slate-400 uppercase">Valid till</div>
                    <div className={clsx('text-[13px] font-bold', d != null && d <= 3 ? 'text-violet-600' : 'text-slate-800')}>{until(s) ? shortDate(until(s)) : '—'}</div>
                    {s.validEstimated && <div className="text-[10px] font-semibold text-amber-600">estimated</div>}
                  </div>
                </div>
              );
            })}
            {live.length === 0 && <div className="p-5 text-center text-[13px] text-slate-400">Nothing active</div>}
          </div>
          {unknownValidity > 0 && <p className="px-2 text-[11.5px] text-slate-400">{unknownValidity} subscription{unknownValidity > 1 ? 's have' : ' has'} no end date in its emails. Tap it to add one.</p>}
          {ended.length > 0 && (<>
            <SectionTitle>Expired or cancelled</SectionTitle>
            <div className="card overflow-hidden">{ended.map((s, i) => (
              <div key={s.id} onClick={() => setOpen(s)} className={clsx('flex cursor-pointer items-center justify-between px-4 py-3 text-[14px] text-slate-500', i && 'border-t border-slate-100')}>
                <span>{s.merchant}</span><span className="text-[12px]">{until(s) ? `ended ${shortDate(until(s))}` : 'cancelled'}</span>
              </div>
            ))}</div>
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
            ['Price', `${fmtMoney(open.amount, open.currency)} / ${open.cycle}`],
            ['In ₹ per year', fmtMoney(monthlyINR(open) * 12)],
            ['Plan', open.plan], ['Last charged', shortDate(open.lastCharged)],
            ['Auto-renew', open.autoRenew === false ? 'Off — will expire' : 'On'],
            ['Billed via', open.store === 'google_play' ? 'Google Play' : open.store === 'app_store' ? 'App Store' : 'Direct']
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
