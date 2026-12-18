import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Clapperboard, Music, Ticket as TicketIcon, MapPin, Smartphone, Trash2, Pencil, ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { useStore } from '../lib/store';
import { loadBlob } from '../lib/vault';
import { relDay, shortDate, ampm, todayIso } from '../lib/format';
import { Sheet, SectionTitle, Empty, Ledger, LedgerRow, SampleTag } from './ui';
import { DocFiles } from './Records';
import { MoneyText } from './Amt';
import type { EventTicket } from '../lib/types';
import { EventForm } from './EventForm';

const ICON = { movie: Clapperboard, concert: Music, show: TicketIcon, sports: Trophy, attraction: TicketIcon, other: TicketIcon };
export const ticketDay = (t: EventTicket) => t.start?.slice(0, 10);
export const ticketTimeOf = (t: EventTicket) => (t.start && t.start.length > 10 ? ampm(t.start.slice(11, 16)) : undefined);
export const ticketUpcoming = (t: EventTicket, today = todayIso()) => t.status !== 'cancelled' && !!t.start && t.start.slice(0, 10) >= today;

/** Tickets & events: what's coming up (with the entry QR), then past ones. */
export function TicketsList({ onOpen }: { onOpen: (id: string) => void }) {
  const tickets = useStore(s => s.data.tickets ?? []);
  const t = todayIso();
  const upcoming = tickets.filter(x => ticketUpcoming(x, t)).sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999'));
  const undated = tickets.filter(x => !x.start && x.status !== 'cancelled');
  const past = tickets.filter(x => x.start && !ticketUpcoming(x, t)).sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  if (!tickets.length) return <Empty icon={<Clapperboard size={26} />} title="No events yet" body="Concert, show, match and movie tickets from your email show up here with the date, venue, seats and entry QR. To add one yourself, tap Add event and attach the ticket PDF or a photo of it." />;
  return (
    <>
      <SectionTitle action={<span>{upcoming.length}</span>}>Coming up</SectionTitle>
      {upcoming.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">Nothing booked</div> : (
        <div className="space-y-2.5">
          {upcoming.map(x => {
            const Icon = ICON[x.kind] ?? TicketIcon;
            return (
              <button key={x.id} onClick={() => onOpen(x.id)} className="pressable flex w-full items-center gap-3 rounded-[22px] bg-white p-4 text-left shadow-[0_10px_28px_-22px_rgba(80,50,30,.35)] ring-1 ring-[#191714]/5">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#C9D9EE]"><Icon size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold">{x.title}{x.source?.sample && <SampleTag />}</span>
                  <span className="block truncate text-[12.5px] text-[#6E675D]">{x.start ? `${relDay(x.start)}${ticketTimeOf(x) ? ` · ${ticketTimeOf(x)}` : ''}` : 'Date not known'}{x.venue ? ` · ${x.venue.split(',')[0]}` : x.provider ? ` · ${x.provider}` : ''}</span>
                </span>
                {x.qr ? <span className="shrink-0 rounded-lg bg-[#191714] px-2 py-1 text-[11px] font-bold text-white">QR</span> : x.ticketsAt === 'app' ? <Smartphone size={16} className="shrink-0 text-[#6E675D]" /> : null}
              </button>
            );
          })}
        </div>
      )}
      {undated.length > 0 && (<>
        <SectionTitle>Date not in the email yet</SectionTitle>
        <Ledger>{undated.map(x => <LedgerRow key={x.id} onClick={() => onOpen(x.id)} name={x.title} detail={[x.provider, x.ref && `Booking ${x.ref}`].filter(Boolean).join(' · ')} amount={<span className="text-[#6E675D]">—</span>} />)}</Ledger>
      </>)}
      {past.length > 0 && (<>
        <SectionTitle>Past</SectionTitle>
        <Ledger>{past.slice(0, 10).map(x => <LedgerRow key={x.id} onClick={() => onOpen(x.id)} name={<span className="text-[#6E675D]">{x.title}</span>} detail={[x.provider, x.seats].filter(Boolean).join(' · ')} amount={<span className="text-[#6E675D]">{x.start ? shortDate(x.start) : ''}</span>} />)}</Ledger>
      </>)}
    </>
  );
}

/** One entry code per ticket ("Ticket 2 of 6 · Row F · Seat 97"), swiped through at the gate. */
export function Codes({ codes, hint }: { codes: NonNullable<EventTicket['codes']>; hint?: string }) {
  const [i, setI] = useState(0);
  const c = codes[Math.min(i, codes.length - 1)];
  return (
    <div>
      <QrImage key={c.blobId} file={c} hint={hint} label={c.label ?? `Ticket ${i + 1} of ${codes.length}`} />
      <div className="mt-2 flex items-center justify-between">
        <button aria-label="Previous ticket" disabled={i === 0} onClick={() => setI(i - 1)} className="pressable grid h-10 w-10 place-items-center rounded-full bg-[#191714]/[.06] disabled:opacity-30"><ChevronLeft size={18} /></button>
        <span className="text-[13px] font-bold">{i + 1} / {codes.length}</span>
        <button aria-label="Next ticket" disabled={i >= codes.length - 1} onClick={() => setI(i + 1)} className="pressable grid h-10 w-10 place-items-center rounded-full bg-[#191714]/[.06] disabled:opacity-30"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
}

/** The entry QR, shown big enough to scan at the gate. */
export function QrImage({ file, label, hint }: { file: NonNullable<EventTicket['qr']>; label?: string; hint?: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let u: string | undefined;
    const dek = useStore.getState().dek;
    if (dek) loadBlob(dek, file.blobId).then(b => { if (b) { u = URL.createObjectURL(new Blob([b as BlobPart], { type: file.mime })); setUrl(u); } });
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [file.blobId]); // eslint-disable-line
  return (
    <div className="grid place-items-center rounded-2xl bg-white p-4 ring-1 ring-[#191714]/10">
      {url ? <img src={url} alt="Entry code" className={clsx('object-contain [image-rendering:pixelated]', /PDF417|Code|ITF|Codabar/.test((file as { format?: string }).format ?? '') ? 'h-32 w-full' : 'h-56 w-56')} /> : <div className="h-56 w-56 animate-pulse rounded-xl bg-[#191714]/[.05]" />}
      {label && <div className="mt-2 text-[14px] font-bold">{label}</div>}
      <div className="mt-1 text-[12px] font-semibold text-[#6E675D]">{hint ?? 'Show this at the entrance'} · turn your screen brightness up</div>
    </div>
  );
}

const isInvoice = (n: string) => /invoice|receipt|tax|bill/i.test(n);

/** Ticket PDFs (Platinumlist "Your electronic ticket 1/2.pdf"…): their pages, QR included, shown right here. */
function TicketPages({ files }: { files: NonNullable<EventTicket['files']> }) {
  const [pages, setPages] = useState<string[]>([]);
  useEffect(() => {
    let urls: string[] = [];
    let live = true;
    (async () => {
      const dek = useStore.getState().dek;
      if (!dek) return;
      const { renderPdfPages } = await import('../lib/ingest/pdf');
      for (const f of files) {
        const b = await loadBlob(dek, f.blobId);
        if (!b) continue;
        const imgs = /^image\//.test(f.mime) ? [new Blob([b as BlobPart], { type: f.mime })] : await renderPdfPages(b, undefined, 2, 1.6).catch(() => [] as Blob[]);
        urls = [...urls, ...imgs.map(x => URL.createObjectURL(x))];
        if (live) setPages(urls);
      }
    })();
    return () => { live = false; urls.forEach(u => URL.revokeObjectURL(u)); };
  }, [files.map(f => f.blobId).join()]); // eslint-disable-line
  return (
    <div className="space-y-2">
      {pages.length ? pages.map((u, i) => <img key={i} src={u} alt={`Ticket page ${i + 1}`} className="w-full rounded-2xl bg-white ring-1 ring-[#191714]/10" />)
        : <div className="h-64 animate-pulse rounded-2xl bg-[#191714]/[.05]" />}
      <div className="text-center text-[12px] font-semibold text-[#6E675D]">Show the QR on the ticket at the entrance</div>
    </div>
  );
}

export function TicketSheet({ t, onClose }: { t: EventTicket; onClose: () => void }) {
  const ticketFiles = (t.files ?? []).filter(f => !isInvoice(f.name));
  const invoices = (t.files ?? []).filter(f => isInvoice(f.name));
  const update = useStore(s => s.update);
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const rows: [string, React.ReactNode][] = [
    ['When', t.start ? `${relDay(t.start)}${ticketTimeOf(t) ? ` · ${ticketTimeOf(t)}` : ''}` : 'Not known yet'],
    ...(t.doors ? [['Doors open', ampm(t.doors)] as [string, React.ReactNode]] : []),
    ...(t.venue ? [['Where', <a key="v" className="font-semibold text-[#24527F] underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.venue)}`}>{t.venue}</a>] as [string, React.ReactNode]] : []),
    ...(t.category ? [['Category', t.category] as [string, React.ReactNode]] : []),
    ...(t.seats ? [['Seats', t.seats] as [string, React.ReactNode]] : []),
    ...(t.quantity ? [['Tickets', String(t.quantity)] as [string, React.ReactNode]] : []),
    ...(t.ref ? [['Booking', t.ref] as [string, React.ReactNode]] : []),
    ...(t.amount != null ? [['Paid', <MoneyText key="a" amount={t.amount} currency={t.currency ?? 'INR'} decimals={2} />] as [string, React.ReactNode]] : []),
    ...(t.holder ? [['Name on ticket', t.holder] as [string, React.ReactNode]] : []),
    ...(t.provider ? [['Booked with', t.provider] as [string, React.ReactNode]] : [])
  ];
  if (editing) return <Sheet open onClose={() => setEditing(false)} title="Edit event"><EventForm t={t} onDone={() => setEditing(false)} /></Sheet>;
  const via = t.source?.channel === 'email' ? 'From your email' : t.source?.channel === 'share' ? 'Shared to Navras' : 'Added by you';
  return (
    <Sheet open onClose={onClose} title={t.title}>
      <div className="space-y-3 pb-4">
        {t.codes && t.codes.length > 1 ? <Codes codes={t.codes} /> : t.qr ? <QrImage file={t.qr} /> : ticketFiles.length ? <TicketPages files={ticketFiles} /> : t.ticketsAt === 'app' ? (
          <div className="flex gap-3 rounded-2xl bg-[#C9D9EE]/60 p-4 text-[13.5px]"><Smartphone size={18} className="mt-0.5 shrink-0" /><span>Your tickets are in the <b>{t.ticketsApp ?? `${t.provider ?? 'organiser'} app`}</b>. Open it at the entrance.</span></div>
        ) : t.ticketsAt === 'later' ? (
          <div className="flex gap-3 rounded-2xl bg-[#F3D9A4]/50 p-4 text-[13.5px]"><TicketIcon size={18} className="mt-0.5 shrink-0" /><span>The tickets will be sent later. Navras adds them here when they arrive.</span></div>
        ) : null}
        <div className="rounded-2xl bg-[#F6F1EC] px-4">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-3 border-t border-[#EAE2D7] py-3 first:border-0">
              <span className="text-[13px] text-[#6E675D]">{k}</span><span className="min-w-0 text-right text-[14px] font-semibold break-words">{v}</span>
            </div>
          ))}
        </div>
        {ticketFiles.length ? <DocFiles files={ticketFiles} title="Tickets" /> : null}
        {invoices.length ? <DocFiles files={invoices} title="Invoices" /> : null}
        <div className={clsx('flex items-center justify-between pt-1 text-[11.5px] text-[#6E675D]')}>
          <span className="flex items-center gap-1"><MapPin size={12} /> {via}</span>
          <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1 font-semibold text-[#191714]"><Pencil size={13} /> Edit</button>
          <button onClick={() => (confirm ? update(d => { d.tickets = (d.tickets ?? []).filter(x => x.id !== t.id); }).then(onClose) : setConfirm(true))} className="inline-flex items-center gap-1 font-semibold text-[#B4441C]"><Trash2 size={13} /> {confirm ? 'Tap to remove' : 'Remove'}</button>
        </div>
      </div>
    </Sheet>
  );
}
