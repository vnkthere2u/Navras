import { useState } from 'react';
import clsx from 'clsx';
import { Package, CheckCircle2, ExternalLink, Clock } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { relDay, shortDate, longDate, todayIso, daysUntil, timeOf } from '../lib/format';
import { fmtMoney } from '../lib/money';
import { STATUS_LABEL } from '../lib/ingest/orders';
import { Screen, Pill, Empty, Segmented, CopyButton, Button, StatTile, SectionTitle, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import { Amt, useApproxInr } from '../components/Amt';
import type { Order, OrderStatus } from '../lib/types';
import { takeFocus } from '../lib/search';

const STEPS: OrderStatus[] = ['ordered', 'shipped', 'out_for_delivery', 'delivered'];
const CLOSED: OrderStatus[] = ['delivered', 'cancelled', 'returned', 'refunded'];
export const isActive = (o: Order) => !CLOSED.includes(o.status);
export const arrivingToday = (o: Order, t = todayIso()) => isActive(o) && (o.status === 'out_for_delivery' && o.statusAt.slice(0, 10) === t || o.expected === t);

export function Progress({ o }: { o: Order }) {
  if (['cancelled', 'returned', 'refunded'].includes(o.status)) return <Pill tone="slate">{STATUS_LABEL[o.status]}</Pill>;
  const idx = Math.max(0, STEPS.indexOf(o.status === 'delayed' ? 'shipped' : o.status));
  return (
    <div className="flex items-center gap-1">
      {STEPS.map((s, i) => (
        <div key={s} className="flex flex-1 items-center gap-1">
          <div className={clsx('h-1.5 flex-1 rounded-full', i <= idx ? 'bg-[#191714]' : 'bg-[#191714]/10')} />
        </div>
      ))}
    </div>
  );
}

export function Orders() {
  const orders = useStore(s => s.data.orders) ?? [];
  const update = useStore(s => s.update);
  const [tab, setTab] = useState<'active' | 'done'>('active');
  const [open, setOpen] = useState<Order | null>(() => takeFocus(useStore.getState().data.orders ?? []));
  const meta = section('orders');
  const approx = useApproxInr();
  const t = todayIso();
  const active = orders.filter(isActive).sort((a, b) => (a.expected ?? '9').localeCompare(b.expected ?? '9'));
  const done = orders.filter(o => !isActive(o)).sort((a, b) => b.statusAt.localeCompare(a.statusAt)).slice(0, 60);
  const today = active.filter(o => arrivingToday(o, t));
  const list = tab === 'active' ? active : done;

  return (
    <Screen lead="Parcels and" title="deliveries" accent={meta}>
      {orders.length === 0 ? (
        <Empty icon={<Package size={26} />} title="No orders yet" body="Order, shipping and delivery emails from any store, food app or courier show up here with live status. Anything arriving today also shows on your home screen." />
      ) : (
        <>
          <div className="grid grid-cols-[1.3fr_1fr] gap-2">
            <StatTile big label="Arriving today" value={today.length} sub={today[0] ? today[0].items.slice(0, 28) : 'nothing today'} bg={meta.pastel} art="parcel" />
            <StatTile big label="On the way" value={active.length} sub={`${done.filter(o => o.status === 'delivered' && (daysUntil(o.statusAt) ?? -99) >= -30).length} delivered in 30 days`} bg="#C9D9EE" />
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'active', label: `On the way (${active.length})` }, { value: 'done', label: 'Delivered & closed' }]} />
          <SectionTitle action={<span>Status</span>}>{tab === 'active' ? 'Arriving next' : 'Recently closed'}</SectionTitle>
          {list.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">Nothing here</div> : (
            <Ledger>
              {list.map(o => {
                const isToday = arrivingToday(o, t);
                return (
                  <div key={o.id} onClick={() => setOpen(o)} className="pressable cursor-pointer border-b border-[#DED5C7] pb-2.5 last:border-0 [&_.ledger-row]:border-0">
                    <LedgerRow name={o.items}
                      detail={<>{o.merchant}{o.amount ? ` · ${fmtMoney(o.amount, o.currency)}${approx(o.amount, o.currency) ? ` (${approx(o.amount, o.currency)})` : ''}` : ''}{isActive(o) && o.expected ? <> · <span className={isToday ? '!text-[#1F6B5C]' : undefined}>eta {relDay(o.expected).toLowerCase()}</span></> : ''}</>}
                      tag={o.source.sample ? <SampleTag /> : undefined}
                      amount={<span className={o.status === 'delivered' ? 'text-[#2F6B2A]' : o.status === 'delayed' || o.status === 'cancelled' ? 'text-[#B4441C]' : 'text-[#1F6B5C]'}>{isToday && o.status !== 'out_for_delivery' ? 'Today' : STATUS_LABEL[o.status]}</span>} />
                    {isActive(o) && <div className="-mt-1 pb-1"><Progress o={o} /></div>}
                  </div>
                );
              })}
            </Ledger>
          )}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.items}
          header={<div className="mb-4 rounded-2xl p-4" style={{ background: meta.soft }}>
            <div className="text-[12px] font-semibold text-slate-500">{open.merchant}</div>
            <div className="text-[19px] font-bold" style={{ color: meta.color }}>{STATUS_LABEL[open.status]}</div>
            {isActive(open) && open.expected && <div className="text-[13px] text-slate-600">Expected {longDate(open.expected)}</div>}
            <div className="mt-3 space-y-2">
              {open.history.map((h, i) => (
                <div key={i} className="flex items-center gap-2 text-[12.5px]"><Clock size={13} className="text-slate-400" /><b>{STATUS_LABEL[h.status]}</b><span className="text-slate-500">{shortDate(h.at)} {timeOf(h.at)}</span></div>
              ))}
            </div>
          </div>}
          rows={[['Order ID', open.orderId], ['Amount', open.amount ? <Amt inline amount={open.amount} currency={open.currency} /> : undefined], ['Courier', open.courier], ['Tracking no.', open.trackingNo]]}
          source={open.source}
          actions={<>
            {open.trackingNo && <div className="flex justify-center"><CopyButton text={open.trackingNo} label="Copy tracking number" /></div>}
            {open.trackUrl && <Button full variant="secondary" onClick={() => window.open(open.trackUrl, '_blank')}><ExternalLink size={16} /> Track on courier site</Button>}
            <div className="rounded-2xl border border-[#DED5C7] p-3">
              <div className="mb-2 text-[12px] font-semibold text-slate-500">Wrong status? Set it</div>
              <div className="flex flex-wrap gap-1.5">
                {(['ordered', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] as OrderStatus[]).map(st => (
                  <button key={st} onClick={() => { update(d => { const o = d.orders!.find(x => x.id === open.id)!; if (o.status === st) return; const at = new Date().toISOString(); o.status = st; o.statusAt = at; o.history = o.history.filter(h => h.note !== 'Fixed by you' || h.status === st); o.history.push({ status: st, at, note: 'Fixed by you' }); }); setOpen(null); }}
                    className={clsx('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold', open.status === st ? 'border-[#1F6B5C] bg-[#1F6B5C] text-white' : 'border-[#DED5C7] text-slate-600')}>{STATUS_LABEL[st]}</button>
                ))}
              </div>
            </div>
            {isActive(open) && <Button full onClick={() => { update(d => { const o = d.orders!.find(x => x.id === open.id)!; const at = new Date().toISOString(); o.status = 'delivered'; o.statusAt = at; o.history.push({ status: 'delivered', at, note: 'Marked by you' }); }); setOpen(null); }}><CheckCircle2 size={17} /> Mark as delivered</Button>}
          </>}
          onDelete={() => update(d => { d.orders = (d.orders ?? []).filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
