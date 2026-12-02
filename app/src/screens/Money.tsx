import { useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2, Wifi, CreditCard as CardIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { inr, daysUntil, relDay, shortDate } from '../lib/format';
import { fmtMoney, toINR } from '../lib/money';
import { Screen, Card, Ring, Pill, SectionTitle, Empty, Button, Bar, SourceChip, dueTone } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Card as CardT } from '../lib/types';

const ISSUER_GRADS = [
  'linear-gradient(135deg,#1E1B4B,#4338CA 60%,#6366F1)',
  'linear-gradient(135deg,#0F172A,#334155 60%,#64748B)',
  'linear-gradient(135deg,#064E3B,#047857 60%,#10B981)',
  'linear-gradient(135deg,#4C0519,#9F1239 60%,#F43F5E)',
  'linear-gradient(135deg,#0C4A6E,#0369A1 60%,#38BDF8)',
  'linear-gradient(135deg,#3B0764,#7E22CE 60%,#C084FC)'
];
const gradFor = (s: string) => ISSUER_GRADS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % ISSUER_GRADS.length];

export function Money() {
  const cards = useStore(s => s.data.cards);
  const fx = useStore(s => s.data.fx);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<CardT | null>(null);
  const meta = section('money');
  const unpaid = cards.filter(c => !c.paid);
  const outstanding = unpaid.reduce((s, c) => s + toINR(c.outstanding, c.currency, fx), 0);
  const minDue = unpaid.reduce((s, c) => s + toINR(c.minDue, c.currency, fx), 0);
  const limit = cards.reduce((s, c) => s + toINR(c.limit, c.currency, fx), 0);
  const util = limit ? outstanding / limit : 0;
  const sorted = [...cards].sort((a, b) => Number(!!a.paid) - Number(!!b.paid) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));

  return (
    <Screen title="Money" subtitle="Credit cards, balances and due dates" accent={meta} back={false}>
      {cards.length === 0 ? (
        <Empty icon={<CardIcon size={26} />} title="No cards yet" body="Card statements forwarded from any of your inboxes will show up here automatically." />
      ) : (
        <>
          <Card className="p-5">
            <div className="flex items-center gap-5">
              <Ring value={util} size={92} stroke={9} color={util > 0.5 ? '#E11D48' : util > 0.3 ? '#F59E0B' : '#4F46E5'}>
                <div className="text-center">
                  <div className="num text-[18px] font-bold">{Math.round(util * 100)}%</div>
                  <div className="text-[9.5px] font-semibold tracking-wide text-slate-400 uppercase">of limit used</div>
                </div>
              </Ring>
              <div className="flex-1 space-y-2.5">
                <div>
                  <div className="text-[12px] font-semibold text-slate-500">Total outstanding</div>
                  <div className="num text-[26px] leading-tight font-bold">{inr(outstanding)}</div>
                </div>
                <div className="flex gap-4">
                  <div><div className="text-[11px] text-slate-400">Minimum due</div><div className="num text-[14px] font-semibold">{inr(minDue)}</div></div>
                  <div><div className="text-[11px] text-slate-400">Total limit</div><div className="num text-[14px] font-semibold">{inr(limit, { compact: true })}</div></div>
                </div>
              </div>
            </div>
          </Card>

          <SectionTitle>{cards.length} cards</SectionTitle>
          <div className="space-y-3">
            {sorted.map((c, i) => {
              const days = daysUntil(c.dueDate);
              const u = c.limit ? (c.outstanding ?? 0) / c.limit : 0;
              return (
                <div key={c.id} className={clsx('rise', `rise-${Math.min(6, i + 1)}`)}>
                  <button onClick={() => setOpen(c)} className="pressable relative block aspect-[1.7/1] w-full overflow-hidden rounded-[22px] p-5 text-left text-white shadow-[0_18px_40px_-20px_rgba(15,23,42,.6)]" style={{ background: gradFor(c.institution), opacity: c.paid ? 0.72 : 1 }}>
                    <div className="grid-sheen absolute inset-0 opacity-60" />
                    <div className="absolute -top-16 -right-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
                    <div className="relative flex h-full flex-col">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-[15px] font-bold tracking-[-0.01em]">{c.institution}</div>
                          <div className="text-[11px] text-white/60">Credit card</div>
                        </div>
                        <Wifi size={20} className="rotate-90 text-white/60" />
                      </div>
                      <div className="mt-auto">
                        <div className="text-[11px] font-medium text-white/60">{c.paid ? 'Paid' : 'Outstanding'}</div>
                        <div className="num text-[28px] leading-tight font-bold">{fmtMoney(c.outstanding, c.currency)}</div>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="num font-mono text-[13px] tracking-[0.2em] text-white/80">•••• {c.last4 ?? '••••'}</span>
                          {c.paid ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[11.5px] font-semibold"><CheckCircle2 size={13} /> Paid</span>
                          ) : (
                            <span className={clsx('rounded-full px-2.5 py-1 text-[11.5px] font-semibold', days != null && days <= 3 ? 'bg-white text-rose-600' : 'bg-white/20')}>
                              Due {relDay(c.dueDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center justify-between px-2 pt-2">
                    <div className="flex items-center gap-2 text-[12px] text-slate-500">
                      <span>Min {fmtMoney(c.minDue, c.currency)}</span><span className="text-slate-300">•</span><SourceChip source={c.source} />
                    </div>
                    <div className="w-24"><Bar value={u} color={u > 0.5 ? '#E11D48' : '#6366F1'} /></div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {open && (
        <DetailSheet
          open onClose={() => setOpen(null)} title={`${open.institution} ••${open.last4 ?? ''}`}
          rows={[
            ['Outstanding', fmtMoney(open.outstanding, open.currency)], ['Minimum due', fmtMoney(open.minDue, open.currency)],
            ['Due date', <span>{shortDate(open.dueDate)} <Pill tone={dueTone(daysUntil(open.dueDate)) as any}>{relDay(open.dueDate)}</Pill></span>],
            ['Statement date', shortDate(open.statementDate)], ['Credit limit', fmtMoney(open.limit, open.currency)],
            ['Available', open.limit ? fmtMoney(open.limit - (open.outstanding ?? 0), open.currency) : '—']
          ]}
          source={open.source}
          move={{ type: 'card', id: open.id, current: 'money' }}
          actions={<Button full variant={open.paid ? 'secondary' : 'primary'} onClick={() => { update(d => { const c = d.cards.find(x => x.id === open.id)!; c.paid = !c.paid; }); setOpen(null); }}>
            <CheckCircle2 size={17} /> {open.paid ? 'Mark as unpaid' : 'Mark as paid'}
          </Button>}
          onDelete={() => update(d => { d.cards = d.cards.filter(x => x.id !== open.id); })}
        />
      )}
      <p className="px-2 pt-2 text-center text-[11.5px] text-slate-400">Navras only shows your dues. Pay from your bank or card app as usual.</p>
    </Screen>
  );
}
