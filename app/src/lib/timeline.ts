import type { VaultData, SectionId, SourceRef } from './types';
import { ownerOf } from './types';
import { daysUntil, nextAnnual, todayIso, addDays } from './format';
import { holdingValue } from './market';
import { toINR, addTotal, type Totals } from './money';
import { legsOf, tripUpcoming, tripNextDate } from './ingest/flights';
import { upcomingEmis, loanStatus, maturityOf } from './finance';
import { nextOccurrence, occurrences } from './repeat';
import { cityOf } from './ingest/airports';

export interface TimelineItem {
  key: string;
  date: string;          // YYYY-MM-DD
  time?: string;
  section: SectionId;
  title: string;
  detail: string;
  amount?: number;
  currency?: string;
  source?: SourceRef;
  urgent?: boolean;
}

/** Upcoming items. `calendar` mode lists exactly [from, from+horizon], including past/paid items and every
 *  occurrence of repeating ones; the default mode is "what's next" (overdue dues kept for 3 days, past travel dropped). */
export function buildTimeline(v: VaultData, horizonDays = 30, from = todayIso(), calendar = false): TimelineItem[] {
  const end = addDays(from, horizonDays);
  const today = todayIso();
  const inRange = (d?: string) => !!d && d.slice(0, 10) >= (calendar ? from : addDays(from, -3)) && d.slice(0, 10) <= end;
  // Travel on a past day is done (reminders went out beforehand), so it is never "overdue".
  const travelOk = (d?: string) => inRange(d) && (calendar || d!.slice(0, 10) >= today);
  const out: TimelineItem[] = [];
  for (const c of v.cards) {
    if ((c.paid && !calendar) || !(c.outstanding! > 0) || !inRange(c.dueDate)) continue;
    out.push({ key: `c${c.id}`, date: c.dueDate!, section: 'money', title: `${c.institution} ••${c.last4 ?? ''}`, detail: 'Card bill', amount: c.outstanding, currency: c.currency, source: c.source, urgent: (daysUntil(c.dueDate) ?? 99) <= 3 });
  }
  for (const b of v.bills) {
    if (!b.dueDate) continue;
    // Repeating bills show their next due date; one-off bills only until paid.
    const rep = b.recurring && b.recurring !== 'none' ? b.recurring : undefined;
    if (calendar) {
      for (const d of occurrences(b.dueDate, rep, from, end, 60, b.until))
        out.push({ key: `b${b.id}${d}`, date: d, section: 'bills', title: b.payee, detail: b.category === 'loan' ? 'EMI' : b.category === 'insurance' ? 'Premium' : 'Bill', amount: b.amount, currency: b.currency, source: b.source, urgent: !b.paid && d === b.dueDate && d < today });
      continue;
    }
    const due = rep ? (b.paid ? nextOccurrence(b.dueDate, rep, addDays(b.dueDate, 1) > from ? addDays(b.dueDate, 1) : from, b.until) : b.dueDate) : b.paid ? undefined : b.dueDate;
    if (!due || !inRange(due)) continue;
    out.push({ key: `b${b.id}${due}`, date: due, section: 'bills', title: b.payee, detail: b.category === 'loan' ? 'EMI' : b.category === 'insurance' ? 'Premium' : 'Bill', amount: b.amount, currency: b.currency, source: b.source, urgent: (daysUntil(b.dueDate) ?? 99) <= 2 });
  }
  for (const s of v.subscriptions) {
    const until = s.validTill ?? s.renewsOn;
    if (!s.active || !inRange(until)) continue;
    out.push({ key: `s${s.id}`, date: until!, section: 'subscriptions', title: s.merchant, detail: s.autoRenew === false ? 'Expires' : `Renews · ${s.cycle}`, amount: s.amount, currency: s.currency, source: s.source });
  }
  for (const o of v.orders ?? []) {
    if ((!calendar && ['delivered', 'cancelled', 'returned', 'refunded'].includes(o.status)) || !inRange(o.expected)) continue;
    out.push({ key: `o${o.id}`, date: o.expected!, section: 'orders', title: o.items, detail: `${o.merchant} · delivery`, source: o.source });
  }
  for (const t of v.trips) {
    if (t.status === 'cancelled') continue;
    const legs = legsOf(t).filter(l => !l.cancelled);
    if (!legs.length) {
      if (travelOk(t.start)) out.push({ key: `t${t.id}`, date: t.start.slice(0, 10), time: t.start.length > 10 ? t.start.slice(11, 16) : undefined, section: 'travel', title: t.title, detail: [t.carrier, t.number, t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · '), source: t.source });
      continue;
    }
    legs.forEach((l, i) => {
      if (!travelOk(l.depart)) return;
      out.push({ key: `t${t.id}-${i}`, date: l.depart.slice(0, 10), time: l.depart.length > 10 ? l.depart.slice(11, 16) : undefined, section: 'travel', title: `${ownerOf(t)}${cityOf(l.from)} → ${cityOf(l.to)}`, detail: [l.number, l.fromTerminal && `T${l.fromTerminal}`, t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · '), source: t.source });
    });
  }
  for (const p of v.people) {
    const d = nextAnnual(p.birthday ?? p.anniversary, from);
    if (!inRange(d) || (!calendar && p.wishedFor === d)) continue;
    out.push({ key: `p${p.id}`, date: d!, section: 'people', title: p.name, detail: p.birthday ? `Birthday${p.relation ? ' · ' + p.relation : ''}` : 'Anniversary', source: p.source });
  }
  for (const d of v.deposits ?? []) if (!d.closed && inRange(d.maturity)) out.push({ key: `dep${d.id}`, date: d.maturity, section: 'investments', title: `${d.bank} ${d.kind.toUpperCase()} matures`, detail: d.accountNo ? `No. ${d.accountNo}` : 'Deposit', amount: Math.round(maturityOf(d)), currency: d.currency ?? 'INR', source: d.source });
  for (const l of v.loans ?? []) if (!l.closed) for (const due of upcomingEmis(l, calendar ? 40 : 2, from)) if (inRange(due)) out.push({ key: `emi${l.id}${due}`, date: due, section: 'investments', title: `${l.lender} EMI`, detail: `${l.kind} loan`, amount: Math.round(loanStatus(l).emi), currency: l.currency ?? 'INR', source: l.source });
  for (const p of v.policies ?? []) if (p.renewal && inRange(p.renewal)) out.push({ key: `pol${p.id}`, date: p.renewal, section: 'notes', title: `${p.insurer} policy renews`, detail: p.policyNo ? `Policy ${p.policyNo}` : `${p.kind} insurance`, amount: p.premium, currency: p.currency ?? 'INR', source: p.source });
  for (const x of v.ids ?? []) {
    const d = daysUntil(x.validTo);
    if (x.validTo && d != null && (calendar ? inRange(x.validTo) : d >= 0 && d <= 60)) out.push({ key: `id${x.id}`, date: x.validTo, section: 'notes', title: `${x.type} expires`, detail: x.number ? `No. ${x.number}` : 'Renew it soon', source: x.source, urgent: d <= 30 });
  }
  for (const n of v.notes) {
    if (n.done && !calendar) continue;
    if (calendar) {
      if (n.remindAt) for (const d of occurrences(n.remindAt.slice(0, 10), n.repeat, from, end, 62, n.until))
        out.push({ key: `n${n.id}${d}`, date: d, time: n.remindAt.length > 10 ? n.remindAt.slice(11, 16) : undefined, section: n.color === 'rose' ? 'health' : 'notes', title: n.title, detail: 'Reminder', source: n.source });
      if (n.expiry && inRange(n.expiry)) out.push({ key: `e${n.id}`, date: n.expiry, section: 'notes', title: n.title, detail: 'Expires', source: n.source });
      continue;
    }
    const next = n.remindAt ? nextOccurrence(n.remindAt.slice(0, 10), n.repeat, addDays(from, -3), n.until) : undefined;
    if (inRange(next)) out.push({ key: `n${n.id}`, date: next!, time: n.remindAt!.length > 10 ? n.remindAt!.slice(11, 16) : undefined, section: n.color === 'rose' ? 'health' : 'notes', title: n.title, detail: 'Reminder', source: n.source });
    if (n.expiry && (daysUntil(n.expiry) ?? 999) <= 90 && (daysUntil(n.expiry) ?? -1) >= 0) out.push({ key: `e${n.id}`, date: n.expiry, section: 'notes', title: n.title, detail: 'Expires', source: n.source, urgent: (daysUntil(n.expiry) ?? 99) <= 30 });
  }
  return out.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
}

export function snapshot(v: VaultData) {
  const t = todayIso();
  const week = addDays(t, 7);
  const fx = v.fx;
  const dueWeek = [
    ...v.cards.filter(c => !c.paid && c.dueDate && c.dueDate <= week).map(c => toINR(c.outstanding, c.currency, fx)),
    ...v.bills.filter(b => !b.paid && b.dueDate && b.dueDate <= week).map(b => toINR(b.amount, b.currency, fx))
  ].reduce((a, b) => a + b, 0);
  const cardOutstanding = v.cards.reduce((s, c) => s + (c.paid ? 0 : toINR(c.outstanding, c.currency, fx)), 0);
  const invested = v.holdings.reduce((s, h) => s + h.invested, 0);
  const value = v.holdings.reduce((s, h) => s + holdingValue(h), 0);
  const subsMonthly = v.subscriptions.filter(s => s.active).reduce((s, x) => s + toINR(x.amount, x.currency, fx) * ({ weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 }[x.cycle]), 0);
  const ahead = v.trips.filter(x => tripUpcoming(x, t)).sort((a, b) => tripNextDate(a, t).localeCompare(tripNextDate(b, t)));
  const nextTrip = ahead.find(x => x.mode !== 'hotel') ?? ahead[0];
  // The same figures kept in each item's own currency (shown as AED … with ~₹ underneath).
  const dueWeekBy: Totals = {};
  for (const c of v.cards) if (!c.paid && c.dueDate && c.dueDate <= week) addTotal(dueWeekBy, c.outstanding, c.currency ?? 'INR');
  for (const b of v.bills) if (!b.paid && b.dueDate && b.dueDate <= week) addTotal(dueWeekBy, b.amount, b.currency ?? 'INR');
  const subsMonthlyBy: Totals = {};
  for (const x of v.subscriptions) if (x.active) addTotal(subsMonthlyBy, x.amount, x.currency ?? 'INR', ({ weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 })[x.cycle]);
  const hasForeign = [...v.cards, ...v.bills, ...v.subscriptions].some(x => (x as { currency?: string }).currency && (x as { currency?: string }).currency !== 'INR');
  return { dueWeek, dueWeekBy, subsMonthlyBy, cardOutstanding, invested, value, gain: value - invested, subsMonthly, nextTrip, hasForeign };
}
