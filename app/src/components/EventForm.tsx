import { useRef, useState } from 'react';
import { Paperclip, QrCode, FileText, Loader2, X } from 'lucide-react';
import { useStore } from '../lib/store';
import type { EventTicket } from '../lib/types';
import { Field, Button } from './ui';

type Kind = EventTicket['kind'];
const KINDS: [Kind, string][] = [['concert', 'Concert'], ['show', 'Show / theatre'], ['sports', 'Sports'], ['movie', 'Movie'], ['attraction', 'Attraction'], ['other', 'Other']];
const CURRENCIES = ['AED', 'INR', 'USD', 'EUR', 'GBP', 'SAR', 'QAR', 'OMR', 'SGD'];

/** Add (or edit) an event ticket. Attach the ticket PDF or a photo/screenshot and its details and entry
 *  code are read from it; everything can be corrected before saving. */
export function EventForm({ t, onDone }: { t?: EventTicket; onDone: () => void }) {
  const st = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const [extra, setExtra] = useState<Partial<EventTicket>>(() => (t ? { qr: t.qr, codes: t.codes, files: t.files, provider: t.provider, doors: t.doors, holder: t.holder } : {}));
  const [f, setF] = useState<Record<string, string>>(() => ({
    title: t?.title ?? '', kind: t?.kind ?? 'concert', venue: t?.venue ?? '', date: t?.start?.slice(0, 10) ?? '', time: t?.start?.slice(11, 16) ?? '',
    category: t?.category ?? '', seats: t?.seats ?? '', ref: t?.ref ?? '', quantity: t?.quantity ? String(t.quantity) : '',
    amount: t?.amount != null ? String(t.amount) : '', currency: t?.currency ?? st.data.settings.currency ?? 'AED'
  }));
  const set = (k: string) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));

  const attach = async (file?: File) => {
    if (!file) return;
    setBusy(true); setNote(undefined);
    try {
      const r = await st.readAttachment(file, 'event');
      if (r.locked) { setNote('This PDF is password-protected. Open it, save an unlocked copy, and attach that.'); return; }
      if (r.type && r.type !== 'ticket') { setNote(`${r.note ?? 'This doesn’t look like an event ticket.'} Share it to Navras instead and it goes to the right place.`); setExtra(e => ({ ...e, files: [...(e.files ?? []), ...(r.data.files ?? [])] })); return; }
      const d = r.data;
      setF(x => ({
        ...x,
        title: x.title || d.title || '', kind: d.kind && d.kind !== 'other' ? d.kind : x.kind, venue: x.venue || d.venue || '',
        date: x.date || d.start?.slice(0, 10) || '', time: x.time || d.start?.slice(11, 16) || '', category: x.category || d.category || '',
        seats: x.seats || d.seats || '', ref: x.ref || d.ref || '', quantity: x.quantity || (d.quantity ? String(d.quantity) : ''),
        amount: x.amount || (d.amount != null ? String(d.amount) : ''), currency: d.currency || x.currency
      }));
      setExtra(e => ({
        ...e, provider: e.provider ?? d.provider, doors: e.doors ?? d.doors, holder: e.holder ?? d.holder,
        qr: e.qr ?? d.qr, codes: [...(e.codes ?? []), ...(d.codes ?? [])], files: [...(e.files ?? []), ...(d.files ?? [])], ticketsAt: d.qr ? 'attachment' : e.ticketsAt
      }));
      const found = [d.title && 'name', d.start && 'date', d.venue && 'venue', d.seats && 'seats', d.ref && 'booking'].filter(Boolean);
      setNote(`${d.codes?.length ? `Entry code read${d.codes.length > 1 ? ` (${d.codes.length} tickets)` : ''}. ` : 'No entry code could be read on it — the ticket file is kept with the event. '}${found.length ? `Read: ${found.join(', ')}.` : 'Fill in the details below.'}${r.note ? ` ${r.note}` : ''}`);
    } catch (e: any) {
      setNote(`Couldn’t read it: ${e?.message ?? e}`);
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!f.title.trim()) { st.toast('Event name is required', 'warn'); return; }
    if (!f.date) { st.toast('Date is required', 'warn'); return; }
    const num = (v: string) => (v ? Number(v.replace(/,/g, '')) : undefined);
    await st.saveTicket({
      ...extra, kind: f.kind, title: f.title.trim(), venue: f.venue.trim() || undefined, start: f.time ? `${f.date}T${f.time}` : f.date,
      category: f.category.trim() || undefined, seats: f.seats.trim() || undefined, ref: f.ref.trim() || undefined, quantity: num(f.quantity),
      amount: num(f.amount), currency: f.amount ? f.currency : undefined, codes: extra.codes?.length ? extra.codes : undefined, files: extra.files?.length ? extra.files : undefined
    }, t?.id);
    st.toast(t ? 'Event updated' : 'Event added');
    onDone();
  };

  const codes = extra.codes?.length ?? (extra.qr ? 1 : 0);
  return (
    <div className="space-y-3.5">
      <input ref={fileRef} type="file" className="hidden" accept="application/pdf,.pdf,image/*" onChange={e => { attach(e.target.files?.[0]); e.target.value = ''; }} />
      <button onClick={() => fileRef.current?.click()} disabled={busy} className="pressable flex w-full items-center gap-3 rounded-2xl bg-[#C9D9EE]/60 p-4 text-left ring-1 ring-[#191714]/[.06]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white">{busy ? <Loader2 size={18} className="animate-spin" /> : <Paperclip size={18} />}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-bold">{busy ? 'Reading the ticket…' : extra.files?.length ? 'Attach another ticket' : 'Attach the ticket (PDF or photo)'}</span>
          <span className="block text-[12px] text-[#6E675D]">Details and the entry QR are read from it, on this phone</span>
        </span>
      </button>
      {note && <p className="rounded-xl bg-[#F6F1EC] px-3 py-2 text-[12.5px]">{note}</p>}
      {(codes > 0 || extra.files?.length) ? (
        <div className="flex flex-wrap gap-2 text-[12px] font-semibold">
          {codes > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-[#191714] px-2.5 py-1 text-white"><QrCode size={12} /> {codes} entry code{codes > 1 ? 's' : ''}</span>}
          {(extra.files ?? []).map(x => (
            <span key={x.blobId} className="inline-flex items-center gap-1 rounded-full bg-[#191714]/[.06] px-2.5 py-1"><FileText size={12} /> <span className="max-w-[140px] truncate">{x.name}</span>
              <button aria-label={`Remove ${x.name}`} onClick={() => setExtra(e => ({ ...e, files: e.files?.filter(y => y.blobId !== x.blobId) }))}><X size={12} /></button></span>
          ))}
        </div>
      ) : null}
      <Field label="Event"><input className="field" placeholder="Concert, show, match, movie…" value={f.title} onChange={set('title')} /></Field>
      <Field label="Type"><select className="field" value={f.kind} onChange={set('kind')}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label="Venue"><input className="field" value={f.venue} onChange={set('venue')} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Date"><input className="field" type="date" value={f.date} onChange={set('date')} /></Field><Field label="Starts at"><input className="field" type="time" value={f.time} onChange={set('time')} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Category / zone"><input className="field" value={f.category} onChange={set('category')} /></Field><Field label="Seats"><input className="field" placeholder="Row F · Seat 97" value={f.seats} onChange={set('seats')} /></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Booking / order no."><input className="field" value={f.ref} onChange={set('ref')} /></Field><Field label="Tickets"><input className="field" inputMode="numeric" value={f.quantity} onChange={set('quantity')} /></Field></div>
      <Field label="Paid (optional)"><div className="flex gap-2"><select className="field !w-[88px] shrink-0" value={f.currency} onChange={set('currency')}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select><input className="field" inputMode="decimal" value={f.amount} onChange={set('amount')} /></div></Field>
      <Button full onClick={save} disabled={busy}>{t ? 'Save changes' : 'Save event'}</Button>
    </div>
  );
}
