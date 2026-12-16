// Turns an item into a read-only share package (label → value lines + its documents).
import type { Trip, IdDoc, Policy, Note, Bill, Deposit, Loan } from './types';
import type { SharePackage } from './sharelink';
import { legsOf, fmtMinutes } from './ingest/flights';
import { fmtMoney } from './money';
import { loanStatus, maturityOf } from './finance';
import { REPEAT_LABEL } from './repeat';

const d = (iso?: string) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const f = (rows: [string, string | number | undefined | null][]): [string, string][] => rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)]);
type Base = Omit<SharePackage, 'files' | 'sharedAt' | 'from' | 'v'>;

/** The item as data, minus this phone's own bookkeeping (files travel separately, encrypted). */
const rec = (x: object): Record<string, unknown> => {
  const { source, createdAt, files, file, sharedBy, sharedRef, sourceText, ...rest } = x as Record<string, unknown>;
  void source; void createdAt; void files; void file; void sourceText;
  // Forwarding something you were sent keeps the original owner's name on it.
  return { ...rest, ...(sharedBy ? { sharedBy, sharedRef } : {}) };
};

export function tripPackage(t: Trip): Base {
  const rows: [string, string | undefined][] = [['PNR', t.pnr], ['Booking no.', t.bookingNo]];
  legsOf(t).forEach((l, i) => rows.push(
    [`Flight ${i + 1}`, `${l.number ?? ''} ${l.carrier ?? ''}`.trim() || undefined],
    [`Flight ${i + 1} · from`, `${l.from}${l.fromTerminal ? ` T${l.fromTerminal}` : ''} · ${d(l.depart)} ${l.depart.slice(11, 16)}`],
    [`Flight ${i + 1} · to`, `${l.to}${l.toTerminal ? ` T${l.toTerminal}` : ''}${l.arrive ? ` · ${d(l.arrive)} ${l.arrive.slice(11, 16)}` : ''}`],
    [`Flight ${i + 1} · details`, [l.cabin, l.seat && `Seat ${l.seat}`, l.meal, fmtMinutes(l.minutes)].filter(Boolean).join(' · ') || undefined]
  ));
  (t.passengers ?? []).forEach(p => rows.push([`Passenger`, `${p.name}${p.eticket ? ` · e-ticket ${p.eticket}` : ''}`]));
  if (t.baggage) rows.push(['Baggage', [t.baggage.cabin && `Cabin ${t.baggage.cabin}`, t.baggage.checked && `Checked ${t.baggage.checked}`].filter(Boolean).join(' · ')]);
  return { kind: 'trip', record: rec(t), title: t.title, subtitle: `${d(t.start)}${t.end && t.end.slice(0, 10) !== (t.start ?? '').slice(0, 10) ? ` – ${d(t.end)}` : ''}`, fields: f(rows) };
}
export const idPackage = (x: IdDoc): Base => ({ kind: 'id', record: rec(x), title: x.type, subtitle: x.name, fields: f([['ID number', x.number], ['Full name as per ID', x.name], ['Valid from', d(x.validFrom)], ['Valid to', d(x.validTo)], ...(x.extra ?? []).map(e => [e.label, e.value] as [string, string])]) });
export const policyPackage = (p: Policy): Base => ({ kind: 'policy', record: rec(p), title: `${p.insurer} · ${p.kind} insurance`, subtitle: p.policyNo, fields: f([['Policy number', p.policyNo], ['Insurer', p.insurer], ['Covered', p.insured], ['Sum insured', p.sumInsured != null ? fmtMoney(p.sumInsured, p.currency) : undefined], ['Premium', p.premium != null ? `${fmtMoney(p.premium, p.currency)} ${p.frequency ?? ''}` : undefined], ['Start', d(p.start)], ['Renewal', d(p.renewal)], ['Nominee', p.nominee], ['Claims helpline', p.agent]]) });
export const notePackage = (n: Note): Base => ({ kind: 'note', record: rec(n), title: n.title, fields: f([['Note', n.body], ['Reminder', n.remindAt ? `${d(n.remindAt)}${n.remindAt.length > 10 ? ` ${n.remindAt.slice(11, 16)}` : ''}` : undefined], ['Repeats', n.repeat && n.repeat !== 'none' ? REPEAT_LABEL[n.repeat] : undefined], ['Deadline', d(n.expiry)]]) });
export const billPackage = (b: Bill): Base => ({ kind: 'bill', record: rec(b), title: b.payee, subtitle: b.category, fields: f([['Amount', b.amount != null ? fmtMoney(b.amount, b.currency) : undefined], ['Due date', d(b.dueDate)], ['Repeats', b.recurring && b.recurring !== 'none' ? REPEAT_LABEL[b.recurring] : undefined], ['Reference', b.reference]]) });
export const depositPackage = (x: Deposit): Base => ({ kind: 'deposit', record: rec(x), title: `${x.bank} ${x.kind.toUpperCase()}`, fields: f([['Deposit no.', x.accountNo], ['Amount', fmtMoney(x.principal, x.currency)], ['Rate', x.rate != null ? `${x.rate}%` : undefined], ['Start', d(x.start)], ['Maturity', d(x.maturity)], ['At maturity', fmtMoney(Math.round(maturityOf(x)), x.currency)], ['Nominee', x.nominee]]) });
export const loanPackage = (l: Loan): Base => { const s = loanStatus(l); return { kind: 'loan', record: rec(l), title: `${l.lender} ${l.kind} loan`, fields: f([['Loan account', l.accountNo], ['EMI', fmtMoney(Math.round(s.emi), l.currency)], ['Next EMI', d(s.nextDue)], ['EMIs left', s.left], ['Outstanding', fmtMoney(Math.round(s.outstanding), l.currency)], ['Rate', `${l.rate}%`]]) }; };
