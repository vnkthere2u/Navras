import { useState } from 'react';
import clsx from 'clsx';
import { ReceiptText, Repeat, CheckCircle2, ExternalLink, Zap, Shield, Landmark, Home, GraduationCap, FileText } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { inr, daysUntil, relDay, shortDate } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Empty, Button, SourceChip, Segmented, dueTone } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Bill, Subscription } from '../lib/types';

const BILL_ICON = { utility: Zap, insurance: Shield, loan: Landmark, rent: Home, tax: FileText, education: GraduationCap, other: ReceiptText };

export function Bills() {
  const bills = useStore(s => s.data.bills);
  const update = useStore(s => s.update);
  const [tab, setTab] = useState<'due' | 'paid'>('due');
  const [open, setOpen] = useState<Bill | null>(null);
  const meta = section('bills');
  const due = bills.filter(b => !b.paid).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const paid = bills.filter(b => b.paid);
  const list = tab === 'due' ? due : paid;
  const totalDue = due.reduce((s, b) => s + (b.amount ?? 0), 0);
  const overdue = due.filter(b => (daysUntil(b.dueDate) ?? 1) < 0).length;

  return (
    <Screen title="Bills" subtitle="Utilities, EMIs, premiums and rent" accent={meta}>
      {bills.length === 0 ? (
        <Empty icon={<ReceiptText size={26} />} title="No bills yet" body="Electricity, broadband, insurance and loan emails from any company will appear here." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Card className="p-4"><div className="text-[12px] font-semibold text-slate-500">To pay</div><div className="num text-[24px] font-bold">{inr(totalDue)}</div><div className="text-[11.5px] text-slate-400">{due.length} bills</div></Card>
            <Card className="p-4"><div className="text-[12px] font-semibold text-slate-500">Overdue</div><div className={clsx('num text-[24px] font-bold', overdue ? 'text-red-600' : 'text-emerald-600')}>{overdue}</div><div className="text-[11.5px] text-slate-400">{overdue ? 'need attention' : 'all on time'}</div></Card>
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'due', label: `Due (${due.length})` }, { value: 'paid', label: `Paid (${paid.length})` }]} />
          <div className="card overflow-hidden">
            {list.length === 0 && <div className="p-6 text-center text-[13px] text-slate-400">Nothing here</div>}
            {list.map((b, i) => {
              const Icon = BILL_ICON[b.category];
              const d = daysUntil(b.dueDate);
              return (
                <div key={b.id} onClick={() => setOpen(b)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3.5 active:bg-slate-50', i && 'border-t border-slate-100')}>
                  <div className="grid h-10 w-10 place-items-center rounded-2xl" style={{ background: meta.soft, color: meta.color }}><Icon size={18} /></div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold">{b.payee}</div>
                    <div className="flex items-center gap-2 text-[12px] text-slate-500"><span className="capitalize">{b.category}</span>{b.recurring && b.recurring !== 'none' && <span>· {b.recurring}</span>}<SourceChip source={b.source} /></div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[14.5px] font-bold">{inr(b.amount)}</div>
                    {b.paid ? <Pill tone="green">Paid</Pill> : <Pill tone={dueTone(d) as any}>{d! < 0 ? 'Overdue' : relDay(b.dueDate)}</Pill>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.payee}
          rows={[['Amount', inr(open.amount)], ['Due date', shortDate(open.dueDate)], ['Category', <span className="capitalize">{open.category}</span>], ['Repeats', open.recurring], ['Reference', open.reference]]}
          source={open.source}
          actions={<Button full variant={open.paid ? 'secondary' : 'primary'} onClick={() => { update(d => { const b = d.bills.find(x => x.id === open.id)!; b.paid = !b.paid; }); setOpen(null); }}><CheckCircle2 size={17} /> {open.paid ? 'Mark as unpaid' : 'Mark as paid'}</Button>}
          onDelete={() => update(d => { d.bills = d.bills.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}

const STORE_LINK: Record<string, string> = {
  google_play: 'https://play.google.com/store/account/subscriptions',
  app_store: 'https://apps.apple.com/account/subscriptions'
};
const monthly = (s: Subscription) => (s.amount ?? 0) * { weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 }[s.cycle];

export function Subscriptions() {
  const subs = useStore(s => s.data.subscriptions);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Subscription | null>(null);
  const meta = section('subscriptions');
  const active = subs.filter(s => s.active).sort((a, b) => (a.renewsOn ?? '9').localeCompare(b.renewsOn ?? '9'));
  const inactive = subs.filter(s => !s.active);
  const perMonth = active.reduce((s, x) => s + monthly(x), 0);

  return (
    <Screen title="Subscriptions" subtitle="Everything that renews automatically" accent={meta}>
      {subs.length === 0 ? (
        <Empty icon={<Repeat size={26} />} title="No subscriptions yet" body="Receipts from Google Play, the App Store, streaming apps and software services are picked up automatically." />
      ) : (
        <>
          <div className="rise overflow-hidden rounded-[26px] p-5 text-white" style={{ background: 'radial-gradient(120% 140% at 100% 0%,#C084FC 0%,transparent 55%),#7C3AED' }}>
            <div className="text-[12.5px] text-white/80">You spend</div>
            <div className="num text-[34px] leading-tight font-bold">{inr(perMonth)}<span className="text-[15px] font-semibold text-white/70"> / month</span></div>
            <div className="text-[13px] text-white/80">{inr(perMonth * 12)} a year across {active.length} active subscriptions</div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-white/20">
              {active.map((s, i) => <div key={s.id} style={{ width: `${(monthly(s) / (perMonth || 1)) * 100}%`, background: `rgba(255,255,255,${0.95 - i * 0.12})` }} />)}
            </div>
          </div>
          <SectionTitle>Renewing next</SectionTitle>
          <div className="card overflow-hidden">
            {active.map((s, i) => {
              const d = daysUntil(s.renewsOn);
              return (
                <div key={s.id} onClick={() => setOpen(s)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3.5 active:bg-slate-50', i && 'border-t border-slate-100')}>
                  <div className="grid h-10 w-10 place-items-center rounded-2xl text-[15px] font-bold text-white" style={{ background: `hsl(${[...s.merchant].reduce((a, c) => a + c.charCodeAt(0), 0) % 360} 70% 55%)` }}>{s.merchant[0]}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold">{s.merchant}</div>
                    <div className="flex items-center gap-2 text-[12px] text-slate-500">
                      <span>{s.plan ?? s.cycle}</span>
                      {s.store !== 'direct' && <Pill tone="slate">{s.store === 'google_play' ? 'Play Store' : 'App Store'}</Pill>}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="num text-[14.5px] font-bold">{inr(s.amount)}</div>
                    <div className={clsx('text-[11.5px] font-semibold', d != null && d <= 3 ? 'text-violet-600' : 'text-slate-400')}>{relDay(s.renewsOn)}</div>
                  </div>
                </div>
              );
            })}
          </div>
          {inactive.length > 0 && (<><SectionTitle>Cancelled / expired</SectionTitle><div className="card overflow-hidden opacity-70">{inactive.map(s => <div key={s.id} className="px-4 py-3 text-[14px]">{s.merchant}</div>)}</div></>)}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.merchant}
          rows={[['Amount', inr(open.amount)], ['Billing', open.cycle], ['Plan', open.plan], ['Last charged', shortDate(open.lastCharged)], ['Renews on', shortDate(open.renewsOn)], ['Per year', inr(monthly(open) * 12)], ['Billed via', open.store === 'google_play' ? 'Google Play' : open.store === 'app_store' ? 'App Store' : 'Direct']]}
          source={open.source}
          actions={<>
            {open.store && STORE_LINK[open.store] && <Button full variant="secondary" onClick={() => window.open(STORE_LINK[open.store!], '_blank')}><ExternalLink size={16} /> Manage in {open.store === 'google_play' ? 'Play Store' : 'App Store'}</Button>}
            <Button full variant="ghost" onClick={() => { update(d => { const s = d.subscriptions.find(x => x.id === open.id)!; s.active = !s.active; }); setOpen(null); }}>{open.active ? 'I’ve cancelled this' : 'Mark as active'}</Button>
          </>}
          onDelete={() => update(d => { d.subscriptions = d.subscriptions.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
