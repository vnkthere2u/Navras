import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Pill as PillIcon, Check, Cake, Heart, Pin, CalendarClock, FileWarning, NotebookPen, Bell, Users, AlertTriangle } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { todayIso, nextAnnual, daysUntil, relDay, shortDate, ageOn, longDate } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Empty, Ring, SourceChip } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Medicine, Person, Note } from '../lib/types';

export function Health() {
  const meds = useStore(s => s.data.medicines);
  const allNotes = useStore(s => s.data.notes);
  const notes = useMemo(() => allNotes.filter(n => n.color === 'rose'), [allNotes]);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Medicine | null>(null);
  const meta = section('health');
  const t = todayIso();
  const active = meds.filter(m => m.startDate <= t && (!m.endDate || m.endDate >= t));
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
              <div className="text-[12.5px] text-slate-500">{active.length} active medicine{active.length === 1 ? '' : 's'} · reminders on</div>
            </div>
          </Card>
          <SectionTitle>Schedule</SectionTitle>
          <div className="card overflow-hidden">
            {doses.map(({ m, time, done }, i) => (
              <div key={m.id + time} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
                <div className={clsx('num w-12 text-[13px] font-bold', !done && time < now ? 'text-rose-600' : 'text-slate-500')}>{time}</div>
                <div className="min-w-0 flex-1" onClick={() => setOpen(m)}>
                  <div className={clsx('text-[14.5px] font-semibold', done && 'text-slate-400 line-through')}>{m.name}</div>
                  <div className="text-[12px] text-slate-500">{m.dose}{m.withFood && m.withFood !== 'any' ? ` · ${m.withFood} food` : ''}</div>
                </div>
                <button onClick={() => toggle(m.id, time)} className={clsx('pressable grid h-9 w-9 place-items-center rounded-full border-2 transition-all', done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 text-transparent')} aria-label="Mark taken">
                  <Check size={17} strokeWidth={3} />
                </button>
              </div>
            ))}
          </div>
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
          rows={[['Dose', open.dose], ['Times', open.times.join(', ')], ['With food', open.withFood], ['Since', shortDate(open.startDate)], ['Until', open.endDate ? shortDate(open.endDate) : 'Ongoing'], ['Stock left', open.stock]]}
          onDelete={() => update(d => { d.medicines = d.medicines.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}

export function People() {
  const people = useStore(s => s.data.people);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Person | null>(null);
  const meta = section('people');
  const t = todayIso();
  const list = people.map(p => ({ p, next: nextAnnual(p.birthday ?? p.anniversary)! })).sort((a, b) => a.next.localeCompare(b.next));
  const soon = list.filter(x => (daysUntil(x.next) ?? 99) <= 30);

  return (
    <Screen title="People" subtitle="Birthdays, anniversaries and occasions" accent={meta}>
      {people.length === 0 ? (
        <Empty icon={<Users size={26} />} title="No one added yet" body="Add birthdays with the + button, or import a calendar (.ics) file from Settings." />
      ) : (
        <>
          {soon.length > 0 && (
            <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {soon.map(({ p, next }, i) => {
                const d = daysUntil(next)!;
                const age = ageOn(p.birthday, next);
                return (
                  <div key={p.id} onClick={() => setOpen(p)} className={clsx('pressable rise relative w-[150px] shrink-0 overflow-hidden rounded-[24px] p-4 text-white', `rise-${i + 1}`)} style={{ background: p.birthday ? 'linear-gradient(150deg,#F472B6,#DB2777 60%,#9D174D)' : 'linear-gradient(150deg,#FB7185,#E11D48)' }}>
                    <div className="absolute -top-6 -right-6 h-24 w-24 rounded-full bg-white/15" />
                    <div className="relative">
                      <div className="grid h-11 w-11 place-items-center rounded-full bg-white/25 text-[17px] font-bold">{p.name[0]}</div>
                      <div className="mt-3 truncate text-[15px] font-bold">{p.name}</div>
                      <div className="text-[11.5px] text-white/80">{p.birthday ? `Turns ${age ?? '—'}` : 'Anniversary'}</div>
                      <div className="mt-3 inline-flex rounded-full bg-white px-2.5 py-1 text-[11.5px] font-bold text-pink-600">{d === 0 ? 'Today 🎉' : relDay(next)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <SectionTitle>All dates</SectionTitle>
          <div className="card overflow-hidden">
            {list.map(({ p, next }, i) => (
              <div key={p.id} onClick={() => setOpen(p)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3 active:bg-slate-50', i && 'border-t border-slate-100')}>
                <div className="grid h-10 w-10 place-items-center rounded-full text-[15px] font-bold" style={{ background: meta.soft, color: meta.color }}>{p.name[0]}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14.5px] font-semibold">{p.name}</div>
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-500">{p.birthday ? <Cake size={12} /> : <Heart size={12} />}{shortDate(next)}{p.relation ? ` · ${p.relation}` : ''}</div>
                </div>
                <span className="text-[12px] font-semibold text-slate-400">{relDay(next)}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.name}
          rows={[['Relation', open.relation], ['Birthday', open.birthday ? longDate(open.birthday) : undefined], ['Anniversary', open.anniversary ? longDate(open.anniversary) : undefined], ['Next', relDay(nextAnnual(open.birthday ?? open.anniversary, t))], ['Phone', open.phone]]}
          source={open.source}
          onDelete={() => update(d => { d.people = d.people.filter(x => x.id !== open.id); })} />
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
          actions={<div className="grid grid-cols-2 gap-2.5">
            <button className="pressable h-11 rounded-2xl bg-slate-100 text-[14px] font-semibold" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; n.pinned = !n.pinned; }); setOpen(null); }}>{open.pinned ? 'Unpin' : 'Pin'}</button>
            <button className="pressable h-11 rounded-2xl bg-indigo-600 text-[14px] font-semibold text-white" onClick={() => { update(d => { const n = d.notes.find(x => x.id === open.id)!; n.done = !n.done; }); setOpen(null); }}>{open.done ? 'Reopen' : 'Mark done'}</button>
          </div>}
          onDelete={() => update(d => { d.notes = d.notes.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
