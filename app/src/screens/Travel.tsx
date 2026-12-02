import { useState } from 'react';
import clsx from 'clsx';
import { Plane, TrainFront, BedDouble, Ticket, Bus, ExternalLink } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { daysUntil, relDay, shortDate, timeOf, todayIso, longDate } from '../lib/format';
import { Screen, Card, Pill, SectionTitle, Empty, Button, SourceChip } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Trip } from '../lib/types';

const MODE_ICON = { flight: Plane, train: TrainFront, hotel: BedDouble, event: Ticket, bus: Bus };

function duration(a: string, b?: string) {
  if (!b || a.length <= 10 || b.length <= 10) return '';
  const m = Math.round((+new Date(b) - +new Date(a)) / 60000);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function Travel() {
  const trips = useStore(s => s.data.trips);
  const update = useStore(s => s.update);
  const [open, setOpen] = useState<Trip | null>(null);
  const meta = section('travel');
  const t = todayIso();
  const upcoming = trips.filter(x => (x.end ?? x.start).slice(0, 10) >= t).sort((a, b) => a.start.localeCompare(b.start));
  const past = trips.filter(x => (x.end ?? x.start).slice(0, 10) < t).sort((a, b) => b.start.localeCompare(a.start));
  const next = upcoming.find(x => x.mode === 'flight' || x.mode === 'train');

  return (
    <Screen title="Travel" subtitle="Flights, trains, hotels and events" accent={meta}>
      {trips.length === 0 ? (
        <Empty icon={<Plane size={26} />} title="No trips yet" body="Booking emails from any airline, IRCTC, hotel or travel site show up here with PNR and check-in times." />
      ) : (
        <>
          {next && (
            <button onClick={() => setOpen(next)} className="pressable rise relative block w-full overflow-hidden rounded-[26px] p-5 text-left text-white shadow-[0_24px_48px_-24px_rgba(2,132,199,.8)]" style={{ background: 'radial-gradient(120% 140% at 0% 0%,#7DD3FC 0%,transparent 50%),radial-gradient(120% 140% at 100% 100%,#6366F1 0%,transparent 55%),#0284C7' }}>
              <div className="grid-sheen absolute inset-0" />
              <div className="relative">
                <div className="flex items-center justify-between">
                  <Pill className="bg-white/20 text-white">{relDay(next.start)}</Pill>
                  <span className="text-[12px] font-semibold text-white/80">{next.carrier} {next.number}</span>
                </div>
                <div className="mt-5 flex items-center justify-between">
                  <div><div className="text-[34px] leading-none font-bold tracking-tight">{next.from ?? '—'}</div><div className="num mt-1 text-[13px] text-white/80">{timeOf(next.start)}</div></div>
                  <div className="flex flex-1 flex-col items-center px-3">
                    <div className="text-[11px] text-white/70">{duration(next.start, next.end)}</div>
                    <div className="relative my-1 h-px w-full bg-white/40"><Plane size={16} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" /></div>
                    <div className="text-[11px] text-white/70">{shortDate(next.start)}</div>
                  </div>
                  <div className="text-right"><div className="text-[34px] leading-none font-bold tracking-tight">{next.to ?? '—'}</div><div className="num mt-1 text-[13px] text-white/80">{timeOf(next.end)}</div></div>
                </div>
                <div className="mt-5 flex justify-between border-t border-dashed border-white/30 pt-3 text-[12px]">
                  <div><div className="text-white/60">PNR</div><div className="font-mono font-bold tracking-wider">{next.pnr ?? '—'}</div></div>
                  <div className="text-center"><div className="text-white/60">Seat</div><div className="font-bold">{next.seat ?? '—'}</div></div>
                  <div className="text-right"><div className="text-white/60">Check-in</div><div className="font-bold">{next.mode === 'flight' ? relDay(new Date(+new Date(next.start) - 48 * 3600e3).toISOString().slice(0, 10)) : '—'}</div></div>
                </div>
              </div>
            </button>
          )}
          <SectionTitle>Upcoming</SectionTitle>
          <div className="relative space-y-3 pl-5">
            <div className="absolute top-2 bottom-2 left-[7px] w-px bg-gradient-to-b from-sky-300 to-transparent" />
            {upcoming.map((x, i) => {
              const Icon = MODE_ICON[x.mode];
              return (
                <div key={x.id} className={clsx('rise relative', `rise-${Math.min(6, i + 1)}`)}>
                  <div className="absolute top-5 -left-5 h-3.5 w-3.5 rounded-full border-[3px] border-white bg-sky-500 shadow" />
                  <Card onClick={() => setOpen(x)} className="flex items-center gap-3 p-4">
                    <div className="grid h-10 w-10 place-items-center rounded-2xl" style={{ background: meta.soft, color: meta.color }}><Icon size={19} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14.5px] font-semibold">{x.title}</div>
                      <div className="flex items-center gap-2 truncate text-[12px] text-slate-500"><span>{longDate(x.start).replace(/, \d{4}$/, '')}{timeOf(x.start) && ` · ${timeOf(x.start)}`}</span><SourceChip source={x.source} /></div>
                    </div>
                    <Pill tone={(daysUntil(x.start) ?? 99) <= 3 ? 'sky' : 'slate'}>{relDay(x.start)}</Pill>
                  </Card>
                </div>
              );
            })}
            {upcoming.length === 0 && <div className="text-[13px] text-slate-400">No upcoming trips</div>}
          </div>
          {past.length > 0 && (<><SectionTitle>Past</SectionTitle><div className="card overflow-hidden opacity-75">{past.slice(0, 6).map((x, i) => <div key={x.id} className={clsx('flex justify-between px-4 py-3 text-[13.5px]', i && 'border-t border-slate-100')}><span>{x.title}</span><span className="text-slate-400">{shortDate(x.start)}</span></div>)}</div></>)}
        </>
      )}
      {open && (
        <DetailSheet open onClose={() => setOpen(null)} title={open.title}
          rows={[['Type', <span className="capitalize">{open.mode}</span>], ['Carrier', open.carrier], ['Number', open.number], ['PNR / Booking', <span className="font-mono">{open.pnr}</span>], ['Starts', `${longDate(open.start)} ${timeOf(open.start)}`], ['Ends', open.end ? `${longDate(open.end)} ${timeOf(open.end)}` : undefined], ['Seat', open.seat]]}
          source={open.source}
          move={{ type: 'trip', id: open.id, current: 'travel' }}
          actions={open.checkInUrl ? <Button full onClick={() => window.open(open.checkInUrl, '_blank')}><ExternalLink size={16} /> Web check-in</Button> : undefined}
          onDelete={() => update(d => { d.trips = d.trips.filter(x => x.id !== open.id); })} />
      )}
    </Screen>
  );
}
