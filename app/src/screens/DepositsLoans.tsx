import { useState } from 'react';
import { Landmark, HandCoins, Plus } from 'lucide-react';
import { useStore } from '../lib/store';
import { randomId } from '../lib/crypto';
import { daysUntil, relDay, todayIso } from '../lib/format';
import { maturityOf, depositValueToday, loanStatus, emiOf, addMonths } from '../lib/finance';
import { Button, Empty, StatTile } from '../components/ui';
import { MoneyText } from '../components/Amt';
import { ShareButton } from '../components/ShareButton';
import { depositPackage, loanPackage } from '../lib/sharebuild';
import { RecordView, RecordEditor, dmy, type FieldSpec } from '../components/Records';
import type { Deposit, Loan } from '../lib/types';
import { takeFocus } from '../lib/search';

const CUR: [string, string][] = [['INR', 'INR'], ['AED', 'AED'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']];
/** Money deposited so far: the FD amount, or RD instalments paid till today. */
const paidIn = (d: Deposit) => {
  if (d.kind !== 'rd') return d.principal;
  const [y1, m1] = d.start.split('-').map(Number); const [y2, m2] = todayIso().split('-').map(Number);
  return d.principal * Math.max(1, Math.min((y2 - y1) * 12 + (m2 - m1) + 1, (Number(d.maturity.slice(0, 4)) - y1) * 12 + (Number(d.maturity.slice(5, 7)) - m1)));
};
const toneCls = (d?: number) => (d != null && d < 0 ? 'bg-[#191714]/[.06] text-[#6E675D]' : d != null && d <= 30 ? 'bg-[#F3D9A4] text-[#7A4B00]' : 'bg-[#191714]/[.05] text-[#6E675D]');

// ---------------- Deposits ----------------
const D_FIELDS: FieldSpec[] = [
  { key: 'kind', label: 'Type', kind: 'select', options: [['fd', 'Fixed deposit'], ['rd', 'Recurring deposit'], ['other', 'Other']], half: true },
  { key: 'bank', label: 'Bank / institution', half: true },
  { key: 'accountNo', label: 'Deposit / account number' },
  { key: 'principal', label: 'Amount (RD: monthly instalment)', kind: 'money', half: true },
  { key: 'rate', label: 'Interest rate (% a year)', kind: 'percent', half: true },
  { key: 'start', label: 'Start date', kind: 'date', half: true },
  { key: 'maturity', label: 'Maturity date', kind: 'date', half: true },
  { key: 'maturityAmount', label: 'Maturity amount (if on receipt)', kind: 'money', half: true },
  { key: 'payout', label: 'Interest', kind: 'select', options: [['cumulative', 'Added at maturity'], ['monthly', 'Paid monthly'], ['quarterly', 'Paid quarterly']], half: true },
  { key: 'currency', label: 'Currency', kind: 'select', options: CUR, half: true },
  { key: 'nominee', label: 'Nominee', half: true },
  { key: 'remindTime', label: 'Remind at (blank = morning brief)', kind: 'time' }
];

export function DepositsPanel() {
  const deps = useStore(s => s.data.deposits) ?? [];
  const update = useStore(s => s.update);
  const [edit, setEdit] = useState<Partial<Deposit> | null>(null);
  const [view, setView] = useState<string | null>(() => takeFocus(useStore.getState().data.deposits ?? [])?.id ?? null);
  const open = deps.find(d => d.id === view);
  const live = deps.filter(d => !d.closed && d.maturity >= todayIso()).sort((a, b) => a.maturity.localeCompare(b.maturity));
  const matured = deps.filter(d => d.closed || d.maturity < todayIso());
  const inr = live.filter(d => (d.currency ?? 'INR') === 'INR');
  const save = async (r: Record<string, any>) => {
    if (!r.bank?.trim() || !r.principal || !r.start || !r.maturity) { useStore.getState().toast('Add the bank, amount, start and maturity dates', 'warn'); return; }
    const d: Deposit = { id: r.id ?? randomId(), createdAt: r.createdAt ?? new Date().toISOString(), source: r.source ?? { channel: 'manual' }, kind: r.kind ?? 'fd', bank: r.bank.trim(), accountNo: r.accountNo || undefined, principal: +r.principal, rate: r.rate != null ? +r.rate : undefined, start: r.start, maturity: r.maturity, maturityAmount: r.maturityAmount ? +r.maturityAmount : undefined, payout: r.payout ?? 'cumulative', currency: r.currency ?? 'INR', nominee: r.nominee || undefined, closed: r.closed, remindTime: r.remindTime || undefined };
    await update(x => { x.deposits = [...(x.deposits ?? []).filter(y => y.id !== d.id), d]; });
    useStore.getState().toast('Deposit saved — you’ll be reminded before it matures');
  };
  return (
    <>
      {live.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Put in so far" value={<MoneyText amount={inr.reduce((s, d) => s + paidIn(d), 0)} compact />} sub={`${live.length} active`} bg="#D9E0C8" />
          <StatTile label="At maturity" value={<MoneyText amount={inr.reduce((s, d) => s + maturityOf(d), 0)} compact />} sub={live[0] ? `next ${dmy(live[0].maturity)}` : ''} bg="#CBE4DD" />
        </div>
      )}
      <Button full onClick={() => setEdit({ kind: 'fd', payout: 'cumulative', currency: 'INR', start: todayIso() })}><Plus size={16} /> Add a deposit</Button>
      {deps.length === 0 ? <Empty icon={<Landmark size={26} />} title="No deposits yet" body="Add fixed or recurring deposits. Navras shows today’s value and what you get at maturity, and reminds you 30, 7 and 1 day before each one matures." /> : (
        <div className="space-y-2.5">
          {[...live, ...matured].map(d => {
            const left = daysUntil(d.maturity);
            return (
              <button key={d.id} onClick={() => setView(d.id)} className={`pressable block w-full rounded-[22px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)] ${matured.includes(d) ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><div className="text-[15px] font-bold">{d.bank} <span className="font-medium text-[#6E675D]">· {d.kind.toUpperCase()}</span></div><div className="num truncate text-[12.5px] text-[#6E675D]">{d.accountNo ?? ''}{d.rate ? `${d.accountNo ? ' · ' : ''}${d.rate}%` : ''}</div></div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${toneCls(left)}`}>{left != null && left < 0 ? 'Matured' : `Matures ${dmy(d.maturity)}`}</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
                  <div><div className="text-[#6E675D]">{d.kind === 'rd' ? 'Monthly' : 'Amount'}</div><b className="num"><MoneyText amount={d.principal} currency={d.currency} /></b></div>
                  <div><div className="text-[#6E675D]">Value today</div><b className="num"><MoneyText amount={Math.round(depositValueToday(d))} currency={d.currency} /></b></div>
                  <div><div className="text-[#6E675D]">At maturity</div><b className="num"><MoneyText amount={Math.round(maturityOf(d))} currency={d.currency} /></b></div>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {edit && <RecordEditor title={edit.id ? 'Edit deposit' : 'Add a deposit'} fields={D_FIELDS} initial={edit} onSave={save} onClose={() => setEdit(null)} />}
      {open && <RecordView title={`${open.bank} · ${open.kind.toUpperCase()}`} fields={D_FIELDS} rec={{ ...open, maturityAmount: open.maturityAmount ?? Math.round(maturityOf(open)) }}
        actions={<ShareButton build={() => depositPackage(open)} />}
        top={<div className="mb-3 rounded-2xl bg-[#CBE4DD] p-3 text-[13px] font-semibold">Value today <MoneyText amount={Math.round(depositValueToday(open))} currency={open.currency} /> · matures {relDay(open.maturity).toLowerCase()}{open.maturityAmount ? '' : ' (maturity amount estimated)'}</div>}
        onEdit={() => { setView(null); setEdit(open); }} onClose={() => setView(null)}
        onDelete={() => update(x => { x.deposits = (x.deposits ?? []).filter(y => y.id !== open.id); })} />}
    </>
  );
}

// ---------------- Loans ----------------
const KIND_OPTS: [string, string][] = [['home', 'Home loan'], ['car', 'Car loan'], ['personal', 'Personal loan'], ['education', 'Education loan'], ['gold', 'Gold loan'], ['other', 'Other']];
/** Two ways to enter a loan: from the original sanction, or just what's left today. */
const lFields = (r: Record<string, any>): FieldSpec[] => {
  const now = r.mode === 'now';
  return [
    { key: 'mode', label: 'Entering', kind: 'select', options: [['original', 'Original loan'], ['now', 'What’s left now']] },
    { key: 'kind', label: 'Type', kind: 'select', options: KIND_OPTS, half: true },
    { key: 'lender', label: 'Lender', half: true },
    { key: 'accountNo', label: 'Loan account number' },
    { key: 'principal', label: now ? 'Outstanding now (or leave blank)' : 'Loan amount', kind: 'money', half: true },
    { key: 'rate', label: 'Interest rate (% a year)', kind: 'percent', half: true },
    { key: 'tenureMonths', label: now ? 'EMIs remaining' : 'Tenure (months)', kind: 'number', half: true },
    { key: 'firstEmi', label: now ? 'Next EMI date' : 'First EMI date', kind: 'date', half: true },
    { key: 'emi', label: now ? 'EMI amount' : 'EMI (leave blank to calculate)', kind: 'money', half: true },
    { key: 'currency', label: 'Currency', kind: 'select', options: CUR, half: true },
    { key: 'remindTime', label: 'Remind at (blank = morning brief)', kind: 'time' }
  ];
};

export function LoansPanel() {
  const loans = useStore(s => s.data.loans) ?? [];
  const update = useStore(s => s.update);
  const [edit, setEdit] = useState<Partial<Loan> | null>(null);
  const [view, setView] = useState<string | null>(() => takeFocus(useStore.getState().data.loans ?? [])?.id ?? null);
  const open = loans.find(l => l.id === view);
  const active = loans.filter(l => !l.closed && loanStatus(l).left > 0);
  const inr = active.filter(l => (l.currency ?? 'INR') === 'INR');
  const save = async (r: Record<string, any>) => {
    const now = r.mode === 'now';
    if (!r.lender?.trim() || r.rate == null || !r.tenureMonths || !r.firstEmi || (!r.principal && !(now && r.emi))) { useStore.getState().toast(now ? 'Add the lender, rate, EMIs remaining, next EMI date, and the outstanding or EMI' : 'Add the lender, amount, rate, tenure and first EMI date', 'warn'); return; }
    // "What's left now" with only the EMI known: outstanding = present value of the remaining EMIs.
    const i = +r.rate / 1200, n = Math.round(+r.tenureMonths);
    const principal = r.principal ? +r.principal : i ? +r.emi * (1 - Math.pow(1 + i, -n)) / i : +r.emi * n;
    const l: Loan = { id: r.id ?? randomId(), createdAt: r.createdAt ?? new Date().toISOString(), source: r.source ?? { channel: 'manual' }, kind: r.kind ?? 'home', lender: r.lender.trim(), accountNo: r.accountNo || undefined, principal: Math.round(principal * 100) / 100, rate: +r.rate, tenureMonths: n, firstEmi: r.firstEmi, emi: r.emi ? +r.emi : undefined, currency: r.currency ?? 'INR', closed: r.closed, fromNow: now || undefined, remindTime: r.remindTime || undefined };
    await update(x => { x.loans = [...(x.loans ?? []).filter(y => y.id !== l.id), l]; });
    useStore.getState().toast(`Loan saved — EMI ${Math.round(l.emi ?? emiOf(l.principal, l.rate, l.tenureMonths)).toLocaleString('en-IN')}, reminders on before each due date`);
  };
  return (
    <>
      {active.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Outstanding" value={<MoneyText amount={inr.reduce((s, l) => s + loanStatus(l).outstanding, 0)} compact />} sub={`${active.length} loan${active.length > 1 ? 's' : ''}`} bg="#F2DED5" />
          <StatTile label="EMIs a month" value={<MoneyText amount={Math.round(inr.reduce((s, l) => s + loanStatus(l).emi, 0))} />} sub={(() => { const n = active.map(l => loanStatus(l).nextDue).filter(Boolean).sort()[0]; return n ? `next ${dmy(n)}` : ''; })()} bg="#F3D9A4" />
        </div>
      )}
      <Button full onClick={() => setEdit({ mode: 'original', kind: 'home', currency: 'INR', firstEmi: addMonths(todayIso(), 1) } as any)}><Plus size={16} /> Add a loan</Button>
      {loans.length === 0 ? <Empty icon={<HandCoins size={26} />} title="No loans yet" body="Add a loan once (amount, rate, tenure, first EMI date). Navras works out the EMI and what’s left, and reminds you 3 days and 1 day before every EMI." /> : (
        <div className="space-y-2.5">
          {loans.map(l => {
            const s = loanStatus(l);
            const done = l.closed || s.left === 0;
            return (
              <button key={l.id} onClick={() => setView(l.id)} className={`pressable block w-full rounded-[22px] bg-white p-4 text-left shadow-[0_0_0_1px_rgba(25,23,20,.04)] ${done ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><div className="text-[15px] font-bold">{l.lender} <span className="font-medium text-[#6E675D]">· {KIND_OPTS.find(o => o[0] === l.kind)?.[1]}</span></div><div className="num truncate text-[12.5px] text-[#6E675D]">{l.accountNo ?? ''}{`${l.accountNo ? ' · ' : ''}${l.rate}% · ${l.fromNow ? `${s.left} EMIs left` : `${s.paid}/${l.tenureMonths} EMIs paid`}`}</div></div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${toneCls((daysUntil(s.nextDue) ?? 99) <= 3 ? 1 : 99)}`}>{done ? 'Closed' : `EMI ${dmy(s.nextDue)}`}</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
                  <div><div className="text-[#6E675D]">EMI</div><b className="num"><MoneyText amount={Math.round(s.emi)} currency={l.currency} /></b></div>
                  <div><div className="text-[#6E675D]">Outstanding</div><b className="num"><MoneyText amount={Math.round(s.outstanding)} currency={l.currency} compact /></b></div>
                  <div><div className="text-[#6E675D]">Ends</div><b className="num">{new Date(`${s.lastEmi}T12:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</b></div>
                </div>
                {!done && <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[#191714]/[.07]"><div className="h-full rounded-full bg-[#191714]" style={{ width: `${(s.paid / l.tenureMonths) * 100}%` }} /></div>}
              </button>
            );
          })}
        </div>
      )}
      {edit && <RecordEditor title={edit.id ? 'Edit loan' : 'Add a loan'} fields={lFields} initial={{ mode: (edit as any).fromNow ? 'now' : 'original', ...edit }} onSave={save} onClose={() => setEdit(null)} />}
      {open && (() => { const s = loanStatus(open); return (
        <RecordView title={`${open.lender}`} fields={lFields({ mode: open.fromNow ? 'now' : 'original' }).filter(f => f.key !== 'mode')} rec={{ ...open, emi: open.emi ?? Math.round(s.emi) }}
          actions={<ShareButton build={() => loanPackage(open)} />}
          top={<div className="mb-3 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-[#F2DED5] p-3"><div className="text-[11.5px] font-semibold text-[#6E675D]">Outstanding</div><div className="text-[17px] font-bold"><MoneyText amount={Math.round(s.outstanding)} currency={open.currency} /></div></div>
            <div className="rounded-2xl bg-[#F3D9A4] p-3"><div className="text-[11.5px] font-semibold text-[#6E675D]">Next EMI</div><div className="text-[17px] font-bold">{s.nextDue ? dmy(s.nextDue) : '—'}</div></div>
            <div className="rounded-2xl bg-[#191714]/[.04] p-3"><div className="text-[11.5px] font-semibold text-[#6E675D]">EMIs left</div><div className="text-[17px] font-bold">{s.left}</div></div>
            <div className="rounded-2xl bg-[#191714]/[.04] p-3"><div className="text-[11.5px] font-semibold text-[#6E675D]">Interest still to pay</div><div className="text-[17px] font-bold"><MoneyText amount={Math.round(s.interestLeft)} currency={open.currency} compact /></div></div>
          </div>}
          onEdit={() => { setView(null); setEdit(open); }} onClose={() => setView(null)}
          onDelete={() => update(x => { x.loans = (x.loans ?? []).filter(y => y.id !== open.id); })} />
      ); })()}
    </>
  );
}
