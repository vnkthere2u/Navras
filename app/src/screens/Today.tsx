import { useMemo, useState } from 'react';
import { WishSheet } from './People';
import { SosButton, useSos } from '../components/Sos';
import { arrivingToday, Progress } from './Orders';
import { STATUS_LABEL } from '../lib/ingest/orders';
import { Package } from 'lucide-react';
import { UserRound } from 'lucide-react';
import clsx from 'clsx';
import { RefreshCw, Inbox, AlertTriangle, ChevronRight, Check, Pill as PillIcon, ShieldCheck, Plane } from 'lucide-react';
import { useStore } from '../lib/store';
import { buildTimeline, snapshot } from '../lib/timeline';
import { inr, greeting, todayIso, relDay, longDate, daysUntil, pct, shortDate } from '../lib/format';
import { SECTIONS, section } from '../lib/sections';
import { Card, IconTile, SectionTitle, Pill, SourceChip, Sparkline, dueTone, SampleTag } from '../components/ui';
import { fmtMoney } from '../lib/money';
import { medDueOn } from '../lib/notify';
import { dosesOf } from '../lib/meds';
import { Logo } from './Welcome';
import type { SectionId } from '../lib/types';

export function Today() {
  const data = useStore(s => s.data);
  const go = useStore(s => s.go);
  const syncAll = useStore(s => s.syncAll);
  const syncing = useStore(s => s.syncing);
  const update = useStore(s => s.update);
  const [wishId, setWishId] = useState<string | null>(null);
  const sos = useSos();
  const t = todayIso();
  const snap = useMemo(() => snapshot(data), [data]);
  const timeline = useMemo(() => buildTimeline(data, 21), [data]);
  const silent = data.mailboxes.filter(m => m.status === 'silent');
  const pendingMb = data.mailboxes.filter(m => m.status === 'pending');
  const name = data.identity.fullName?.split(' ')[0];

  const meds = data.medicines.flatMap(m => medDueOn(m, t) ? dosesOf(m, data.settings.mealTimes).map(d => ({ m, time: d.time, label: d.slot ? d.label : '', done: m.taken[t]?.includes(d.time) })) : [])
    .sort((a, b) => a.time.localeCompare(b.time));

  const toggleMed = (id: string, time: string) => update(d => {
    const m = d.medicines.find(x => x.id === id)!;
    const list = m.taken[t] ?? [];
    const has = list.includes(time);
    m.taken[t] = has ? list.filter(x => x !== time) : [...list, time];
    if (m.stock != null) m.stock = Math.max(0, m.stock + (has ? 1 : -1));
  });

  const groups = useMemo(() => {
    const g = new Map<string, typeof timeline>();
    for (const it of timeline) {
      const k = (daysUntil(it.date) ?? 0) < 0 ? 'overdue' : it.date;
      g.set(k, [...(g.get(k) ?? []), it]);
    }
    return [...g.entries()].slice(0, 8);
  }, [timeline]);

  const routeFor = (s: SectionId) => ({ name: s }) as any;
  const empty = !data.mailboxes.length && !data.cards.length && !data.holdings.length && !data.notes.length;
  const gainPct = snap.invested ? snap.gain / snap.invested : 0;

  return (
    <div className="relative z-10 min-h-dvh" style={{ paddingTop: 'calc(10px + var(--safe-top))', paddingBottom: 'calc(150px + var(--safe-bottom))' }}>
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-2">
        <div className="flex items-center gap-2.5">
          <Logo size={30} />
          <span className="text-[15px] font-bold tracking-[-0.02em]">Navras</span>
          {data.settings.demo && <Pill tone="violet">Sample</Pill>}
        </div>
        <div className="flex gap-2">
          {sos.visible && !sos.senior && <SosButton compact />}
          <button onClick={() => go({ name: 'profile' })} className="pressable grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-900/5" aria-label="Profile"><UserRound size={18} className="text-slate-600" /></button>
          <button onClick={() => go({ name: 'inbox' })} className="pressable relative grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-900/5" aria-label="New sources">
            <Inbox size={18} className="text-slate-600" />
            {data.pending.length > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10.5px] font-bold text-white ring-2 ring-white">{data.pending.length}</span>}
          </button>
          <button onClick={syncAll} className="pressable grid h-10 w-10 place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-900/5" aria-label="Sync">
            <RefreshCw size={18} className={clsx('text-slate-600', syncing && 'spin')} />
          </button>
        </div>
      </div>

      <div className="rise px-5 pt-6">
        <div className="text-[13px] font-semibold text-slate-500">{longDate(t)}</div>
        <h1 className="mt-0.5 text-[30px] leading-tight font-bold tracking-[-0.035em]">{greeting()}{name ? `, ${name}` : ''}</h1>
      </div>

      <div className="mt-5 space-y-4 px-4">
        {/* Hero */}
        <div className="rise rise-1 hero-gradient relative overflow-hidden rounded-[28px] p-5 text-white shadow-[0_24px_48px_-20px_rgba(79,70,229,.65)]">
          <div className="grid-sheen absolute inset-0" />
          <div className="relative">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[12.5px] font-medium text-white/75">Due in the next 7 days{snap.hasForeign ? ' · in ₹' : ''}</div>
                <div className="num mt-1 text-[38px] leading-none font-bold">{inr(snap.dueWeek)}</div>
              </div>
              <div className="rounded-2xl bg-white/15 px-3 py-2 text-right backdrop-blur">
                <div className="text-[10.5px] font-semibold tracking-wide text-white/70 uppercase">Card balance</div>
                <div className="num text-[15px] font-bold">{inr(snap.cardOutstanding, { compact: true })}</div>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <button onClick={() => go({ name: 'investments' })} className="pressable rounded-2xl bg-white/12 p-3 text-left backdrop-blur" style={{ background: 'rgba(255,255,255,.12)' }}>
                <div className="text-[10.5px] font-semibold tracking-wide text-white/70 uppercase">Investments</div>
                <div className="num mt-0.5 text-[15px] font-bold">{inr(snap.value, { compact: true })}</div>
                <div className={clsx('num text-[11px] font-semibold', gainPct >= 0 ? 'text-emerald-200' : 'text-rose-200')}>{pct(gainPct)}</div>
              </button>
              <button onClick={() => go({ name: 'subscriptions' })} className="pressable rounded-2xl p-3 text-left" style={{ background: 'rgba(255,255,255,.12)' }}>
                <div className="text-[10.5px] font-semibold tracking-wide text-white/70 uppercase">Subs / mo</div>
                <div className="num mt-0.5 text-[15px] font-bold">{inr(snap.subsMonthly)}</div>
                <div className="text-[11px] text-white/70">{data.subscriptions.filter(s => s.active).length} active</div>
              </button>
              <button onClick={() => go({ name: 'travel' })} className="pressable rounded-2xl p-3 text-left" style={{ background: 'rgba(255,255,255,.12)' }}>
                <div className="text-[10.5px] font-semibold tracking-wide text-white/70 uppercase">Next trip</div>
                <div className="mt-0.5 truncate text-[15px] font-bold">{snap.nextTrip ? snap.nextTrip.title : '—'}</div>
                <div className="text-[11px] text-white/70">{snap.nextTrip ? relDay(snap.nextTrip.start) : 'None planned'}</div>
              </button>
            </div>
          </div>
        </div>

        {sos.senior && <div className="rise rise-1"><SosButton /></div>}

        {/* Deliveries arriving today */}
        {(data.orders ?? []).filter(o => arrivingToday(o, t)).length > 0 && (
          <Card onClick={() => go({ name: 'orders' })} className="rise-2 p-4" style={{ background: 'linear-gradient(135deg,#F0FDFA,#fff)' }}>
            <div className="mb-2 flex items-center gap-2 text-[13px] font-bold text-teal-700"><Package size={16} /> Arriving today</div>
            {(data.orders ?? []).filter(o => arrivingToday(o, t)).map(o => (
              <div key={o.id} className="border-t border-teal-100 py-2.5 first:border-0">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-[14px] font-semibold">{o.items}</span><span className="shrink-0 text-[11.5px] font-semibold text-teal-700">{STATUS_LABEL[o.status]}</span></div>
                <div className="mb-1.5 text-[12px] text-slate-500">{o.merchant}{o.courier ? ` · ${o.courier}` : ''}</div>
                <Progress o={o} />
              </div>
            ))}
          </Card>
        )}


        {data.settings.demo && (
          <Card className="rise-2 flex items-center gap-3 border border-dashed border-amber-300 p-4" style={{ background: '#FFFBEB' }}>
            <SampleTag />
            <div className="flex-1 text-[12.5px] leading-snug text-amber-900">You’re looking at <b>sample data</b>. Anything tagged SAMPLE is not yours.</div>
            <button onClick={async () => { const n = await useStore.getState().clearSample(); useStore.getState().toast(`${n} sample items removed`); }} className="pressable shrink-0 rounded-xl bg-amber-500 px-3 py-2 text-[12px] font-bold text-white">Clear</button>
          </Card>
        )}

        {/* Alerts */}
        {data.pending.length > 0 && (
          <Card onClick={() => go({ name: 'inbox' })} className="rise-2 flex items-center gap-3 p-4">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-rose-50 text-rose-600"><Inbox size={19} /></div>
            <div className="flex-1">
              <div className="text-[14.5px] font-semibold">{data.pending.length} new item{data.pending.length > 1 ? 's' : ''} to review</div>
              <div className="text-[12.5px] text-slate-500">New senders found. Tap Track or Ignore once and Navras remembers.</div>
            </div>
            <ChevronRight size={18} className="text-slate-300" />
          </Card>
        )}
        {silent.map(m => (
          <Card key={m.id} onClick={() => go({ name: 'mailbox', id: m.id })} className="rise-2 flex items-center gap-3 p-4">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-amber-50 text-amber-600"><AlertTriangle size={19} /></div>
            <div className="flex-1">
              <div className="text-[14.5px] font-semibold">{m.label} has gone quiet</div>
              <div className="text-[12.5px] text-slate-500">Nothing received since {shortDate(m.lastItemAt)}. Its forwarding may have stopped.</div>
            </div>
            <ChevronRight size={18} className="text-slate-300" />
          </Card>
        ))}
        {pendingMb.map(m => (
          <Card key={m.id} onClick={() => go({ name: 'mailbox', id: m.id })} className="rise-2 flex items-center gap-3 p-4">
            <div className="pulse-ring grid h-10 w-10 place-items-center rounded-2xl bg-indigo-50 text-indigo-600"><ShieldCheck size={19} /></div>
            <div className="flex-1">
              <div className="text-[14.5px] font-semibold">Finish setting up {m.label}</div>
              <div className="text-[12.5px] text-slate-500">Waiting for the first forwarded email</div>
            </div>
            <ChevronRight size={18} className="text-slate-300" />
          </Card>
        ))}

        {empty && (
          <Card className="rise-2 overflow-hidden p-5">
            <div className="text-[17px] font-bold tracking-[-0.02em]">Let’s fill your brief</div>
            <p className="mt-1 text-[13px] text-slate-500">Link your first inbox. About 3 minutes, no passwords needed.</p>
            <button onClick={() => go({ name: 'addMailbox' })} className="pressable mt-4 inline-flex h-11 items-center gap-2 rounded-2xl bg-indigo-600 px-5 text-[14px] font-semibold text-white">Link an inbox <ChevronRight size={16} /></button>
          </Card>
        )}

        {/* Medicines */}
        {meds.length > 0 && (
          <>
            <SectionTitle action={<button onClick={() => go({ name: 'health' })} className="text-[12.5px] font-semibold text-rose-600">Health</button>}>Medicines today</SectionTitle>
            <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1">
              {meds.map(({ m, time, label, done }) => (
                <button key={m.id + time} onClick={() => toggleMed(m.id, time)} className={clsx('pressable card flex min-w-[150px] items-center gap-3 p-3 text-left', done && 'opacity-60')}>
                  <div className={clsx('grid h-9 w-9 place-items-center rounded-xl transition-colors', done ? 'bg-emerald-500 text-white' : 'bg-rose-50 text-rose-600')}>
                    {done ? <Check size={18} strokeWidth={3} /> : <PillIcon size={18} />}
                  </div>
                  <div>
                    <div className={clsx('text-[13.5px] font-semibold', done && 'line-through')}>{m.name}</div>
                    <div className="num text-[11.5px] text-slate-500">{time}{label ? ` · ${label}` : ''}</div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {/* Timeline */}
        <SectionTitle>Coming up</SectionTitle>
        {groups.length === 0 && <Card className="p-5 text-center text-[13px] text-slate-500">Nothing coming up in the next 3 weeks.</Card>}
        {groups.map(([day, items], gi) => (
          <div key={day} className={clsx('rise', `rise-${Math.min(6, gi + 1)}`)}>
            <div className="mb-1.5 flex items-center gap-2 px-1">
              <span className={clsx('text-[12.5px] font-bold', day === 'overdue' ? 'text-red-600' : day === t ? 'text-indigo-600' : 'text-slate-700')}>
                {day === 'overdue' ? 'Overdue' : relDay(day)}
              </span>
              {day !== 'overdue' && <span className="text-[11.5px] text-slate-400">{longDate(day).replace(/, \d{4}$/, '')}</span>}
            </div>
            <div className="card overflow-hidden">
              {items.map((it, i) => {
                const meta = section(it.section);
                const days = daysUntil(it.date);
                return (
                  <div key={it.key} onClick={() => go(routeFor(it.section))} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3 active:bg-slate-50', i > 0 && 'border-t border-slate-100')}>
                    <IconTile meta={meta} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold tracking-[-0.01em]">{it.title}</div>
                      <div className="flex items-center gap-2 truncate text-[12px] text-slate-500">
                        <span className="truncate">{it.time ? `${it.time} · ` : ''}{it.detail}</span>
                        {it.source && <SourceChip source={it.source} />}
                      </div>
                    </div>
                    {it.amount != null ? (
                      <div className="text-right">
                        <div className="num text-[14.5px] font-bold">{fmtMoney(it.amount, it.currency)}</div>
                        {(it.section === 'money' || it.section === 'bills') && <Pill tone={dueTone(days) as any}>{days! < 0 ? 'Overdue' : days === 0 ? 'Today' : `${days}d`}</Pill>}
                      </div>
                    ) : it.section === 'travel' ? <Plane size={16} className="text-sky-500" /> : it.section === 'people' && (daysUntil(it.date) ?? 99) <= 7 ? (
                      <button onClick={e => { e.stopPropagation(); setWishId(it.key.slice(1)); }} className="pressable shrink-0 rounded-full bg-[#25D366] px-3 py-1.5 text-[12px] font-bold text-white">Wish</button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {/* Sections */}
        <SectionTitle>Everything</SectionTitle>
        <div className="grid grid-cols-3 gap-2.5">
          {SECTIONS.filter(s => s.id !== 'today').map((s, i) => (
            <button key={s.id} onClick={() => go(routeFor(s.id))} className={clsx('pressable card rise flex flex-col items-center gap-2 px-1 py-3.5', `rise-${Math.min(6, i + 1)}`)}>
              <IconTile meta={s} size={38} />
              <span className="text-[11.5px] font-semibold text-slate-700">{s.label}</span>
            </button>
          ))}
        </div>

        {/* Portfolio sparkline teaser */}
        {data.holdings.length > 0 && (
          <Card onClick={() => go({ name: 'investments' })} className="flex items-center justify-between p-4">
            <div>
              <div className="text-[12px] font-semibold text-slate-500">Portfolio value</div>
              <div className="num text-[22px] font-bold">{inr(snap.value)}</div>
              <div className={clsx('num text-[12px] font-semibold', snap.gain >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{snap.gain >= 0 ? '+' : ''}{inr(snap.gain)} overall</div>
            </div>
            {(data.history?.length ?? 0) > 1 && <Sparkline points={data.history.map(x => x.value)} color="#059669" width={110} height={44} />}
          </Card>
        )}

        <div className="flex items-center justify-center gap-1.5 pt-2 text-[11.5px] text-slate-400">
          <ShieldCheck size={13} /> Processed on this phone · {data.mailboxes.length} inbox{data.mailboxes.length === 1 ? '' : 'es'} linked
        </div>
      </div>
      {wishId && data.people.find(p => p.id === wishId) && <WishSheet person={data.people.find(p => p.id === wishId)!} onClose={() => setWishId(null)} />}
    </div>
  );
}
