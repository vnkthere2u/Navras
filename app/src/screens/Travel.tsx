import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Plane, TrainFront, ExternalLink, Luggage, Ticket, History, Copy, Check, FileUp, Plus } from 'lucide-react';
import { useStore } from '../lib/store';
import { section } from '../lib/sections';
import { relDay, shortDate, timeOf, ticketTime, todayIso, longDate, localIso } from '../lib/format';
import { cityOf } from '../lib/ingest/airports';
import { fmtMinutes, legsOf, tripUpcoming, tripNextDate, journeysOf } from '../lib/ingest/flights';
import { Screen, SectionTitle, Empty, Button, Ledger, LedgerRow, SampleTag, Segmented, Sheet } from '../components/ui';
import { EventForm } from '../components/EventForm';
import { TicketsList, TicketSheet, ticketUpcoming, Codes, QrImage } from '../components/Tickets';
import { Form as QuickForm } from '../components/QuickAdd';
import { DetailSheet } from '../components/Detail';
import { Amt } from '../components/Amt';
import { DocFiles } from '../components/Records';
import { ShareButton } from '../components/ShareButton';
import { tripPackage } from '../lib/sharebuild';
import type { FlightLeg, Trip } from '../lib/types';
import { takeFocus } from '../lib/search';

/** What a booking's reference is called: a PNR for a flight/train/bus, a confirmation number for a hotel. */
export const refName = (m: Trip['mode']) => (m === 'hotel' ? 'Confirmation' : m === 'event' ? 'Booking' : 'PNR');


/** City for an airport code; for a railway station, its printed name (Sealdah, New Delhi). */
const placeOf = (code: string, name?: string) => (cityOf(code) !== code ? cityOf(code) : name ?? code);
const nowLocal = () => { const d = new Date(); return `${localIso(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const dayLabel = (iso?: string) => { const d = new Date(`${(iso ?? '').slice(0, 10)}T12:00:00`); return isNaN(+d) ? 'Date not known' : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); };
const plusDays = (a?: string, b?: string) => (a && b ? Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5) || 0 : 0);
const STATUS: Record<string, { label: string; cls: string }> = {
  changed: { label: 'Schedule changed', cls: 'bg-[#F3D9A4] text-[#7A4B00]' },
  cancelled: { label: 'Cancelled', cls: 'bg-[#F6D3C8] text-[#B4441C]' }
};

function StatusChip({ status }: { status?: Trip['status'] }) {
  const s = status && STATUS[status];
  return s ? <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-bold', s.cls)}>{s.label}</span> : null;
}

function Copyable({ text, mono = true }: { text: string; mono?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }); }}
      className={clsx('pressable inline-flex items-center gap-1.5 font-bold', mono && 'font-mono tracking-wide')}>
      {text}{done ? <Check size={13} className="text-[#2F6B2A]" /> : <Copy size={13} className="text-[#6E675D]" />}
    </button>
  );
}

/** One flight leg as a timeline: departure, flight, arrival. */
function LegBlock({ l, first }: { l: FlightLeg; first?: boolean }) {
  const extra = plusDays(l.depart, l.arrive);
  return (
    <div className={clsx('relative', !first && 'mt-4 border-t border-dashed border-[#191714]/15 pt-4')}>
      <div className="mb-2 flex items-center justify-between">
        <span className="kicker !text-[#191714]">{dayLabel(l.depart)}</span>
        <span className="kicker">{[l.carrier, l.number].filter(Boolean).join(' · ')}</span>
      </div>
      <div className={clsx('grid grid-cols-[74px_18px_1fr] gap-x-2', l.cancelled && 'opacity-50 line-through')}>
        <div className="num whitespace-nowrap text-[16px] font-bold leading-tight">{ticketTime(l.depart)}</div>
        <div className="flex flex-col items-center pt-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-[#191714]" /><span className="my-1 w-px flex-1 bg-[#191714]/25" /></div>
        <div className="pb-3">
          <div className="text-[15px] font-bold leading-tight">{placeOf(l.from, l.fromName)} <span className="text-[#6E675D]">{l.from}</span></div>
          <div className="text-[12px] font-medium text-[#6E675D]">{[l.fromName, l.fromTerminal && `Terminal ${l.fromTerminal}`].filter(Boolean).join(' · ')}</div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11.5px] font-semibold">
            {l.minutes != null && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{fmtMinutes(l.minutes)}</span>}
            {l.cabin && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{l.cabin}</span>}
            {l.aircraft && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{l.aircraft}</span>}
            {l.meal && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{l.meal}</span>}
            {l.quota && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{l.quota} quota</span>}
            {l.distanceKm != null && <span className="rounded-full bg-[#191714]/[.06] px-2 py-0.5">{l.distanceKm.toLocaleString('en-IN')} km</span>}
            {l.seat && <span className="rounded-full bg-[#C9D9EE] px-2 py-0.5">Seat {l.seat}</span>}
          </div>
        </div>
        <div className="num whitespace-nowrap text-[16px] font-bold leading-tight">{l.arrive ? ticketTime(l.arrive) : '—'}{extra > 0 && <sup className="ml-0.5 text-[10px] text-[#B4441C]">+{extra}</sup>}</div>
        <div className="flex justify-center pt-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#191714]" /></div>
        <div>
          <div className="text-[15px] font-bold leading-tight">{placeOf(l.to, l.toName)} <span className="text-[#6E675D]">{l.to}</span></div>
          <div className="text-[12px] font-medium text-[#6E675D]">{[l.toName, l.toTerminal && `Terminal ${l.toTerminal}`].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      {l.cancelled && <div className="mt-2 text-[12px] font-bold text-[#B4441C]">This flight was cancelled</div>}
    </div>
  );
}

/** Pastel boarding pass for the very next flight. */
function NextPass({ t, l, onOpen }: { t: Trip; l: FlightLeg; onOpen: () => void }) {
  const meta = section('travel');
  const checkIn = new Date(+new Date(l.depart || 0) - 48 * 3600e3);
  const open = Date.now() >= +checkIn;
  return (
    <button onClick={onOpen} className="pressable rise relative block w-full overflow-hidden rounded-[28px] p-5 text-left" style={{ background: meta.pastel }}>
      <div className="flex items-center justify-between gap-2">
        <span className="kicker !text-[#191714]">{t.sharedBy ? `${t.sharedBy}'s flight · ` : ''}{relDay(l.depart)} · {dayLabel(l.depart)}</span>
        <span className="flex items-center gap-1.5"><StatusChip status={t.status} /><span className="kicker !text-[#191714]/70">{l.number}</span></span>
      </div>
      <div className="mt-4 flex items-center justify-between">
        <div><div className="serif text-[clamp(30px,11vw,44px)] leading-none">{l.from}</div><div className="mt-1 text-[12px] font-semibold">{placeOf(l.from, l.fromName)}</div><div className="num text-[15px] font-bold">{ticketTime(l.depart)}</div></div>
        <div className="flex min-w-0 flex-1 flex-col items-center px-2 text-center">
          <div className="kicker !text-[#191714]/60">{fmtMinutes(l.minutes)}</div>
          <div className="relative my-1.5 w-full border-t-[1.5px] border-dashed border-[#191714]/50">{t.mode === 'train' ? <TrainFront size={16} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" style={{ background: meta.pastel }} /> : <Plane size={16} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" style={{ background: meta.pastel }} />}</div>
          <div className="kicker !text-[#191714]/60">{l.carrier ?? t.carrier}</div>
        </div>
        <div className="text-right"><div className="serif text-[clamp(30px,11vw,44px)] leading-none">{l.to}</div><div className="mt-1 text-[12px] font-semibold">{placeOf(l.to, l.toName)}</div><div className="num text-[15px] font-bold">{l.arrive ? ticketTime(l.arrive) : '—'}{plusDays(l.depart, l.arrive) > 0 && <sup className="text-[10px]">+{plusDays(l.depart, l.arrive)}</sup>}</div></div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-2 gap-y-3 border-t-[1.5px] min-[330px]:grid-cols-4 border-dashed border-[#191714]/30 pt-3">
        <PassCell k="PNR" v={l.pnr ?? t.pnr?.split(',')[0] ?? '—'} />
        {t.mode === 'train' ? (<>
          <PassCell k="Class" v={l.cabin?.match(/\(([^)]+)\)/)?.[1] ?? l.cabin ?? '—'} />
          <PassCell k="Berth" v={t.passengers?.[0]?.seat?.replace(/ · /g, ' ') ?? t.passengers?.[0]?.status ?? '—'} />
          <PassCell k="Travellers" v={String(t.passengers?.length || '—')} right />
        </>) : (<>
          <PassCell k="Terminal" v={l.fromTerminal ?? '—'} />
          <PassCell k="Seat" v={l.seat ?? t.passengers?.[0]?.seat ?? '—'} />
          <PassCell k="Check-in" v={open ? 'Open' : relDay(localIso(checkIn))} right />
        </>)}
      </div>
      {(() => { const b = l.baggage ?? t.baggage; return b && (b.cabin || b.checked) ? (
        <div className="mt-3 flex items-center gap-2 text-[12px] font-semibold text-[#191714]/75"><Luggage size={14} />{[b.cabin && `Cabin ${b.cabin}`, b.checked && `Checked ${b.checked}`].filter(Boolean).join(' · ')}</div>
      ) : null; })()}
    </button>
  );
}
/** Baggage allowance of one journey: cabin, checked, personal item. */
const BagRow = ({ b }: { b: NonNullable<FlightLeg['baggage']> }) => (
  <div className="mt-2 grid grid-cols-3 gap-1.5">
    {([['Cabin', b.cabin], ['Checked', b.checked], ['Personal', b.personal]] as const).map(([k, v]) => (
      <div key={k} className="rounded-xl bg-white/70 px-2 py-1.5"><div className="kicker flex items-center gap-1 !text-[10px]"><Luggage size={11} />{k}</div><div className="mt-0.5 text-[12px] font-bold leading-tight">{v ?? '—'}</div></div>
    ))}
  </div>
);
const PassCell = ({ k, v, right }: { k: string; v: ReactNode; right?: boolean }) => (
  <div className={clsx('min-w-0', right && 'min-[330px]:text-right')}><div className="kicker !text-[#191714]/60">{k}</div><div className="serif text-[17px] break-words">{v}</div></div>
);

function TripCard({ t, onOpen }: { t: Trip; onOpen: () => void }) {
  const legs = legsOf(t);
  return (
    <button onClick={onOpen} className="pressable rise block w-full rounded-[24px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04),0_10px_28px_-20px_rgba(80,50,30,.28)]">
      <div className="text-[16px] font-bold leading-snug">{t.title}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] font-medium text-[#6E675D]">
        <span>{shortDate(t.start)}{t.end && t.end.slice(0, 10) !== (t.start ?? '').slice(0, 10) ? ` – ${shortDate(t.end)}` : ''}{t.pnr ? ` · ${refName(t.mode)} ${t.pnr}` : ''}</span>
        <StatusChip status={t.status} />{t.source.sample && <SampleTag />}
      </div>
      {legs.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {legs.map((l, i) => (
            <div key={i} className={clsx('flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]', l.cancelled && 'line-through opacity-50')}>
              <span className="w-14 shrink-0 font-mono text-[11.5px] font-bold text-[#6E675D]">{l.number ?? t.mode}</span>
              <span className="font-bold">{l.from}</span><span className="num text-[#6E675D]">{ticketTime(l.depart)}</span>
              <span className="text-[#6E675D]">→</span>
              <span className="font-bold">{l.to}</span><span className="num text-[#6E675D]">{l.arrive ? ticketTime(l.arrive) : ''}</span>
              <span className="ml-auto text-[12px] text-[#6E675D]">{l.pnr && t.pnr?.includes(',') ? <span className="mr-1.5 font-mono">{l.pnr}</span> : null}{shortDate(l.depart)}</span>
            </div>
          ))}
        </div>
      )}
    </button>
  );
}

export function Travel() {
  const trips = useStore(s => s.data.trips);
  const update = useStore(s => s.update);
  const [openId, setOpenId] = useState<string | null>(() => takeFocus(useStore.getState().data.trips)?.id ?? null);
  // Trips or Tickets (movies, concerts, events). Opened on Tickets when a ticket was tapped elsewhere.
  const [ticketId, setTicketId] = useState<string | null>(() => takeFocus(useStore.getState().data.tickets ?? [])?.id ?? null);
  const [tab, setTab] = useState<'trips' | 'tickets'>(() => { const v = sessionStorage.getItem('navras.travelTab'); sessionStorage.removeItem('navras.travelTab'); return v === 'tickets' || ticketId ? 'tickets' : 'trips'; });
  const [adding, setAdding] = useState(false);
  const [addingTrip, setAddingTrip] = useState(false);
  const tickets = useStore(s => s.data.tickets ?? []);
  const ticket = tickets.find(x => x.id === ticketId) ?? null;
  const open = trips.find(x => x.id === openId) ?? null;
  const meta = section('travel');
  const t = todayIso();
  const now = nowLocal();
  const upcoming = trips.filter(x => tripUpcoming(x, t)).sort((a, b) => tripNextDate(a, t).localeCompare(tripNextDate(b, t)));
  const past = trips.filter(x => !tripUpcoming(x, t)).sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  // The very next flight leg across all upcoming trips.
  const next = upcoming.filter(x => x.status !== 'cancelled' && (x.mode === 'flight' || x.mode === 'train'))
    .flatMap(x => legsOf(x).filter(l => !l.cancelled && !!l.depart && l.depart >= now.slice(0, l.depart.length > 10 ? 16 : 10)).map(l => ({ t: x, l })))
    .sort((a, b) => a.l.depart.localeCompare(b.l.depart))[0];

  return (
    <Screen lead={tab === 'tickets' ? 'Events &' : 'Trips'} title={tab === 'tickets' ? 'tickets' : 'coming up'} accent={meta}>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'trips', label: 'Trips & stays' }, { value: 'tickets', label: `Events${tickets.filter(x => ticketUpcoming(x)).length ? ` (${tickets.filter(x => ticketUpcoming(x)).length})` : ''}` }]} />
      {tab === 'tickets' ? (<>
        <button onClick={() => setAdding(true)} className="pressable flex w-full items-center justify-center gap-2 rounded-2xl bg-[#191714] py-3 text-[14px] font-bold text-white"><Plus size={17} /> Add event · attach ticket PDF or photo</button>
        <TicketsList onOpen={setTicketId} />
      </>) : (<>
        <button onClick={() => setAddingTrip(true)} className="pressable flex w-full items-center justify-center gap-2 rounded-2xl bg-[#191714] py-3 text-[14px] font-bold text-white"><Plus size={17} /> Add trip or stay · attach ticket PDF or photo</button>
        {trips.length === 0 ? (
        <Empty icon={<Plane size={26} />} title="No trips yet" body="Flight, train, bus and hotel bookings from your email show up here with every flight, PNR, seat and boarding-pass code. You can also share a ticket or booking (PDF or photo) to Navras, or tap Add trip and attach it." />
      ) : (
        <>
          {next && <NextPass t={next.t} l={next.l} onOpen={() => setOpenId(next.t.id)} />}
          <SectionTitle action={<span>{upcoming.length}</span>}>Upcoming</SectionTitle>
          {upcoming.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">No upcoming trips</div> : (
            <div className="space-y-2.5">{upcoming.map(x => <TripCard key={x.id} t={x} onOpen={() => setOpenId(x.id)} />)}</div>
          )}
          {past.length > 0 && (<>
            <SectionTitle>Past trips</SectionTitle>
            <Ledger>{past.slice(0, 8).map(x => <LedgerRow key={x.id} onClick={() => setOpenId(x.id)} name={<span className="text-[#6E675D]">{x.title}</span>} detail={[x.mode === 'hotel' ? 'hotel stay' : x.mode, x.pnr && `${refName(x.mode)} ${x.pnr}`].filter(Boolean).join(' · ')} amount={<span className="text-[#6E675D]">{shortDate(x.start)}</span>} />)}</Ledger>
          </>)}
        </>
        )}
      </>)}
      {ticket && <TicketSheet t={ticket} onClose={() => setTicketId(null)} />}
      {addingTrip && <Sheet open onClose={() => setAddingTrip(false)} title="Add trip or stay"><QuickForm kind="trip" done={() => setAddingTrip(false)} /></Sheet>}
      {adding && <Sheet open onClose={() => setAdding(false)} title="Add event"><EventForm onDone={() => setAdding(false)} /></Sheet>}
      {open && <TripSheet t={open} onClose={() => setOpenId(null)} onDelete={() => update(d => { d.trips = d.trips.filter(x => x.id !== open.id); })} />}
    </Screen>
  );
}

function TripSheet({ t, onClose, onDelete }: { t: Trip; onClose: () => void; onDelete: () => void }) {
  const meta = section('travel');
  const legs = legsOf(t);
  const people = t.passengers ?? [];
  const b = t.baggage;
  return (
    <DetailSheet open onClose={onClose} title={t.title}
      header={<>
        {(t.status === 'changed' || t.status === 'cancelled') && <div className="mb-3"><StatusChip status={t.status} /></div>}
        {legs.length > 0 ? journeysOf(legs).map((g, gi, all) => {
          const pnr = g.find(l => l.pnr)?.pnr ?? (all.length === 1 || !t.pnr?.includes(',') ? t.pnr : undefined);
          const airlines = [...new Set(g.map(l => l.carrier).filter(Boolean))].join(' + ');
          const tix = g.find(l => l.etickets?.length)?.etickets;
          const back = all.length === 2 && gi === 1 && g[g.length - 1].to === all[0][0].from;
          const bag = g.find(l => l.baggage)?.baggage;
          return (
            <div key={gi} className="mb-3 rounded-2xl p-4" style={{ background: meta.soft }}>
              {all.length > 1 && (
                <div className="mb-3 border-b border-[#191714]/10 pb-3">
                  <div className="kicker !text-[#191714]">{back ? 'Return' : all.length === 2 ? 'Outbound' : `Journey ${gi + 1}`} · {placeOf(g[0].from, g[0].fromName)} → {placeOf(g[g.length - 1].to, g[g.length - 1].toName)}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[12px] font-semibold">
                    {airlines && <span className="rounded-full bg-white px-2 py-0.5">{airlines}</span>}
                    {pnr && <span className="rounded-full bg-white px-2 py-0.5">PNR <Copyable text={pnr} /></span>}
                    {tix?.map(x => <span key={x} className="rounded-full bg-white px-2 py-0.5">E-ticket <Copyable text={x} /></span>)}
                  </div>
                  {bag && <BagRow b={bag} />}
                </div>
              )}
              {all.length === 1 && bag && <div className="mb-3 border-b border-[#191714]/10 pb-3"><BagRow b={bag} /></div>}
              {g.map((l, i) => <LegBlock key={i} l={l} first={i === 0} />)}
            </div>
          );
        }) : null}
        {people.length > 0 && (
          <div className="mb-4 rounded-2xl bg-white p-4 ring-1 ring-[#191714]/[.06]">
            <div className="kicker mb-2 flex items-center gap-1.5"><Ticket size={13} /> {t.mode === 'train' ? 'Passengers & berths' : 'Passengers & e-tickets'}</div>
            {people.map((p, i) => (
              <div key={i} className="flex items-center justify-between gap-2 border-b border-[#EAE2D7] py-2 last:border-0">
                <span className="min-w-0 text-[14px] font-bold">{p.name}{p.age ? <span className="ml-1.5 text-[12px] font-semibold text-[#6E675D]">{p.age}{p.gender ? ` ${p.gender}` : ''}</span> : null}{p.seat && t.mode !== 'train' ? <span className="ml-1.5 text-[12px] text-[#6E675D]">seat {p.seat}</span> : null}</span>
                {t.mode === 'train' ? (
                  <span className="shrink-0 text-right text-[12.5px] font-bold">
                    <span className={clsx('mr-1.5 rounded-full px-2 py-0.5 text-[11px]', p.status === 'Confirmed' ? 'bg-[#D8EBD3] text-[#2F6B2A]' : 'bg-[#F3D9A4] text-[#7A4B00]')}>{p.status ?? '—'}</span>
                    {p.seat ?? ''}{p.bookedStatus ? <span className="block text-[11px] font-medium text-[#6E675D]">booked as {p.bookedStatus}</span> : null}
                  </span>
                ) : p.etickets?.length ? <span className="flex flex-col items-end gap-0.5 text-[13px]">{p.etickets.map(x => <Copyable key={x} text={x} />)}</span>
                  : p.eticket ? <span className="text-[13px]"><Copyable text={p.eticket} /></span> : <span className="text-[12px] text-[#6E675D]">no e-ticket no.</span>}
              </div>
            ))}
          </div>
        )}
        {t.codes?.length ? <div className="mb-4">{t.codes.length > 1 ? <Codes codes={t.codes} hint={t.mode === 'flight' ? 'Show this at check-in, security and the gate' : 'Show this when asked for your ticket'} /> : <QrImage file={t.codes[0]} hint={t.mode === 'flight' ? 'Show this at check-in, security and the gate' : 'Show this when asked for your ticket'} label={t.codes[0].label ?? (t.mode === 'flight' ? 'Boarding pass' : 'Ticket code')} />}</div> : null}
        {t.files?.length ? <DocFiles files={t.files} title="Tickets & documents" /> : null}
        {b && (b.cabin || b.checked || b.personal) && (
          <div className="mb-4 grid grid-cols-3 gap-2">
            {([['Cabin', b.cabin], ['Checked', b.checked], ['Personal item', b.personal]] as const).map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-[#191714]/[.04] p-3"><div className="kicker flex items-center gap-1"><Luggage size={12} />{k}</div><div className="mt-1 text-[13px] font-bold leading-tight">{v ?? '—'}</div></div>
            ))}
          </div>
        )}
      </>}
      rows={[
        [refName(t.mode), t.pnr ? (t.pnr.includes(',') ? <span className="flex flex-col items-end gap-1">{t.pnr.split(/\s*,\s*/).map(x => <Copyable key={x} text={x} />)}</span> : <Copyable text={t.pnr} />) : undefined],
        ['Train', t.mode === 'train' ? [t.number, t.carrier].filter(Boolean).join(' · ') || undefined : undefined],
        [t.mode === 'train' ? 'Transaction ID' : 'Booking no.', t.bookingNo && t.bookingNo !== t.pnr ? <Copyable text={t.bookingNo} /> : undefined],
        ['Booked via', t.provider],
        ['Fare paid', t.amount ? <Amt inline amount={t.amount} currency={t.currency} /> : undefined],
        ...(t.mode === 'hotel' && t.to ? [['Where', t.to]] as [string, ReactNode][] : []),
        ...(legs.length ? [] : [[t.mode === 'hotel' ? 'Check-in' : 'Starts', `${longDate(t.start)} ${timeOf(t.start)}`], [t.mode === 'hotel' ? 'Check-out' : 'Ends', t.end ? `${longDate(t.end)} ${timeOf(t.end)}` : undefined]] as [string, ReactNode][]),
        ['Type', <span className="capitalize">{t.mode === 'hotel' ? 'Hotel stay' : t.mode}</span>]
      ]}
      source={t.source}
      move={{ type: 'trip', id: t.id, current: 'travel' }}
      actions={<>
        {t.updates?.length ? (
          <div className="rounded-2xl bg-[#F3D9A4]/50 p-4">
            <div className="kicker mb-2 flex items-center gap-1.5 !text-[#191714]"><History size={13} /> Updates from later emails</div>
            {t.updates.slice().reverse().map((u, i) => <div key={i} className="py-1 text-[13px]"><b>{u.note}</b> <span className="text-[#6E675D]">· {shortDate(u.at.slice(0, 10))}</span></div>)}
          </div>
        ) : null}
        {t.checkInUrl && <Button full onClick={() => window.open(t.checkInUrl, '_blank')}><ExternalLink size={16} /> Web check-in</Button>}
        {(t.mode === 'flight' || t.mode === 'train') && <UpdateFromTicket id={t.id} />}
        <ShareButton build={() => tripPackage(t)} files={t.files} />
      </>}
      onDelete={onDelete} />
  );
}

/** Pick the ticket / itinerary PDF (or a photo of it): it is read on this phone and this trip
 *  takes every detail from it — per-flight PNR, e-tickets, baggage, times. */
function UpdateFromTicket({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const pick = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'application/pdf,.pdf';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      setBusy(true);
      const ok = await useStore.getState().updateTripFromFile(id, f).catch(() => false);
      setBusy(false);
      useStore.getState().toast(ok ? 'Trip updated from the ticket' : 'No flights found in that file', ok ? 'ok' : 'err');
    };
    inp.click();
  };
  return <Button full variant="secondary" disabled={busy} onClick={pick}><FileUp size={16} /> {busy ? 'Reading the ticket…' : 'Update from ticket PDF'}</Button>;
}
