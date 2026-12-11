import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useStore, type Route } from '../lib/store';
import { focusItem, buildTimeline, type TimelineItem } from '../lib/timeline';
import { section } from '../lib/sections';
import { ampm, todayIso, addDays, relDay } from '../lib/format';
import { Screen, Ledger, LedgerRow, SampleTag, Segmented } from '../components/ui';
import { Amt } from '../components/Amt';
import { EventSheet } from '../components/EventSheet';
import { takeFocus } from '../lib/search';
import { localParts } from '../lib/calendar';

const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dow = (d: string) => new Date(`${d}T12:00:00`).getDay();
const short = (t: string) => t.replace(/ (?:Bank|Limited|Ltd\.?)\b/g, '').replace(/^Pay /, '');

/** Month (default) or week view of everything dated: dues, EMIs, renewals, trips, birthdays, reminders. */
export function CalendarView() {
  const data = useStore(s => s.data);
  const go = useStore(s => s.go);
  const today = todayIso();
  // Opened from search: show that event and its day.
  const [focused] = useState(() => takeFocus(data.events ?? []));
  const [evt, setEvt] = useState<{ id: string; occ?: string } | null>(focused ? { id: focused.id } : null);
  const focusDay = focused ? localParts(focused.start).date : today;
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState(focusDay);          // any day inside the shown month/week
  const [sel, setSel] = useState(focusDay);

  // Visible grid: whole weeks covering the month, or the single week.
  const { start, days } = useMemo(() => {
    if (mode === 'week') { const s = addDays(cursor, -dow(cursor)); return { start: s, days: 7 }; }
    const [y, m] = cursor.split('-').map(Number);
    const first = iso(y, m - 1, 1);
    const s = addDays(first, -dow(first));
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const e = addDays(last, 6 - dow(last));
    return { start: s, days: Math.round((Date.parse(e) - Date.parse(s)) / 864e5) + 1 };
  }, [mode, cursor]);

  const byDay = useMemo(() => {
    const m = new Map<string, TimelineItem[]>();
    for (const it of buildTimeline(data, days - 1, start, true)) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [data, start, days]);

  const month = cursor.slice(0, 7);
  const title = mode === 'month'
    ? new Date(`${cursor.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : `${new Date(`${start}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${new Date(`${addDays(start, 6)}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
  const shift = (n: number) => {
    if (mode === 'week') { const c = addDays(cursor, 7 * n); setCursor(c); setSel(c); return; }
    const [y, m] = cursor.split('-').map(Number);
    const fixed = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    setCursor(fixed); setSel(fixed.slice(0, 7) === today.slice(0, 7) ? today : fixed);
  };
  const selItems = byDay.get(sel) ?? [];

  return (
    <Screen lead="Your" title="calendar" subtitle="Everything with a date, in one place.">
      <Segmented value={mode} onChange={v => setMode(v)} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} />

      <div className="flex items-center justify-between px-1">
        <button onClick={() => shift(-1)} className="pressable grid h-9 w-9 place-items-center rounded-full bg-white" aria-label="Previous"><ChevronLeft size={18} /></button>
        <div className="text-center">
          <div className="display text-[17px] font-bold">{title}</div>
          {!(sel === today && (mode === 'week' ? start <= today && today <= addDays(start, 6) : month === today.slice(0, 7))) && (
            <button onClick={() => { setCursor(today); setSel(today); }} className="text-[11.5px] font-semibold text-[#1F6B5C]">Back to today</button>
          )}
        </div>
        <button onClick={() => shift(1)} className="pressable grid h-9 w-9 place-items-center rounded-full bg-white" aria-label="Next"><ChevronRight size={18} /></button>
      </div>

      {mode === 'week' ? (
        <div className="divide-y divide-[#EDE6DB] rounded-[22px] bg-white px-3 shadow-[0_10px_28px_-20px_rgba(80,50,30,.3)]">
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(start, i);
            const list = byDay.get(d) ?? [];
            return (
              <button key={d} onClick={() => setSel(d)} className={clsx('flex w-full items-start gap-3 py-2.5 text-left', sel === d && 'bg-[#191714]/[.04]')}>
                <span className="w-10 shrink-0 text-center">
                  <span className="block text-[10.5px] font-bold text-[#9A9183] uppercase">{new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}</span>
                  <span className={clsx('mx-auto grid h-7 w-7 place-items-center rounded-full text-[14px] font-bold', d === today && 'bg-[#191714] text-white')}>{Number(d.slice(8))}</span>
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap gap-1 pt-1">
                  {list.length === 0 && <span className="text-[12px] text-[#B5AC9E]">—</span>}
                  {list.map(it => <span key={it.key} className="max-w-full truncate rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold" style={{ background: section(it.section).pastel }}>{it.title}{it.time ? ` · ${it.section === 'travel' ? it.time : ampm(it.time)}` : ''}</span>)}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
      <div className="rounded-[22px] bg-white p-2 shadow-[0_10px_28px_-20px_rgba(80,50,30,.3)]">
        <div className="grid grid-cols-7 pb-1 text-center text-[10.5px] font-bold text-[#9A9183]">{WD.map((w, i) => <div key={i}>{w}</div>)}</div>
        <div className="grid grid-cols-7 gap-px">
          {Array.from({ length: days }, (_, i) => {
            const d = addDays(start, i);
            const list = byDay.get(d) ?? [];
            const out = mode === 'month' && d.slice(0, 7) !== month;
            const max = 2;
            return (
              <button key={d} onClick={() => setSel(d)}
                className={clsx('flex min-w-0 flex-col items-stretch overflow-hidden rounded-xl p-0.5 text-left', 'min-h-[66px]', sel === d ? 'bg-[#191714]/[.07] ring-1 ring-[#191714]/40' : '', out && 'opacity-40')}>
                <span className={clsx('mx-auto grid h-6 w-6 place-items-center rounded-full text-[12px] font-bold', d === today && 'bg-[#191714] text-white')}>{Number(d.slice(8))}</span>
                <span className="mt-0.5 space-y-px">
                  {list.slice(0, max).map(it => {
                    const m = section(it.section);
                    return <span key={it.key} className="block truncate rounded-[5px] px-1 text-[9px] leading-[14px] font-semibold" style={{ background: m.pastel, color: '#191714' }}>{short(it.title)}</span>;
                  })}
                  {list.length > max && <span className="block px-1 text-[9px] font-bold text-[#6E675D]">+{list.length - max} more</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      <div className="px-3 pt-1 text-[14px] font-bold first-letter:uppercase">{relDay(sel)} <span className="font-medium text-[#6E675D]">· {new Date(`${sel}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
      {selItems.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">Nothing on this day.</div> : (
        <Ledger>
          {selItems.map(it => (
            <LedgerRow key={it.key} onClick={() => (it.eventId ? setEvt({ id: it.eventId, occ: it.occurrence }) : (focusItem(it), go({ name: it.ref?.route ?? it.section } as Route)))} name={it.title}
              detail={<><span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: section(it.section).deep }} />{it.eventId ? 'Calendar' : section(it.section).label} · {it.detail}{it.time ? ` · ${it.section === 'travel' ? it.time : ampm(it.time)}` : ''}</>}
              tag={it.source?.sample ? <SampleTag /> : undefined}
              amount={it.amount != null ? <Amt amount={it.amount} currency={it.currency} /> : undefined} />
          ))}
        </Ledger>
      )}
      {evt && <EventSheet id={evt.id} occurrence={evt.occ} onClose={() => setEvt(null)} />}
    </Screen>
  );
}
