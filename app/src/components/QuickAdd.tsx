import { useRef, useState } from 'react';
import { NotebookPen, Pill, Cake, ReceiptText, Repeat, TrendingUp, Plane, Mail, FileUp, Bell, CreditCard, Ticket } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { todayIso, ampm } from '../lib/format';
import { REPEAT_LABEL } from '../lib/repeat';
import { Sheet, Field, Button, Segmented } from './ui';
import { MedicineForm } from './MedicineForm';
import { NoteBodyField } from './NoteBody';
import { EventForm } from './EventForm';

type Kind = 'note' | 'reminder' | 'medicine' | 'person' | 'bill' | 'subscription' | 'holding' | 'trip' | 'card' | 'event';

const KINDS: { kind: Kind | 'file' | 'inbox'; label: string; icon: typeof Pill; color: string }[] = [
  { kind: 'note', label: 'Note', icon: NotebookPen, color: '#D9E0C8' },
  { kind: 'reminder', label: 'Reminder', icon: Bell, color: '#DCD6F7' },
  { kind: 'medicine', label: 'Medicine', icon: Pill, color: '#F2DED5' },
  { kind: 'person', label: 'Birthday', icon: Cake, color: '#FFD9C8' },
  { kind: 'bill', label: 'Bill', icon: ReceiptText, color: '#F3D9A4' },
  { kind: 'subscription', label: 'Subscription', icon: Repeat, color: '#BEC5F4' },
  { kind: 'card', label: 'Card due', icon: CreditCard, color: '#C9D9EE' },
  { kind: 'holding', label: 'Investment', icon: TrendingUp, color: '#CBE4DD' },
  { kind: 'trip', label: 'Trip / stay', icon: Plane, color: '#C9D9EE' },
  { kind: 'event', label: 'Event ticket', icon: Ticket, color: '#F2C6D0' },
  { kind: 'file', label: 'Import file', icon: FileUp, color: '#EAD67F' },
  { kind: 'inbox', label: 'Add inbox', icon: Mail, color: '#EFE8E1' }
];

export function QuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const go = useStore(s => s.go);
  const close = () => { setKind(null); onClose(); };
  const fileRef = useRef<HTMLInputElement>(null);
  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    close();
    const st = useStore.getState();
    const rs = await st.ingestFiles(files);
    const n = rs.reduce((k, r) => k + r.items.length, 0);
    const added = rs.flatMap(r => r.autoCommit);
    if (added.length) { st.toast(`Added: ${added.map(a => a.summary.split(' · ')[0]).join(', ')}`); if (added.some(a => a.entity.type === 'ticket')) { sessionStorage.setItem('navras.travelTab', 'tickets'); st.go({ name: 'travel' }); } }
    if (n || !added.length) st.toast(n ? `${n} item${n > 1 ? 's' : ''} found — check them in Review` : rs.flatMap(r => r.log)[0] ?? 'Nothing recognisable in that file', n ? 'ok' : 'warn');
    if (n) st.go({ name: 'inbox' });
  };
  return (
    <Sheet open={open} onClose={close} title={kind ? `New ${KINDS.find(k => k.kind === kind)!.label.toLowerCase()}` : 'Add to Navras'}>
      <input ref={fileRef} type="file" multiple className="hidden" accept=".eml,.pdf,.xlsx,.csv,.vcf,.ics,application/pdf,message/rfc822,text/csv,text/vcard,text/calendar,image/*" onChange={e => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {!kind ? (
        <div className="grid grid-cols-4 gap-2.5 pb-2">
          {KINDS.map(k => {
            const Icon = k.icon;
            return (
              <button key={k.kind} onClick={() => {
                if (k.kind === 'file') { fileRef.current?.click(); return; }
                if (k.kind === 'inbox') { close(); go({ name: 'addMailbox' }); return; }
                setKind(k.kind);
              }} className="pressable flex flex-col items-center gap-2 rounded-2xl py-3 active:bg-slate-50">
                <div className="grid h-14 w-14 place-items-center rounded-[20px] text-[#191714] ring-1 ring-[#191714]/[.06]" style={{ background: k.color }}><Icon size={22} strokeWidth={1.6} /></div>
                <span className="text-[11.5px] font-semibold text-slate-700">{k.label}</span>
              </button>
            );
          })}
        </div>
      ) : kind === 'medicine' ? <MedicineForm onDone={close} /> : kind === 'event' ? <EventForm onDone={close} /> : <Form kind={kind} done={close} />}
    </Sheet>
  );
}

function Form({ kind, done }: { kind: Kind; done: () => void }) {
  const update = useStore(s => s.update);
  const toast = useStore(s => s.toast);
  const [f, setF] = useState<Record<string, string>>({ date: todayIso(), times: '09:00', cycle: 'monthly', withFood: 'after', mode: 'flight', assetClass: 'mutual_fund', category: 'utility', color: 'plain' });
  const set = (k: string) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  const num = (k: string) => (f[k] ? Number(f[k].replace(/,/g, '')) : undefined);
  const base = () => ({ id: randomId(), createdAt: new Date().toISOString(), source: { channel: 'manual' as const } });

  const save = async () => {
    const need = (k: string, label: string) => { if (!f[k]?.trim()) { toast(`${label} is required`, 'warn'); throw 0; } };
    try {
      await update(d => {
        switch (kind) {
          case 'note': need('title', 'Title'); d.notes.unshift({ ...base(), title: f.title, body: f.body ?? '', expiry: f.expiry || undefined, color: f.color as any, remindTime: f.rtime || undefined }); break;
          case 'reminder': need('title', 'Title'); d.notes.unshift({ ...base(), title: f.title, body: f.body ?? '', remindAt: f.time ? `${f.date}T${f.time}` : f.date, repeat: (f.repeat as any) || 'none', until: f.repeat && f.repeat !== 'none' && f.until ? f.until : undefined, before: (f.before ?? '').split(',').filter(Boolean).map(Number), color: 'violet' }); break;
          case 'person': need('name', 'Name'); d.people.push({ ...base(), remindTime: f.rtime || undefined, name: f.name, relation: f.relation, ...(f.occasion === 'anniversary' ? { anniversary: f.date } : { birthday: f.date }) }); break;
          case 'bill': need('payee', 'Payee'); d.bills.push({ ...base(), remindTime: f.rtime || undefined, payee: f.payee, amount: num('amount'), currency: f.currency ?? 'INR', dueDate: f.date, category: f.category as any, recurring: (f.recurring as any) || 'monthly', until: (f.recurring ?? 'monthly') !== 'none' && f.until ? f.until : undefined }); break;
          case 'subscription': need('merchant', 'Name'); d.subscriptions.push({ ...base(), remindTime: f.rtime || undefined, merchant: f.merchant, amount: num('amount'), currency: f.currency ?? 'INR', cycle: f.cycle as any, renewsOn: f.date, validTill: f.date, autoRenew: true, store: 'direct', active: true }); break;
          case 'card': need('institution', 'Bank'); d.cards.push({ ...base(), remindTime: f.rtime || undefined, kind: 'credit_card', institution: f.institution, last4: f.last4, currency: f.currency ?? 'INR', outstanding: num('amount'), minDue: num('minDue'), dueDate: f.date }); break;
          case 'holding': need('name', 'Name'); d.holdings.push({ ...base(), assetClass: f.assetClass as any, name: f.name, isin: f.isin?.toUpperCase() || undefined, platform: f.platform, units: num('units') ?? 0, invested: num('invested') ?? 0, price: num('price'), pricedAt: todayIso(), transactions: num('invested') ? [{ date: f.date, amount: -(num('invested') ?? 0) }] : [] }); break;
          case 'trip':
            if (f.mode === 'hotel') { need('title', 'Hotel'); d.trips.push({ ...base(), mode: 'hotel', title: f.title, to: f.city?.trim() || undefined, pnr: f.pnr?.trim() || undefined, start: f.time ? `${f.date}T${f.time}:00` : f.date, end: f.end ? (f.endTime ? `${f.end}T${f.endTime}:00` : f.end) : undefined }); break; }
            need('title', 'Title'); d.trips.push({ ...base(), mode: f.mode as any, title: f.title, pnr: f.pnr, number: f.number, carrier: f.carrier, start: f.time ? `${f.date}T${f.time}:00` : f.date, from: f.from?.toUpperCase(), to: f.to?.toUpperCase() }); break;
        }
      });
      toast('Saved');
      done();
    } catch { /* validation */ }
  };

  const brief = useStore.getState().data.settings.morningBriefTime || '08:00';
  /** Optional reminder time; blank = the morning brief time. */
  const rtime = (label = 'Remind at (optional)') => <Field label={label}><input className="field" type="time" value={f.rtime ?? ''} onChange={set('rtime')} /><span className="mt-1 block text-[11px] text-[#6E675D]">Blank = with your {ampm(brief)} morning brief</span></Field>;
  const date = (label = 'Date') => <Field label={label}><input className="field" type="date" value={f.date} onChange={set('date')} /></Field>;
  const amount = (label = 'Amount') => <Field label={label}><div className="flex gap-2"><select className="field !w-[88px] shrink-0" value={f.currency ?? 'INR'} onChange={set('currency')}>{['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD', 'SAR', 'QAR', 'AUD', 'CAD'].map(c => <option key={c}>{c}</option>)}</select><input className="field" inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} /></div></Field>;

  return (
    <div className="space-y-3.5">
      {kind === 'note' && <>
        <Field label="Title"><input className="field" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <Field group label="Note"><NoteBodyField value={f.body ?? ''} onChange={v => setF(x => ({ ...x, body: v }))} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Deadline / expiry"><input className="field" type="date" value={f.expiry ?? ''} onChange={set('expiry')} /></Field>{f.expiry ? rtime('Remind at') : <div />}</div>
        <div className="flex gap-2">{['plain', 'amber', 'sky', 'rose', 'emerald', 'violet'].map(c => <button key={c} onClick={() => setF(x => ({ ...x, color: c }))} className="h-8 w-8 rounded-full ring-1 ring-slate-200" style={{ background: { plain: '#fff', amber: '#FEF3C7', sky: '#E0F2FE', rose: '#FFE4E6', emerald: '#D1FAE5', violet: '#EDE9FE' }[c], outline: f.color === c ? '2px solid #6366F1' : undefined, outlineOffset: 2 }} />)}</div>
      </>}
      {kind === 'reminder' && <>
        <Field label="Remind me to"><input className="field" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{date('Date (first time)')}<Field label="Time (optional)"><input className="field" type="time" value={f.time ?? ''} onChange={set('time')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeat"><select className="field" value={f.repeat ?? 'none'} onChange={set('repeat')}>{(Object.keys(REPEAT_LABEL) as (keyof typeof REPEAT_LABEL)[]).map(k => <option key={k} value={k}>{REPEAT_LABEL[k]}</option>)}</select></Field>
          {f.repeat && f.repeat !== 'none' ? <Field label="Ends on (optional)"><input className="field" type="date" value={f.until ?? ''} min={f.date} onChange={set('until')} /></Field> : <div />}
        </div>
        <div>
          <div className="mb-1.5 text-[12px] font-semibold text-[#6E675D]">Also remind me before</div>
          <div className="flex flex-wrap gap-2">{[1, 3, 7, 15].map(n => { const fixed = n === 1 && f.repeat !== 'daily'; const on = fixed || (f.before ?? '').split(',').includes(String(n)); if (fixed) return <span key={n} className="rounded-full bg-[#191714] px-3 py-1.5 text-[12.5px] font-semibold text-white">1 day</span>; return <button key={n} onClick={() => setF(x => { const cur = (x.before ?? '').split(',').filter(Boolean); return { ...x, before: (on ? cur.filter(c => c !== String(n)) : [...cur, String(n)]).join(',') }; })} className={`pressable rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${on ? 'bg-[#191714] text-white' : 'bg-[#191714]/[.06]'}`}>{n} day{n > 1 ? 's' : ''}</button>; })}</div>
        </div>
        {!f.time && <p className="text-[11.5px] text-[#6E675D]">No time set: it comes with your {ampm(brief)} morning brief.</p>}
      </>}
      {kind === 'person' && <>
        <Field label="Name"><input className="field" value={f.name ?? ''} onChange={set('name')} autoFocus /></Field>
        <Field label="Relation"><input className="field" placeholder="Mother, friend…" value={f.relation ?? ''} onChange={set('relation')} /></Field>
        <Segmented value={(f.occasion as 'birthday' | 'anniversary') ?? 'birthday'} onChange={v => setF(x => ({ ...x, occasion: v }))} options={[{ value: 'birthday', label: 'Birthday' }, { value: 'anniversary', label: 'Anniversary' }]} />
        {date('Date (with year if known)')}
        {rtime('Wish reminder at (optional)')}
      </>}
      {kind === 'bill' && <>
        <Field label="Payee"><input className="field" value={f.payee ?? ''} onChange={set('payee')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{amount()}{date('Due date')}</div>
        <select className="field" value={f.category} onChange={set('category')}>{['utility', 'insurance', 'loan', 'rent', 'tax', 'education', 'other'].map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeats"><select className="field" value={f.recurring ?? 'monthly'} onChange={set('recurring')}>{(['monthly', 'quarterly', 'half-yearly', 'yearly', 'weekly', 'none'] as const).map(c => <option key={c} value={c}>{REPEAT_LABEL[c]}</option>)}</select></Field>
          {(f.recurring ?? 'monthly') !== 'none' ? <Field label="Ends on (optional)"><input className="field" type="date" value={f.until ?? ''} min={f.date} onChange={set('until')} /></Field> : <div />}
        </div>
        {rtime()}
      </>}
      {kind === 'subscription' && <>
        <Field label="Service"><input className="field" value={f.merchant ?? ''} onChange={set('merchant')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{amount()}{date('Valid till / renews on')}</div>
        <Segmented value={f.cycle as 'monthly' | 'quarterly' | 'yearly'} onChange={v => setF(x => ({ ...x, cycle: v }))} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'yearly', label: 'Yearly' }]} />
        {rtime()}
      </>}
      {kind === 'card' && <>
        <div className="grid grid-cols-2 gap-3"><Field label="Bank"><input className="field" value={f.institution ?? ''} onChange={set('institution')} autoFocus /></Field><Field label="Last 4 digits"><input className="field" inputMode="numeric" maxLength={4} value={f.last4 ?? ''} onChange={set('last4')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">{amount('Outstanding')}<Field label="Minimum due (₹)"><input className="field" inputMode="decimal" value={f.minDue ?? ''} onChange={set('minDue')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">{date('Due date')}{rtime('Remind at')}</div>
      </>}
      {kind === 'holding' && <>
        <Field label="Fund / stock name"><input className="field" value={f.name ?? ''} onChange={set('name')} autoFocus /></Field>
        <select className="field" value={f.assetClass} onChange={set('assetClass')}>{[['mutual_fund', 'Mutual fund'], ['equity', 'Stock'], ['etf', 'ETF'], ['gold', 'Gold'], ['bond', 'Bond'], ['nps', 'NPS'], ['deposit', 'Deposit']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <div className="grid grid-cols-2 gap-3"><Field label="ISIN (for auto prices)"><input className="field uppercase" value={f.isin ?? ''} onChange={set('isin')} /></Field><Field label="AMC / broker"><input className="field" value={f.platform ?? ''} onChange={set('platform')} /></Field></div>
        <div className="grid grid-cols-3 gap-3"><Field label="Units"><input className="field" inputMode="decimal" value={f.units ?? ''} onChange={set('units')} /></Field><Field label="Invested ₹"><input className="field" inputMode="decimal" value={f.invested ?? ''} onChange={set('invested')} /></Field><Field label="Price ₹"><input className="field" inputMode="decimal" value={f.price ?? ''} onChange={set('price')} /></Field></div>
        {date('Invested on')}
      </>}
      {kind === 'trip' && <>
        <Segmented value={f.mode as 'flight' | 'train' | 'hotel'} onChange={v => setF(x => ({ ...x, mode: v }))} options={[{ value: 'flight', label: 'Flight' }, { value: 'train', label: 'Train' }, { value: 'hotel', label: 'Hotel' }]} />
        {f.mode === 'hotel' ? <>
          <Field label="Hotel"><input className="field" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
          <Field label="City / address"><input className="field" value={f.city ?? ''} onChange={set('city')} /></Field>
          <div className="grid grid-cols-2 gap-3">{date('Check-in')}<Field label="Check-in time"><input className="field" type="time" value={f.time ?? ''} onChange={set('time')} /></Field></div>
          <div className="grid grid-cols-2 gap-3"><Field label="Check-out"><input className="field" type="date" value={f.end ?? ''} min={f.date} onChange={set('end')} /></Field><Field label="Check-out time"><input className="field" type="time" value={f.endTime ?? ''} onChange={set('endTime')} /></Field></div>
          <Field label="Confirmation no."><input className="field" value={f.pnr ?? ''} onChange={set('pnr')} /></Field>
        </> : <>
          <Field label="Title"><input className="field" placeholder={f.mode === 'train' ? 'NDLS → HWH' : 'BLR → DEL'} value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="From"><input className="field uppercase" value={f.from ?? ''} onChange={set('from')} /></Field><Field label="To"><input className="field uppercase" value={f.to ?? ''} onChange={set('to')} /></Field></div>
          <div className="grid grid-cols-2 gap-3">{date()}<Field label="Time"><input className="field" type="time" value={f.time ?? ''} onChange={set('time')} /></Field></div>
          <div className="grid grid-cols-3 gap-3"><Field label={f.mode === 'train' ? 'Train' : 'Airline'}><input className="field" value={f.carrier ?? ''} onChange={set('carrier')} /></Field><Field label="Number"><input className="field" value={f.number ?? ''} onChange={set('number')} /></Field><Field label="PNR"><input className="field uppercase" value={f.pnr ?? ''} onChange={set('pnr')} /></Field></div>
        </>}
        <p className="text-[11.5px] text-[#6E675D]">Concerts, shows, matches and movies go under Event ticket.</p>
      </>}
      <Button full onClick={save}>Save</Button>
    </div>
  );
}
