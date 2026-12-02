import { useState } from 'react';
import clsx from 'clsx';
import { Package, Truck, CheckCircle2, ExternalLink, UtensilsCrossed, ShoppingBasket, XCircle, Clock } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { relDay, shortDate, longDate, todayIso, daysUntil, timeOf } from '../lib/format';
import { fmtMoney } from '../lib/money';
import { STATUS_LABEL } from '../lib/ingest/orders';
import { Screen, Card, Pill, Empty, Segmented, SourceChip, CopyButton, Button } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Order, OrderStatus } from '../lib/types';

const STEPS: OrderStatus[] = ['ordered', 'shipped', 'out_for_delivery', 'delivered'];
const CLOSED: OrderStatus[] = ['delivered', 'cancelled', 'returned', 'refunded'];
export const isActive = (o: Order) => !CLOSED.includes(o.status);
export const arrivingToday = (o: Order, t = todayIso()) => isActive(o) && (o.status === 'out_for_delivery' && o.statusAt.slice(0, 10) === t || o.expected === t);

function KindIcon({ o, size = 18 }: { o: Order; size?: number }) {
  if (o.kind === 'food') return <UtensilsCrossed size={size} />;
  if (o.kind === 'grocery') return <ShoppingBasket size={size} />;
  if (o.status === 'cancelled') return <XCircle size={size} />;
  return o.status === 'shipped' || o.status === 'out_for_delivery' ? <Truck size={size} /> : <Package size={size} />;
}

export function Progress({ o }: { o: Order }) {
  if (['cancelled', 'returned', 'refunded'].includes(o.status)) return <Pill tone="slate">{STATUS_LABEL[o.status]}</Pill>;
  const idx = Math.max(0, STEPS.indexOf(o.status === 'delayed' ? 'shipped' : o.status));
  return (
    <div className="flex items-center gap-1">
      {STEPS.map((s, i) => (
        <div key={s} className="flex flex-1 items-center gap-1">
          <div className={clsx('h-1.5 flex-1 rounded-full', i <= idx ? 'bg-teal-500' : 'bg-slate-200')} />
        </div>
      ))}
    </div>
  );
}

export function Orders() {
  const orders = useStore(s => s.data.orders) ?? [];
  const update = useStore(s => s.update);
  const [tab, setTab] = useState<'active' | 'done'>('active');
  const [open, setOpen] = useState<Order | null>(null);
  const meta = section('orders');
  const t = todayIso();
  const active = orders.filter(isActive).sort((a, b) => (a.expected ?? '9').localeCompare(b.expected ?? '9'));
  const done = orders.filter(o => !isActive(o)).sort((a, b) => b.statusAt.localeCompare(a.statusAt)).slice(0, 60);
  const today = active.filter(o => arrivingToday(o, t));
  const list = tab === 'active' ? active : done;

  return (
    <Screen title="Orders" subtitle="Shopping, food and parcel deliveries" accent={meta}>
      {orders.length === 0 ? (
        <Empty icon={<Package size={26} />} title="No orders yet" body="Order, shipping and delivery emails from any store, food app or courier show up here with live status. Anything arriving today also shows on your home screen." />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2.5">
            <Card className="p-3.5"><div className="text-[11px] font-semibold text-slate-500">Arriving today</div><div className="num text-[24px] font-bold text-teal-600">{today.length}</div></Card>
            <Card className="p-3.5"><div className="text-[11px] font-semibold text-slate-500">On the way</div><div className="num text-[24px] font-bold">{active.length}</div></Card>
            <Card className="p-3.5"><div className="text-[11px] font-semibold text-slate-500">Delivered (30d)</div><div className="num text-[24px] font-bold">{done.filter(o => o.status === 'delivered' && (daysUntil(o.statusAt) ?? -99) >= -30).length}</div></Card>
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'active', label: `On the way (${active.length})` }, { value: 'done', label: 'Delivered & closed' }]} />
          <div className="space-y-3">
            {list.length === 0 && <Card className="p-5 text-center text-[13px] text-slate-400">Nothing here</Card>}
            {list.map(o => {
              const isToday = arrivingToday(o, t);
              return (
                <Card key={o.id} onClick={() => setOpen(o)} className={clsx('p-4', isToday && 'ring-2 ring-teal-400')}>
                  <div className="flex items-start gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl" style={{ background: meta.soft, color: meta.color }}><KindIcon o={o} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{o.items}</div>
                      <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500"><span>{o.merchant}</span>{o.amount ? <span>· {fmtMoney(o.amount, o.currency)}</span> : null}<SourceChip source={o.source} /></div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Pill tone={o.status === 'delivered' ? 'green' : o.status === 'delayed' ? 'amber' : isToday ? 'sky' : o.status === 'cancelled' ? 'slate' : 'indigo'}>{isToday && o.status !== 'out_for_delivery' ? 'Arriving today' : STATUS_LABEL[o.status]}</Pill>
                      {isActive(o) && o.expected && !isToday && <div className="mt-1 text-[11.5px] font-semibold text-slate-500">ETA {relDay(o.expected)}</div>}
                    </div>
                  </div>
                  {isActive(o) && <div className="mt-3"><Progress o={o} /></div>}
                </Card>
              );
            })}
          </div>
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
          rows={[['Order ID', open.orderId], ['Amount', open.amount ? fmtMoney(open.amount, open.currency) : undefined], ['Courier', open.courier], ['Tracking no.', open.trackingNo]]}
          source={open.source}
          actions={<>
            {open.trackingNo && <div className="flex justify-center"><CopyButton text={open.trackingNo} label="Copy tracking number" /></div>}
            {open.trackUrl && <Button full variant="secondary" onClick={() => window.open(open.trackUrl, '_blank')}><ExternalLink size={16} /> Track on courier site</Button>}
            {isActive(open) && <Button full onClick={() => { update(d => { const o = d.orders!.find(x => x.id === open.id)!; const at = new Date().toISOString(); o.status = 'delivered'; o.statusAt = at; o.history.push({ status: 'delivered', at, note: 'Marked by you' }); }); setOpen(null); }}><CheckCircle2 size={17} /> Mark as delivered</Button>}
          </>}
          onDelete={() => update(d => { d.orders = (d.orders ?? []).filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
