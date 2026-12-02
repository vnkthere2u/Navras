import { useState } from 'react';
import { Plane, ExternalLink } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { relDay, shortDate, timeOf, todayIso, longDate } from '../lib/format';
import { Screen, SectionTitle, Empty, Button, Ledger, LedgerRow, SampleTag } from '../components/ui';
import { DetailSheet } from '../components/Detail';
import type { Trip } from '../lib/types';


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
    <Screen lead="Trips" title="coming up" accent={meta}>
      {trips.length === 0 ? (
        <Empty icon={<Plane size={26} />} title="No trips yet" body="Booking emails from any airline, IRCTC, hotel or travel site show up here with PNR and check-in times." />
      ) : (
        <>
          {next && (
            <button onClick={() => setOpen(next)} className="pressable rise relative block w-full overflow-hidden rounded-[28px] p-5 text-left" style={{ background: meta.pastel }}>
              <div className="flex items-center justify-between">
                <span className="kicker !text-[#191714]">{relDay(next.start)}</span>
                <span className="kicker !text-[#191714]/70">{next.carrier} {next.number}</span>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <div><div className="serif text-[46px] leading-none">{next.from ?? '—'}</div><div className="num mt-1 text-[13px] font-semibold">{timeOf(next.start)}</div></div>
                <div className="flex flex-1 flex-col items-center px-3">
                  <div className="kicker !text-[#191714]/60">{duration(next.start, next.end)}</div>
                  <div className="relative my-1.5 w-full border-t-[1.5px] border-dashed border-[#191714]/50"><Plane size={16} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#C9D9EE]" /></div>
                  <div className="kicker !text-[#191714]/60">{shortDate(next.start)}</div>
                </div>
                <div className="text-right"><div className="serif text-[46px] leading-none">{next.to ?? '—'}</div><div className="num mt-1 text-[13px] font-semibold">{timeOf(next.end)}</div></div>
              </div>
              <div className="mt-4 flex justify-between border-t-[1.5px] border-dashed border-[#191714]/30 pt-3">
                <div><div className="kicker !text-[#191714]/60">PNR</div><div className="serif text-[20px]">{next.pnr ?? '—'}</div></div>
                <div className="text-center"><div className="kicker !text-[#191714]/60">Seat</div><div className="serif text-[20px]">{next.seat ?? '—'}</div></div>
                <div className="text-right"><div className="kicker !text-[#191714]/60">Check-in</div><div className="serif text-[20px]">{next.mode === 'flight' ? relDay(new Date(+new Date(next.start) - 48 * 3600e3).toISOString().slice(0, 10)) : '—'}</div></div>
              </div>
            </button>
          )}
          <SectionTitle action={<span>When</span>}>Upcoming</SectionTitle>
          <Ledger>
            {upcoming.map(x => (
              <LedgerRow key={x.id} onClick={() => setOpen(x)} name={x.title}
                detail={<>{x.mode}{x.carrier ? ` · ${x.carrier}` : ''}{x.pnr ? ` · PNR ${x.pnr}` : ''}</>}
                tag={x.source.sample ? <SampleTag /> : undefined}
                amount={<>{shortDate(x.start)}{timeOf(x.start) ? <span className="text-[13px] text-[#6E675D]"> {timeOf(x.start)}</span> : ''}</>} />
            ))}
          </Ledger>
          {upcoming.length === 0 && <div className="px-3 text-[13px] text-[#6E675D]">No upcoming trips</div>}
          {past.length > 0 && (<>
            <SectionTitle>Past trips</SectionTitle>
            <Ledger>{past.slice(0, 6).map(x => <LedgerRow key={x.id} onClick={() => setOpen(x)} name={<span className="text-[#6E675D]">{x.title}</span>} detail={x.mode} amount={<span className="text-[#6E675D]">{shortDate(x.start)}</span>} />)}</Ledger>
          </>)}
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
