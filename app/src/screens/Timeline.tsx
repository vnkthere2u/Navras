import { useMemo, useState } from 'react';
import { useStore, type Route } from '../lib/store';
import { focusItem, buildTimeline } from '../lib/timeline';
import { section } from '../lib/sections';
import { ampm, relDay, todayIso, daysUntil } from '../lib/format';
import { Screen, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { Amt } from '../components/Amt';
import { EventSheet } from '../components/EventSheet';

/** Everything coming up, day by day, for the next 30 days. */
export function Timeline() {
  const data = useStore(s => s.data);
  const go = useStore(s => s.go);
  const [evt, setEvt] = useState<{ id: string; occ?: string } | null>(null);
  const items = useMemo(() => buildTimeline(data, 30), [data]);
  const days = useMemo(() => {
    const m = new Map<string, typeof items>();
    for (const it of items) m.set(it.date < todayIso() ? todayIso() : it.date, [...(m.get(it.date < todayIso() ? todayIso() : it.date) ?? []), it]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [items]);
  return (
    <Screen lead="Coming" title="up" subtitle="Day by day, for the next 30 days.">
      {days.length === 0 && <div className="px-3 text-[13px] text-[#6E675D]">Nothing scheduled.</div>}
      {days.map(([day, list]) => (
        <div key={day}>
          <div className="px-3 pt-2 pb-1 text-[14px] font-bold first-letter:uppercase">{relDay(day)} <span className="font-medium text-[#6E675D]">· {new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span></div>
          <Ledger>
            {list.map(it => {
              const overdue = (daysUntil(it.date) ?? 0) < 0;
              return (
                <LedgerRow key={it.key} onClick={() => (it.eventId ? setEvt({ id: it.eventId, occ: it.occurrence }) : (focusItem(it), go({ name: it.ref?.route ?? it.section } as Route)))} name={it.title}
                  detail={<>{overdue ? <span className="text-[#B4441C]">Overdue · </span> : ''}{it.eventId ? 'Calendar' : section(it.section).label} · {it.detail}{it.time ? ` · ${it.section === 'travel' ? it.time : ampm(it.time)}` : ''}</>}
                  tag={it.source?.sample ? <SampleTag /> : undefined}
                  amount={it.amount != null ? <Amt amount={it.amount} currency={it.currency} /> : undefined}
                  amountClass={overdue ? 'text-[#B4441C]' : undefined} />
              );
            })}
          </Ledger>
        </div>
      ))}
      {evt && <EventSheet id={evt.id} occurrence={evt.occ} onClose={() => setEvt(null)} />}
    </Screen>
  );
}
