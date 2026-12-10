import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Pill as PillIcon, Check, CalendarClock, AlertTriangle, ChevronLeft, ChevronRight, Droplets, Pencil } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { todayIso, relDay, shortDate, longDate, addDays, ampm } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Empty, Ring, Segmented, Sheet, Button, StatTile } from '../components/ui';
import { MedicineForm } from '../components/MedicineForm';
import { medDueOn } from '../lib/notify';
import { dosesOf, daysLabel } from '../lib/meds';
import { status as cycleStatus, dayKind, logStart, logEnd, removePeriodAt, skipExpected, PHASE_META, cycleLength, variability } from '../lib/cycle';
import type { Medicine } from '../lib/types';
import { takeFocus } from '../lib/search';
import { bodyPreview } from '../lib/checklist';

export function Health() {
  const gender = useStore(s => s.data.identity.gender);
  const [tab, setTab] = useState<'meds' | 'cycle'>('meds');
  const meta = section('health');
  const female = gender === 'female';
  return (
    <Screen lead="Health &" title={female ? 'your cycle' : 'medicines'} accent={meta}>
      {female && <Segmented value={tab} onChange={setTab} options={[{ value: 'meds', label: 'Medicines' }, { value: 'cycle', label: 'P-Track' }]} />}
      {female && tab === 'cycle' ? <PTrack /> : <Medicines />}
    </Screen>
  );
}

function Medicines() {
  const data = useStore(s => s.data);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Medicine | null>(() => takeFocus(useStore.getState().data.medicines));
  const [editing, setEditing] = useState(false);
  const meds = data.medicines;
  const notes = useMemo(() => data.notes.filter(n => n.color === 'rose'), [data.notes]);
  const t = todayIso();
  const now = new Date().toTimeString().slice(0, 5);
  const active = meds.filter(m => medDueOn(m, t));
  const doses = active.flatMap(m => dosesOf(m, data.settings.mealTimes).map(d => ({ m, d, done: !!m.taken[t]?.includes(d.time) }))).sort((a, b) => a.d.time.localeCompare(b.d.time));
  const doneCount = doses.filter(x => x.done).length;
  const perDay = (m: Medicine) => dosesOf(m, data.settings.mealTimes).length || 1;

  const toggle = (id: string, time: string) => update(d => {
    const m = d.medicines.find(x => x.id === id)!;
    const list = m.taken[t] ?? [];
    const has = list.includes(time);
    m.taken[t] = has ? list.filter(x => x !== time) : [...list, time];
    if (m.stock != null) m.stock = Math.max(0, m.stock + (has ? 1 : -1));
  });

  if (!meds.length && !notes.length) return <Empty icon={<PillIcon size={26} />} title="No medicines yet" body="Tap + → Medicine. Choose before/after breakfast, lunch or dinner, and which days. Reminders go off on time, even with the phone locked." />;

  return (
    <>
      <div className="grid grid-cols-[1.3fr_1fr] gap-2">
        <StatTile big label="Taken today" value={<>{doneCount}<span className="text-[24px] text-[#191714]/50">/{doses.length}</span></>} sub={doneCount === doses.length && doses.length ? 'all done for today' : `${doses.length - doneCount} still to take`} bg="#FFD9C8" art="pill" />
        <div className="rise grid place-items-center rounded-[28px] bg-white p-3">
          <Ring value={doses.length ? doneCount / doses.length : 0} size={86} stroke={8} color="#191714" track="rgba(25,23,20,.1)">
            <div className="serif num text-[22px]">{doses.length ? Math.round((doneCount / doses.length) * 100) : 0}%</div>
          </Ring>
          <div className="kicker mt-1">{active.length} due · {meds.length} total</div>
        </div>
      </div>
      {doses.length > 0 && (<>
        <SectionTitle>Today</SectionTitle>
        <div className="card overflow-hidden">
          {doses.map(({ m, d, done }, i) => (
            <div key={m.id + d.time} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
              <div className={clsx('num w-[66px] shrink-0 whitespace-nowrap text-[13px] font-bold', !done && d.time < now ? 'text-rose-600' : 'text-slate-500')}>{ampm(d.time)}</div>
              <div className="min-w-0 flex-1" onClick={() => setOpen(m)}>
                <div className={clsx('text-[14.5px] font-semibold', done && 'text-slate-400 line-through')}>{m.name}</div>
                <div className="text-[12px] text-slate-500">{d.slot ? d.label : 'Exact time'}</div>
              </div>
              <button onClick={() => toggle(m.id, d.time)} className={clsx('pressable grid h-9 w-9 place-items-center rounded-full border-2 transition-all', done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 text-transparent')} aria-label="Mark taken"><Check size={17} strokeWidth={3} /></button>
            </div>
          ))}
        </div>
      </>)}
      <SectionTitle>All medicines</SectionTitle>
      <div className="card overflow-hidden">
        {meds.map((m, i) => (
          <div key={m.id} onClick={() => setOpen(m)} className={clsx('pressable flex cursor-pointer items-center gap-3 px-4 py-3 active:bg-slate-50', i && 'border-t border-slate-100')}>
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-rose-50 text-rose-600"><PillIcon size={17} /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14.5px] font-semibold">{m.name}</div>
              <div className="truncate text-[12px] text-slate-500">{daysLabel(m.days)} · {dosesOf(m, data.settings.mealTimes).map(d => d.slot ? d.label.toLowerCase() : ampm(d.time)).join(', ')}</div>
            </div>
            {!medDueOn(m, t) && <Pill tone="slate">Not today</Pill>}
          </div>
        ))}
      </div>
      {active.some(m => m.stock != null && m.stock <= perDay(m) * 5) && (
        <Card className="flex items-center gap-3 p-4">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-amber-50 text-amber-600"><AlertTriangle size={18} /></div>
          <div className="text-[13px]"><b>Refill soon:</b> {active.filter(m => m.stock != null && m.stock <= perDay(m) * 5).map(m => `${m.name} (${m.stock} left)`).join(', ')}</div>
        </Card>
      )}
      {notes.length > 0 && (<>
        <SectionTitle>Appointments & reports</SectionTitle>
        <div className="card overflow-hidden">
          {notes.map((n, i) => (
            <div key={n.id} className={clsx('flex items-center gap-3 px-4 py-3', i && 'border-t border-slate-100')}>
              <CalendarClock size={18} className="text-rose-500" />
              <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold">{n.title}</div><div className="truncate text-[12px] text-slate-500">{bodyPreview(n.body)}</div></div>
              {n.remindAt && <Pill tone="rose">{relDay(n.remindAt)}</Pill>}
            </div>
          ))}
        </div>
      </>)}
      {open && (
        <Sheet open onClose={() => { setOpen(null); setEditing(false); }} title={editing ? `Edit ${open.name}` : open.name}>
          {editing ? <MedicineForm initial={open} onDone={() => { setOpen(null); setEditing(false); }} /> : (
            <div className="space-y-3">
              <div className="rounded-2xl bg-slate-50 p-4 text-[13.5px] leading-relaxed">
                <div><b>Days:</b> {daysLabel(open.days)}</div>
                <div><b>Times:</b> {dosesOf(open, data.settings.mealTimes).map(d => `${ampm(d.time)}${d.slot ? ` (${d.label.toLowerCase()})` : ''}`).join(', ')}</div>
                <div><b>From:</b> {shortDate(open.startDate)} {open.endDate ? `to ${shortDate(open.endDate)}` : '· ongoing'}</div>
                {open.stock != null && <div><b>Stock:</b> {open.stock} left</div>}
              </div>
              <Button full onClick={() => setEditing(true)}><Pencil size={16} /> Edit schedule</Button>
              <Button full variant="danger" onClick={() => { update(d => { d.medicines = d.medicines.filter(x => x.id !== open.id); }); setOpen(null); }}>Remove</Button>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}

// ---------------- P-Track ----------------

function PTrack() {
  const cycle = useStore(s => s.data.cycle);
  const update = useStore(s => s.update);
  const t = todayIso();
  const st = cycleStatus(cycle, t);
  const [month, setMonth] = useState(t.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const [backDate, setBackDate] = useState('');
  const phase = st.phase ? PHASE_META[st.phase] : undefined;
  const learned = cycleLength(cycle);
  const vary = variability(cycle);
  const set = (fn: (c: typeof cycle) => typeof cycle) => update(d => { d.cycle = fn(d.cycle); });

  const days = useMemo(() => {
    const first = new Date(month + '-01T00:00:00');
    const lead = first.getDay();
    const n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  }, [month]);
  const shiftMonth = (k: number) => { const d = new Date(month + '-01T00:00:00'); d.setMonth(d.getMonth() + k); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };

  return (
    <>
      {!st.hasData ? (
        <Card className="p-5">
          <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-rose-50 text-rose-600"><Droplets size={20} /></div><div className="text-[16px] font-bold">Start P-Track</div></div>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-500">Log when your last period started. Add a few past months too if you remember them, and predictions get more accurate. Everything stays encrypted on this phone.</p>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <Button onClick={() => set(c => logStart(c, t))}>Started today</Button>
            <label className="pressable flex h-11 items-center justify-center rounded-2xl bg-white text-[14px] font-semibold ring-1 ring-slate-900/10">Pick a date<input type="date" max={t} className="absolute h-0 w-0 opacity-0" onChange={e => e.target.value && set(c => logStart(c, e.target.value))} /></label>
          </div>
        </Card>
      ) : (
        <div className="rise overflow-hidden rounded-[28px] p-5 text-[#191714] [&_.text-white\/70]:text-[#191714]/60 [&_.text-white\/75]:text-[#191714]/60 [&_.text-white\/80]:text-[#191714]/60 [&_.text-white\/85]:text-[#191714]/75" style={{ background: phase!.soft }}>
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[12px] font-semibold text-white/75 uppercase tracking-wider">{st.phase === 'late' ? 'Period expected' : `Cycle day ${st.day}`}</div>
              <div className="mt-1 text-[30px] leading-tight font-bold">{st.phase === 'late' ? `${st.lateBy} day${st.lateBy === 1 ? '' : 's'} late` : phase!.label}</div>
              <div className="mt-1 max-w-[230px] text-[12.5px] text-white/85">{phase!.note}</div>
            </div>
            <Ring value={Math.min(1, (st.day ?? 0) / st.cycleLen)} size={78} stroke={8} color="#191714" track="rgba(25,23,20,.12)">
              <div className="text-center"><div className="num text-[18px] font-bold">{st.day}</div><div className="text-[9px] text-white/80">of {st.cycleLen}</div></div>
            </Ring>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-xl p-2.5" style={{ background: 'rgba(255,255,255,.55)' }}><div className="text-white/70">Next period</div><div className="text-[14px] font-bold">{st.phase === 'late' ? 'Any day' : shortDate(st.nextStart)}</div></div>
            <div className="rounded-xl p-2.5" style={{ background: 'rgba(255,255,255,.55)' }}><div className="text-white/70">Ovulation</div><div className="text-[14px] font-bold">{st.phase === 'late' ? '—' : shortDate(st.ovulation)}</div></div>
            <div className="rounded-xl p-2.5" style={{ background: 'rgba(255,255,255,.55)' }}><div className="text-white/70">Cycle</div><div className="text-[14px] font-bold">{st.cycleLen} days</div></div>
          </div>
        </div>
      )}

      {st.hasData && (
        <div className="grid grid-cols-2 gap-2.5">
          {st.onPeriod ? <Button onClick={() => set(c => logEnd(c, t))}>Period ended today</Button> : <Button onClick={() => set(c => logStart(c, t))}>Period started today</Button>}
          {st.phase === 'late'
            ? <Button variant="secondary" onClick={() => set(c => skipExpected(c, st.nextStart!))}>Skip this cycle</Button>
            : <Button variant="secondary" onClick={() => setPicked(t)}>Log another day</Button>}
        </div>
      )}
      {st.phase === 'late' && (
        <Card className="p-4 text-[12.5px] leading-relaxed text-slate-600">
          Delays of a few days are common (stress, travel, illness). If it started on an earlier day you forgot to log, tap that day on the calendar. <b>Skip this cycle</b> moves predictions forward a full cycle. If periods are often more than a week late, consider checking with a doctor.
        </Card>
      )}

      {/* Calendar */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <button onClick={() => shiftMonth(-1)} className="grid h-8 w-8 place-items-center rounded-full bg-slate-100" aria-label="Previous month"><ChevronLeft size={16} /></button>
          <div className="text-[15px] font-bold">{new Date(month + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</div>
          <button onClick={() => shiftMonth(1)} className="grid h-8 w-8 place-items-center rounded-full bg-slate-100" aria-label="Next month"><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i}>{d}</div>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {days.map((d, i) => {
            if (!d) return <div key={i} />;
            const k = dayKind(cycle, d, st);
            const style = k === 'logged' ? 'bg-rose-600 text-white' : k === 'predicted' ? 'border-2 border-dashed border-rose-400 text-rose-600' : k === 'ovulation' ? 'bg-sky-500 text-white' : k === 'fertile' ? 'bg-sky-100 text-sky-800' : 'text-slate-700';
            return (
              <button key={d} onClick={() => d <= t && setPicked(d)} className={clsx('num grid aspect-square place-items-center rounded-full text-[13px] font-semibold', style, d === t && 'ring-2 ring-slate-900 ring-offset-1', d > t && !k && 'text-slate-300')}>{Number(d.slice(8))}</button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
          <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-full bg-rose-600" />Period</span>
          <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-full border-2 border-dashed border-rose-400" />Expected</span>
          <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-full bg-sky-100" />Fertile</span>
          <span className="flex items-center gap-1"><i className="h-3 w-3 rounded-full bg-sky-500" />Ovulation</span>
        </div>
      </Card>

      {st.hasData && (
        <>
          <SectionTitle>Next 3 cycles</SectionTitle>
          <div className="card overflow-hidden">
            {st.upcoming.map((d, i) => (
              <div key={d} className={clsx('flex items-center justify-between px-4 py-3 text-[13.5px]', i && 'border-t border-slate-100')}>
                <span>{longDate(d)}</span><span className="text-slate-400">{i === 0 && st.phase === 'late' ? 'overdue' : relDay(d)}</span>
              </div>
            ))}
          </div>
          <Card className="space-y-3 p-4">
            <div className="text-[12.5px] text-slate-500">{learned.learned ? `Learned from your last ${learned.samples + 1} periods` : 'Using a typical 28-day cycle until you log more periods'}{vary ? ` · varies by ±${vary} days` : ''}.</div>
            <div className="flex items-center gap-2">
              <span className="w-28 text-[12.5px] font-semibold text-slate-600">Cycle length</span>
              <input type="number" min={18} max={50} className="field !py-2" placeholder={`${st.cycleLen} (auto)`} value={cycle?.cycleLength ?? ''} onChange={e => update(d => { d.cycle = { ...(d.cycle ?? { periods: [] }), cycleLength: e.target.value ? Number(e.target.value) : undefined }; })} />
            </div>
            <div className="flex items-center gap-2">
              <span className="w-28 text-[12.5px] font-semibold text-slate-600">Period length</span>
              <input type="number" min={1} max={10} className="field !py-2" placeholder={`${st.periodLen} (auto)`} value={cycle?.periodLength ?? ''} onChange={e => update(d => { d.cycle = { ...(d.cycle ?? { periods: [] }), periodLength: e.target.value ? Number(e.target.value) : undefined }; })} />
            </div>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-rose-600" checked={!!cycle?.remind} onChange={e => update(d => { d.cycle = { ...(d.cycle ?? { periods: [] }), remind: e.target.checked }; })} /> Discreet reminder 2 days before (“Cycle reminder”)</label>
            <div className="flex items-center gap-2">
              <span className="w-28 text-[12.5px] font-semibold text-slate-600">Add a past period</span>
              <input type="date" max={t} className="field !py-2" value={backDate} onChange={e => setBackDate(e.target.value)} />
              <button disabled={!backDate} onClick={() => { set(c => logStart(c, backDate)); setBackDate(''); }} className="pressable h-10 rounded-xl bg-slate-900 px-3 text-[12.5px] font-semibold text-white disabled:opacity-30">Add</button>
            </div>
          </Card>
        </>
      )}

      {picked && (
        <Sheet open onClose={() => setPicked(null)} title={longDate(picked)}>
          {(() => {
            const k = dayKind(cycle, picked, st);
            return (
              <div className="space-y-2.5">
                {k === 'logged' ? (
                  <>
                    <Button full onClick={() => { set(c => logEnd(c, picked)); setPicked(null); }}>Period ended on this day</Button>
                    <Button full variant="danger" onClick={() => { set(c => removePeriodAt(c, picked, st.periodLen)); setPicked(null); }}>Remove this period</Button>
                  </>
                ) : (
                  <>
                    <Button full onClick={() => { set(c => logStart(c, picked)); setPicked(null); }}>Period started on this day</Button>
                    {st.onPeriod || (st.lastStart && picked > st.lastStart && picked <= addDays(st.lastStart, 10)) ? <Button full variant="secondary" onClick={() => { set(c => logEnd(c, picked)); setPicked(null); }}>Period ended on this day</Button> : null}
                  </>
                )}
                <p className="text-[12px] text-slate-400">Forgot to log earlier? Tap any past day to add it. Predictions update immediately.</p>
              </div>
            );
          })()}
        </Sheet>
      )}
    </>
  );
}
