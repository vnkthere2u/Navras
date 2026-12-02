import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Pill as PillIcon, Check, Pin, CalendarClock, FileWarning, NotebookPen, Bell, AlertTriangle } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { todayIso, daysUntil, relDay, shortDate, longDate } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Empty, Ring, SourceChip } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Medicine, Note } from '../lib/types';
import { medDueOn } from '../lib/notify';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const daysLabel = (d?: number[]) => (!d?.length || d.length === 7 ? 'Every day' : d.length === 5 && !d.includes(0) && !d.includes(6) ? 'Weekdays' : [...d].sort().map(i => DAY_NAMES[i]).join(', '));

export function Health() {
  const meds = useStore(s => s.data.medicines);
  const allNotes = useStore(s => s.data.notes);
  const notes = useMemo(() => allNotes.filter(n => n.color === 'rose'), [allNotes]);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Medicine | null>(null);
  const meta = section('health');
  const t = todayIso();
  const active = meds.filter(m => medDueOn(m, t));
  const doses = active.flatMap(m => m.times.map(time => ({ m, time, done: !!m.taken[t]?.includes(time) }))).sort((a, b) => a.time.localeCompare(b.time));
  const doneCount = doses.filter(d => d.done).length;
  const now = new Date().toTimeString().slice(0, 5);

  const toggle = (id: string, time: string) => update(d => {
    const m = d.medicines.find(x => x.id === id)!;
    const list = m.taken[t] ?? [];
    const has = list.includes(time);
    m.taken[t] = has ? list.filter(x => x !== time) : [...list, time];
    if (m.stock != null) m.stock = Math.max(0, m.stock + (has ? 1 : -1));
  });

  return (
    <Screen title="Health" subtitle="Medicines, refills and check-ups" accent={meta}>
      {meds.length === 0 && notes.length === 0 ? (
        <Empty icon={<PillIcon size={26} />} title="No medicines yet" body="Add a medicine with the + button. Reminders go off at the right time even without internet." />
      ) : (
        <>
          <Card className="flex items-center gap-5 p-5">
            <Ring value={doses.length ? doneCount / doses.length : 0} size={84} stroke={9} color="#E11D48" track="#FFE4E6">
              <div className="text-center"><div className="num text-[20px] font-bold">{doneCount}/{doses.length}</div><div className="text-[9.5px] font-semibold text-slate-400 uppercase">taken</div></div>
            </Ring>
            <div>
              <div className="text-[17px] font-bold tracking-[-0.02em]">{doneCount === doses.length && doses.length ? 'All done for today' : 'Today’s doses'}</div>
              <div className="text-[12.5px] text-slate-500">{active.length} due today · {meds.length} in total</div>
            </div>
          </Card>
          <SectionTitle>Schedule</SectionTitle>
          <div className="card overflow-hidden">
            {doses.map(({ m, time, done }, i) => (
              <div key={m.id + time} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
                <div className={clsx('num w-12 text-[13px] font-bold', !done && time < now ? 'text-rose-600' : 'text-slate-500')}>{time}</div>
                <div className="min-w-0 flex-1" onClick={() => setOpen(m)}>
                  <div className={clsx('text-[14.5px] font-semibold', done && 'text-slate-400 line-through')}>{m.name}</div>
                  <div className="text-[12px] text-slate-500">{daysLabel(m.days)}{m.withFood && m.withFood !== 'any' ? ` · ${m.withFood} food` : ''}</div>
                </div>
                <button onClick={() => toggle(m.id, time)} className={clsx('pressable grid h-9 w-9 place-items-center rounded-full border-2 transition-all', done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 text-transparent')} aria-label="Mark taken">
                  <Check size={17} strokeWidth={3} />
                </button>
              </div>
            ))}
          </div>
          {meds.filter(m => !medDueOn(m, t)).length > 0 && (
            <div className="px-1 text-[12px] text-slate-400">Not today: {meds.filter(m => !medDueOn(m, t)).map(m => `${m.name} (${daysLabel(m.days)})`).join(' · ')}</div>
          )}
          {active.some(m => m.stock != null && m.stock <= m.times.length * 5) && (
            <Card className="flex items-center gap-3 p-4">
              <div className="grid h-10 w-10 place-items-center rounded-2xl bg-amber-50 text-amber-600"><AlertTriangle size={18} /></div>
              <div className="text-[13px]"><b>Refill soon:</b> {active.filter(m => m.stock != null && m.stock <= m.times.length * 5).map(m => `${m.name} (${m.stock} left)`).join(', ')}</div>
            </Card>
          )}
          {notes.length > 0 && (<>
            <SectionTitle>Appointments & reports</SectionTitle>
            <div className="card overflow-hidden">
              {notes.map((n, i) => (
                <div key={n.id} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
                  <CalendarClock size={18} className="text-rose-500" />
                  <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold">{n.title}</div><div className="truncate text-[12px] text-slate-500">{n.body}</div></div>
                  {n.remindAt && <Pill tone="rose">{relDay(n.remindAt)}</Pill>}
                </div>
              ))}
            </div>
          </>)}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.name}
          rows={[['Days', daysLabel(open.days)], ['Times', open.times.join(', ')], ['With food', open.withFood], ['Since', shortDate(open.startDate)], ['Until', open.endDate ? shortDate(open.endDate) : 'Ongoing'], ['Stock left', open.stock]]}
          onDelete={() => update(d => { d.medicines = d.medicines.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}

const NOTE_COLORS: Record<NonNullable<Note['color']>, string> = { plain: '#FFFFFF', amber: '#FEF3C7', sky: '#E0F2FE', rose: '#FFE4E6', emerald: '#D1FAE5', violet: '#EDE9FE' };

export function Notes() {
  const notes = useStore(s => s.data.notes);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Note | null>(null);
  const [q, setQ] = useState('');
  const meta = section('notes');
  const filtered = notes.filter(n => !q || `${n.title} ${n.body}`.toLowerCase().includes(q.toLowerCase()));
  const expiring = notes.filter(n => n.expiry && (daysUntil(n.expiry) ?? 999) <= 120).sort((a, b) => a.expiry!.localeCompare(b.expiry!));
  const ordered = [...filtered].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || Number(!!a.done) - Number(!!b.done));

  return (
    <Screen title="Notes" subtitle="Notes, reminders and document expiries" accent={meta}>
      <input className="field" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />
      {expiring.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-bold"><FileWarning size={16} className="text-amber-600" /> Documents expiring</div>
          {expiring.map(n => (
            <div key={n.id} className="flex items-center justify-between py-1.5 text-[13.5px]"><span>{n.title}</span><Pill tone={(daysUntil(n.expiry) ?? 99) <= 30 ? 'red' : 'amber'}>{relDay(n.expiry)}</Pill></div>
          ))}
        </Card>
      )}
      {notes.length === 0 ? (
        <Empty icon={<NotebookPen size={26} />} title="No notes yet" body="Use the + button to save notes, reminders and document expiry dates such as passport, licence or insurance." />
      ) : (
        <div className="columns-2 gap-3 [&>*]:mb-3">
          {ordered.map((n, i) => (
            <div key={n.id} onClick={() => setOpen(n)} className={clsx('card pressable rise cursor-pointer break-inside-avoid p-4', `rise-${Math.min(6, i + 1)}`, n.done && 'opacity-50')} style={{ background: NOTE_COLORS[n.color ?? 'plain'] }}>
              <div className="flex items-start justify-between gap-2">
                <div className={clsx('text-[14.5px] leading-snug font-semibold', n.done && 'line-through')}>{n.title}</div>
                {n.pinned && <Pin size={13} className="shrink-0 text-slate-400" />}
              </div>
              {n.body && <p className="mt-1.5 line-clamp-5 text-[12.5px] leading-relaxed text-slate-600">{n.body}</p>}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {n.remindAt && <Pill tone="indigo"><Bell size={10} /> {relDay(n.remindAt)}</Pill>}
                {n.expiry && <Pill tone="amber">Exp {shortDate(n.expiry)}</Pill>}
                <SourceChip source={n.source} />
              </div>
            </div>
          ))}
        </div>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.title}
          header={open.body ? <p className="mb-4 text-[14px] leading-relaxed whitespace-pre-wrap text-slate-700">{open.body}</p> : undefined}
          rows={[['Reminder', open.remindAt ? longDate(open.remindAt) : undefined], ['Expires', open.expiry ? longDate(open.expiry) : undefined]]}
          source={open.source}
          move={{ type: 'note', id: open.id, current: 'notes' }}
          actions={<div className="grid grid-cols-2 gap-2.5">
            <button className="pressable h-11 rounded-2xl bg-slate-100 text-[14px] font-semibold" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; n.pinned = !n.pinned; }); setOpen(null); }}>{open.pinned ? 'Unpin' : 'Pin'}</button>
            <button className="pressable h-11 rounded-2xl bg-indigo-600 text-[14px] font-semibold text-white" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; n.done = !n.done; }); setOpen(null); }}>{open.done ? 'Reopen' : 'Mark done'}</button>
          </div>}
          onDelete={() => update(d => { d.notes = d.notes.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
