import { useState } from 'react';
import { NotebookPen, Pill, Cake, ReceiptText, Repeat, TrendingUp, Plane, Mail, FileUp, Bell, CreditCard } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { todayIso } from '../lib/format';
import { Sheet, Field, Button, Segmented } from './ui';

type Kind = 'note' | 'reminder' | 'medicine' | 'person' | 'bill' | 'subscription' | 'holding' | 'trip' | 'card';

const KINDS: { kind: Kind | 'file' | 'inbox'; label: string; icon: typeof Pill; color: string }[] = [
  { kind: 'note', label: 'Note', icon: NotebookPen, color: '#475569' },
  { kind: 'reminder', label: 'Reminder', icon: Bell, color: '#4F46E5' },
  { kind: 'medicine', label: 'Medicine', icon: Pill, color: '#E11D48' },
  { kind: 'person', label: 'Birthday', icon: Cake, color: '#DB2777' },
  { kind: 'bill', label: 'Bill', icon: ReceiptText, color: '#EA580C' },
  { kind: 'subscription', label: 'Subscription', icon: Repeat, color: '#7C3AED' },
  { kind: 'card', label: 'Card due', icon: CreditCard, color: '#4338CA' },
  { kind: 'holding', label: 'Investment', icon: TrendingUp, color: '#059669' },
  { kind: 'trip', label: 'Trip', icon: Plane, color: '#0284C7' },
  { kind: 'file', label: 'Import file', icon: FileUp, color: '#0F172A' },
  { kind: 'inbox', label: 'Add inbox', icon: Mail, color: '#6366F1' }
];

export function QuickAdd({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const go = useStore(s => s.go);
  const close = () => { setKind(null); onClose(); };
  return (
    <Sheet open={open} onClose={close} title={kind ? `New ${KINDS.find(k => k.kind === kind)!.label.toLowerCase()}` : 'Add to Navras'}>
      {!kind ? (
        <div className="grid grid-cols-4 gap-2.5 pb-2">
          {KINDS.map(k => {
            const Icon = k.icon;
            return (
              <button key={k.kind} onClick={() => {
                if (k.kind === 'file') { close(); go({ name: 'lab' }); return; }
                if (k.kind === 'inbox') { close(); go({ name: 'addMailbox' }); return; }
                setKind(k.kind);
              }} className="pressable flex flex-col items-center gap-2 rounded-2xl py-3 active:bg-slate-50">
                <div className="grid h-12 w-12 place-items-center rounded-2xl text-white" style={{ background: k.color, boxShadow: `0 8px 18px -8px ${k.color}` }}><Icon size={21} /></div>
                <span className="text-[11.5px] font-semibold text-slate-700">{k.label}</span>
              </button>
            );
          })}
        </div>
      ) : <Form kind={kind} done={close} />}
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
          case 'note': need('title', 'Title'); d.notes.unshift({ ...base(), title: f.title, body: f.body ?? '', expiry: f.expiry || undefined, color: f.color as any }); break;
          case 'reminder': need('title', 'Title'); d.notes.unshift({ ...base(), title: f.title, body: f.body ?? '', remindAt: `${f.date}T${f.time || '09:00'}`, color: 'violet' }); break;
          case 'medicine': need('name', 'Name'); if (f.days === '') { toast('Pick at least one day', 'warn'); throw 0; } d.medicines.push({ ...base(), name: f.name, times: f.times.split(/[,\s]+/).map(t => t.padStart(5, '0')).filter(t => /^\d{2}:\d{2}$/.test(t)), days: (f.days ?? '0123456').split('').map(Number), startDate: f.date, endDate: f.endDate || undefined, withFood: f.withFood as any, stock: num('stock'), taken: {} }); break;
          case 'person': need('name', 'Name'); d.people.push({ ...base(), name: f.name, relation: f.relation, ...(f.occasion === 'anniversary' ? { anniversary: f.date } : { birthday: f.date }) }); break;
          case 'bill': need('payee', 'Payee'); d.bills.push({ ...base(), payee: f.payee, amount: num('amount'), currency: f.currency ?? 'INR', dueDate: f.date, category: f.category as any, recurring: (f.recurring as any) || 'monthly' }); break;
          case 'subscription': need('merchant', 'Name'); d.subscriptions.push({ ...base(), merchant: f.merchant, amount: num('amount'), currency: f.currency ?? 'INR', cycle: f.cycle as any, renewsOn: f.date, validTill: f.date, autoRenew: true, store: 'direct', active: true }); break;
          case 'card': need('institution', 'Bank'); d.cards.push({ ...base(), kind: 'credit_card', institution: f.institution, last4: f.last4, currency: f.currency ?? 'INR', outstanding: num('amount'), minDue: num('minDue'), dueDate: f.date, limit: num('limit') }); break;
          case 'holding': need('name', 'Name'); d.holdings.push({ ...base(), assetClass: f.assetClass as any, name: f.name, isin: f.isin?.toUpperCase() || undefined, platform: f.platform, units: num('units') ?? 0, invested: num('invested') ?? 0, price: num('price'), pricedAt: todayIso(), transactions: num('invested') ? [{ date: f.date, amount: -(num('invested') ?? 0) }] : [] }); break;
          case 'trip': need('title', 'Title'); d.trips.push({ ...base(), mode: f.mode as any, title: f.title, pnr: f.pnr, number: f.number, carrier: f.carrier, start: f.time ? `${f.date}T${f.time}:00` : f.date, from: f.from?.toUpperCase(), to: f.to?.toUpperCase() }); break;
        }
      });
      toast('Saved');
      done();
    } catch { /* validation */ }
  };

  const date = (label = 'Date') => <Field label={label}><input className="field" type="date" value={f.date} onChange={set('date')} /></Field>;
  const amount = (label = 'Amount') => <Field label={label}><div className="flex gap-2"><select className="field !w-[88px] shrink-0" value={f.currency ?? 'INR'} onChange={set('currency')}>{['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD', 'SAR', 'QAR', 'AUD', 'CAD'].map(c => <option key={c}>{c}</option>)}</select><input className="field" inputMode="decimal" value={f.amount ?? ''} onChange={set('amount')} /></div></Field>;

  return (
    <div className="space-y-3.5">
      {kind === 'note' && <>
        <Field label="Title"><input className="field" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <Field label="Note"><textarea className="field min-h-24" value={f.body ?? ''} onChange={set('body')} /></Field>
        <Field label="Expiry date (for documents: passport, licence, policy)"><input className="field" type="date" value={f.expiry ?? ''} onChange={set('expiry')} /></Field>
        <div className="flex gap-2">{['plain', 'amber', 'sky', 'rose', 'emerald', 'violet'].map(c => <button key={c} onClick={() => setF(x => ({ ...x, color: c }))} className="h-8 w-8 rounded-full ring-1 ring-slate-200" style={{ background: { plain: '#fff', amber: '#FEF3C7', sky: '#E0F2FE', rose: '#FFE4E6', emerald: '#D1FAE5', violet: '#EDE9FE' }[c], outline: f.color === c ? '2px solid #6366F1' : undefined, outlineOffset: 2 }} />)}</div>
      </>}
      {kind === 'reminder' && <>
        <Field label="Remind me to"><input className="field" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{date()}<Field label="Time"><input className="field" type="time" value={f.time ?? '09:00'} onChange={set('time')} /></Field></div>
      </>}
      {kind === 'medicine' && <>
        <Field label="Medicine"><input className="field" value={f.name ?? ''} onChange={set('name')} autoFocus /></Field>
        <Field label="Times (comma separated)" hint="e.g. 08:30, 20:30"><input className="field" value={f.times} onChange={set('times')} /></Field>
        <Field label="Days">
          <div className="flex gap-1.5">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => {
              const days = (f.days ?? '0123456').split('').map(Number);
              const on = days.includes(i);
              return <button key={i} type="button" onClick={() => setF(x => ({ ...x, days: (on ? days.filter(z => z !== i) : [...days, i]).sort().join('') }))} className={`h-10 flex-1 rounded-xl text-[13px] font-bold transition-colors ${on ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-400'}`}>{d}</button>;
            })}
          </div>
          <div className="mt-2 flex gap-2 text-[12px] font-semibold">
            {[['Every day', '0123456'], ['Weekdays', '12345'], ['Weekends', '06'], ['Once a week', String(new Date().getDay())]].map(([l, v]) => <button key={l} type="button" onClick={() => setF(x => ({ ...x, days: v }))} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{l}</button>)}
          </div>
        </Field>
        <Segmented value={f.withFood as 'before' | 'after' | 'any'} onChange={v => setF(x => ({ ...x, withFood: v }))} options={[{ value: 'before', label: 'Before food' }, { value: 'after', label: 'After food' }, { value: 'any', label: 'Any time' }]} />
        <div className="grid grid-cols-2 gap-3">{date('Start')}<Field label="End (optional)"><input className="field" type="date" value={f.endDate ?? ''} onChange={set('endDate')} /></Field></div>
        <Field label="Tablets in stock (optional)" hint="We’ll remind you to refill"><input className="field" inputMode="numeric" value={f.stock ?? ''} onChange={set('stock')} /></Field>
      </>}
      {kind === 'person' && <>
        <Field label="Name"><input className="field" value={f.name ?? ''} onChange={set('name')} autoFocus /></Field>
        <Field label="Relation"><input className="field" placeholder="Mother, friend…" value={f.relation ?? ''} onChange={set('relation')} /></Field>
        <Segmented value={(f.occasion as 'birthday' | 'anniversary') ?? 'birthday'} onChange={v => setF(x => ({ ...x, occasion: v }))} options={[{ value: 'birthday', label: 'Birthday' }, { value: 'anniversary', label: 'Anniversary' }]} />
        {date('Date (with year if known)')}
      </>}
      {kind === 'bill' && <>
        <Field label="Payee"><input className="field" value={f.payee ?? ''} onChange={set('payee')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{amount()}{date('Due date')}</div>
        <select className="field" value={f.category} onChange={set('category')}>{['utility', 'insurance', 'loan', 'rent', 'tax', 'education', 'other'].map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select>
        <select className="field" value={f.recurring ?? 'monthly'} onChange={set('recurring')}>{['monthly', 'quarterly', 'yearly', 'none'].map(c => <option key={c} value={c}>{c === 'none' ? 'One-time' : c[0].toUpperCase() + c.slice(1)}</option>)}</select>
      </>}
      {kind === 'subscription' && <>
        <Field label="Service"><input className="field" value={f.merchant ?? ''} onChange={set('merchant')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">{amount()}{date('Valid till / renews on')}</div>
        <Segmented value={f.cycle as 'monthly' | 'quarterly' | 'yearly'} onChange={v => setF(x => ({ ...x, cycle: v }))} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'yearly', label: 'Yearly' }]} />
      </>}
      {kind === 'card' && <>
        <div className="grid grid-cols-2 gap-3"><Field label="Bank"><input className="field" value={f.institution ?? ''} onChange={set('institution')} autoFocus /></Field><Field label="Last 4 digits"><input className="field" inputMode="numeric" maxLength={4} value={f.last4 ?? ''} onChange={set('last4')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">{amount('Outstanding')}<Field label="Minimum due (₹)"><input className="field" inputMode="decimal" value={f.minDue ?? ''} onChange={set('minDue')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">{date('Due date')}<Field label="Credit limit (₹)"><input className="field" inputMode="decimal" value={f.limit ?? ''} onChange={set('limit')} /></Field></div>
      </>}
      {kind === 'holding' && <>
        <Field label="Fund / stock name"><input className="field" value={f.name ?? ''} onChange={set('name')} autoFocus /></Field>
        <select className="field" value={f.assetClass} onChange={set('assetClass')}>{[['mutual_fund', 'Mutual fund'], ['equity', 'Stock'], ['etf', 'ETF'], ['gold', 'Gold'], ['bond', 'Bond'], ['nps', 'NPS'], ['deposit', 'Deposit']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <div className="grid grid-cols-2 gap-3"><Field label="ISIN (for auto prices)"><input className="field uppercase" value={f.isin ?? ''} onChange={set('isin')} /></Field><Field label="AMC / broker"><input className="field" value={f.platform ?? ''} onChange={set('platform')} /></Field></div>
        <div className="grid grid-cols-3 gap-3"><Field label="Units"><input className="field" inputMode="decimal" value={f.units ?? ''} onChange={set('units')} /></Field><Field label="Invested ₹"><input className="field" inputMode="decimal" value={f.invested ?? ''} onChange={set('invested')} /></Field><Field label="Price ₹"><input className="field" inputMode="decimal" value={f.price ?? ''} onChange={set('price')} /></Field></div>
        {date('Invested on')}
      </>}
      {kind === 'trip' && <>
        <Segmented value={f.mode as 'flight' | 'train' | 'hotel' | 'event'} onChange={v => setF(x => ({ ...x, mode: v }))} options={[{ value: 'flight', label: 'Flight' }, { value: 'train', label: 'Train' }, { value: 'hotel', label: 'Hotel' }, { value: 'event', label: 'Event' }]} />
        <Field label="Title"><input className="field" placeholder="BLR → DEL" value={f.title ?? ''} onChange={set('title')} autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="From"><input className="field uppercase" value={f.from ?? ''} onChange={set('from')} /></Field><Field label="To"><input className="field uppercase" value={f.to ?? ''} onChange={set('to')} /></Field></div>
        <div className="grid grid-cols-2 gap-3">{date()}<Field label="Time"><input className="field" type="time" value={f.time ?? ''} onChange={set('time')} /></Field></div>
        <div className="grid grid-cols-3 gap-3"><Field label="Carrier"><input className="field" value={f.carrier ?? ''} onChange={set('carrier')} /></Field><Field label="Number"><input className="field" value={f.number ?? ''} onChange={set('number')} /></Field><Field label="PNR"><input className="field uppercase" value={f.pnr ?? ''} onChange={set('pnr')} /></Field></div>
      </>}
      <Button full onClick={save}>Save</Button>
    </div>
  );
}
