import type { VaultData, SectionId, SourceRef, Bill } from './types';
import { ownerOf } from './types';
import { daysUntil, nextAnnual, todayIso, addDays } from './format';
import { holdingValue } from './market';
import { toINR, addTotal, type Totals } from './money';
import { legsOf, tripUpcoming, tripNextDate } from './ingest/flights';
import { upcomingEmis, loanStatus, maturityOf } from './finance';
import { billDues, billCalendar, liveSubscription, SUB_PER_MONTH } from './dues';
import { nextOccurrence, occurrences } from './repeat';
import { cityOf } from './ingest/airports';
import { isShown } from './sections';
import { eventOccurrences, liveEvent, localParts } from './calendar';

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
  ref?: { id: string; tab?: [string, string]; route?: SectionId };   // the item itself (its screen opens on it)
  eventId?: string;      // a calendar event (opens its details)
  occurrence?: string;   // which occurrence of a repeating event
}

/** Upcoming items. `calendar` mode lists exactly [from, from+horizon], including past/paid items and every
 *  occurrence of repeating ones; the default mode is "what's next": anything you still have to act on (an unpaid card or
 *  bill, a one-time reminder not marked done, a policy not renewed, a matured deposit, an expired ID or deadline) stays,
 *  however overdue, until it is closed; other past items drop off after 3 days and past travel at once. */
export function buildTimeline(v: VaultData, horizonDays = 30, from = todayIso(), calendar = false): TimelineItem[] {
  const end = addDays(from, horizonDays);
  const today = todayIso();
  const inRange = (d?: string) => !!d && d.slice(0, 10) >= (calendar ? from : addDays(from, -3)) && d.slice(0, 10) <= end;
  // Travel on a past day is done (reminders went out beforehand), so it is never "overdue".
  // Open items stay until they are closed (paid, done, renewed), however late.
  const open = (d?: string) => !!d && d.slice(0, 10) <= end && (!calendar || d.slice(0, 10) >= from);
  const travelOk = (d?: string) => inRange(d) && (calendar || d!.slice(0, 10) >= today);
  const out: TimelineItem[] = [];
  for (const c of v.cards) {
    if ((c.paid && !calendar) || !(c.outstanding! > 0) || !(calendar ? inRange(c.dueDate) : open(c.dueDate))) continue;
    out.push({ ref: { id: c.id }, key: `c${c.id}`, date: c.dueDate!, section: 'money', title: `${c.institution} ••${c.last4 ?? ''}`, detail: 'Card bill', amount: c.outstanding, currency: c.currency, source: c.source, urgent: (daysUntil(c.dueDate) ?? 99) <= 3 });
  }
  const billDetail = (b: Bill) => (b.category === 'loan' ? 'EMI' : b.category === 'insurance' ? 'Premium' : 'Bill');
  if (calendar) {
    for (const b of v.bills) for (const d of billCalendar(b, v.bills, from, end))
      out.push({ ref: { id: b.id }, key: `b${b.id}${d}`, date: d, section: 'bills', title: b.payee, detail: billDetail(b), amount: b.amount, currency: b.currency, source: b.source, urgent: !b.paid && d === b.dueDate && d < today });
  } else {
    for (const x of billDues(v.bills, from, end, today))
      out.push({ ref: { id: x.bill.id }, key: `b${x.bill.id}${x.date}`, date: x.date, section: 'bills', title: x.bill.payee, detail: x.expected ? `${billDetail(x.bill)} · expected${x.estimate ? ', amount as last time' : ''}` : billDetail(x.bill), amount: x.amount, currency: x.currency, source: x.bill.source, urgent: !x.expected && (daysUntil(x.date) ?? 99) <= 2 });
  }
  for (const s of v.subscriptions) {
    const until = s.validTill ?? s.renewsOn;
    if (!s.active || !inRange(until)) continue;
    out.push({ ref: { id: s.id }, key: `s${s.id}`, date: until!, section: 'subscriptions', title: s.merchant, detail: s.autoRenew === false ? 'Expires' : `Renews · ${s.cycle}`, amount: s.amount, currency: s.currency, source: s.source });
  }
  for (const o of v.orders ?? []) {
    if ((!calendar && ['delivered', 'cancelled', 'returned', 'refunded'].includes(o.status)) || !inRange(o.expected)) continue;
    out.push({ ref: { id: o.id }, key: `o${o.id}`, date: o.expected!, section: 'orders', title: o.items, detail: `${o.merchant} · delivery`, source: o.source });
  }
  for (const t of v.trips) {
    if (t.status === 'cancelled') continue;
    const legs = legsOf(t).filter(l => !l.cancelled);
    if (!legs.length) {
      if (travelOk(t.start)) out.push({ ref: { id: t.id }, key: `t${t.id}`, date: t.start.slice(0, 10), time: t.start.length > 10 ? t.start.slice(11, 16) : undefined, section: 'travel', title: t.title, detail: [t.carrier, t.number, t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · '), source: t.source });
      continue;
    }
    legs.forEach((l, i) => {
      if (!travelOk(l.depart)) return;
      if (!l.depart) return;
      out.push({ ref: { id: t.id }, key: `t${t.id}-${i}`, date: l.depart.slice(0, 10), time: l.depart.length > 10 ? l.depart.slice(11, 16) : undefined, section: 'travel', title: `${ownerOf(t)}${cityOf(l.from)} → ${cityOf(l.to)}`, detail: [l.number, l.fromTerminal && `T${l.fromTerminal}`, t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · '), source: t.source });
    });
  }
  for (const p of v.people) {
    const d = nextAnnual(p.birthday ?? p.anniversary, from);
    if (!inRange(d) || (!calendar && p.wishedFor === d)) continue;
    out.push({ ref: { id: p.id }, key: `p${p.id}`, date: d!, section: 'people', title: p.name, detail: p.birthday ? `Birthday${p.relation ? ' · ' + p.relation : ''}` : 'Anniversary', source: p.source });
  }
  for (const d of v.deposits ?? []) if (!d.closed && open(d.maturity)) out.push({ ref: { id: d.id, tab: ['navras.investTab', 'deposits'] }, key: `dep${d.id}`, date: d.maturity, section: 'investments', title: `${d.bank} ${d.kind.toUpperCase()} matures`, detail: d.accountNo ? `No. ${d.accountNo}` : 'Deposit', amount: Math.round(maturityOf(d)), currency: d.currency ?? 'INR', source: d.source });
  for (const l of v.loans ?? []) if (!l.closed) for (const due of upcomingEmis(l, calendar ? 40 : 2, from)) if (inRange(due)) out.push({ ref: { id: l.id, tab: ['navras.investTab', 'loans'] }, key: `emi${l.id}${due}`, date: due, section: 'investments', title: `${l.lender} EMI`, detail: `${l.kind} loan`, amount: Math.round(loanStatus(l).emi), currency: l.currency ?? 'INR', source: l.source });
  for (const p of v.policies ?? []) if (p.renewal && open(p.renewal)) out.push({ ref: { id: p.id, tab: ['navras.notesTab', 'insurance'] }, key: `pol${p.id}`, date: p.renewal, section: 'notes', title: `${p.insurer} policy renews`, detail: p.policyNo ? `Policy ${p.policyNo}` : `${p.kind} insurance`, amount: p.premium, currency: p.currency ?? 'INR', source: p.source });
  for (const x of v.ids ?? []) {
    const d = daysUntil(x.validTo);
    if (x.validTo && d != null && (calendar ? inRange(x.validTo) : d <= 60)) out.push({ ref: { id: x.id, tab: ['navras.notesTab', 'ids'] }, key: `id${x.id}`, date: x.validTo, section: 'notes', title: `${x.type} ${d < 0 && !calendar ? 'expired' : 'expires'}`, detail: x.number ? `No. ${x.number}` : 'Renew it soon', source: x.source, urgent: d <= 30 });
  }
  // Tickets (movies, concerts, events) on their day; past ones drop off.
  for (const k of v.tickets ?? []) {
    if (!k.start || k.status === 'cancelled') continue;
    const day = k.start.slice(0, 10);
    if (!(calendar ? inRange(day) : day >= today && day <= end)) continue;
    out.push({ ref: { id: k.id, tab: ['navras.travelTab', 'tickets'] }, key: `tk${k.id}`, date: day, time: k.start.length > 10 ? k.start.slice(11, 16) : undefined, section: 'travel', title: k.title, detail: [k.kind === 'movie' ? 'Movie' : 'Event', k.venue?.split(',')[0] ?? k.provider].filter(Boolean).join(' · '), amount: undefined, source: k.source });
  }
  // Calendar events (Google Calendar, invites): every occurrence in range; once over, they drop off.
  const nowMs = Date.now();
  for (const e of v.events ?? []) {
    if (!liveEvent(e)) continue;
    const dur = e.end && !e.allDay ? Date.parse(e.end) - Date.parse(e.start) : 0;
    for (const occ of eventOccurrences(e, calendar ? from : today, end)) {
      if (!calendar && (e.allDay ? occ < today : Date.parse(occ) + Math.max(dur, 0) < nowMs)) continue;
      const p = localParts(occ);
      out.push({ key: `ev${e.id}${occ}`, date: p.date, time: p.time, section: 'today', title: e.title, detail: [e.allDay ? 'All day' : 'Meeting', e.location?.split(',')[0]].filter(Boolean).join(' · '), source: e.source, eventId: e.id, occurrence: occ, urgent: !e.allDay && Date.parse(occ) - nowMs < 3600e3 && Date.parse(occ) > nowMs });
    }
  }
  for (const n of v.notes) {
    if (n.done && !calendar) continue;
    if (calendar) {
      if (n.remindAt) for (const d of occurrences(n.remindAt.slice(0, 10), n.repeat, from, end, 62, n.until))
        out.push({ ref: { id: n.id, tab: ['navras.notesTab', 'notes'], route: 'notes' }, key: `n${n.id}${d}`, date: d, time: n.remindAt.length > 10 ? n.remindAt.slice(11, 16) : undefined, section: n.color === 'rose' ? 'health' : 'notes', title: n.title, detail: 'Reminder', source: n.source });
      if (n.expiry && inRange(n.expiry)) out.push({ ref: { id: n.id, tab: ['navras.notesTab', 'notes'], route: 'notes' }, key: `e${n.id}`, date: n.expiry, section: 'notes', title: n.title, detail: 'Expires', source: n.source });
      continue;
    }
    // A one-time reminder stays until it is marked done; a repeating one shows its next date (or one just missed).
    const once = !n.repeat || n.repeat === 'none';
    const next = n.remindAt ? (once ? n.remindAt.slice(0, 10) : nextOccurrence(n.remindAt.slice(0, 10), n.repeat, addDays(from, -3), n.until)) : undefined;
    if (once ? open(next) : inRange(next)) out.push({ ref: { id: n.id, tab: ['navras.notesTab', 'notes'], route: 'notes' }, key: `n${n.id}`, date: next!, time: n.remindAt!.length > 10 ? n.remindAt!.slice(11, 16) : undefined, section: n.color === 'rose' ? 'health' : 'notes', title: n.title, detail: 'Reminder', source: n.source });
    if (n.expiry && (daysUntil(n.expiry) ?? 999) <= 90) out.push({ ref: { id: n.id, tab: ['navras.notesTab', 'notes'], route: 'notes' }, key: `e${n.id}`, date: n.expiry, section: 'notes', title: n.title, detail: (daysUntil(n.expiry) ?? 0) < 0 ? 'Deadline passed' : 'Expires', source: n.source, urgent: (daysUntil(n.expiry) ?? 99) <= 30 });
  }
  return out.filter(i => isShown(v, i.section)).sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
}

export function snapshot(v: VaultData) {
  const t = todayIso();
  const week = addDays(t, 7);
  const fx = v.fx;
  const dueWeek = [
    ...v.cards.filter(c => !c.paid && c.dueDate && c.dueDate <= week).map(c => toINR(c.outstanding, c.currency, fx)),
    ...billDues(v.bills, '0000-01-01', week, t).map(x => toINR(x.amount, x.currency, fx))
  ].reduce((a, b) => a + b, 0);
  const cardOutstanding = v.cards.reduce((s, c) => s + (c.paid ? 0 : toINR(c.outstanding, c.currency, fx)), 0);
  const invested = v.holdings.reduce((s, h) => s + h.invested, 0);
  const value = v.holdings.reduce((s, h) => s + holdingValue(h), 0);
  const subsMonthly = v.subscriptions.filter(s => liveSubscription(s, t)).reduce((s, x) => s + toINR(x.amount, x.currency, fx) * SUB_PER_MONTH[x.cycle], 0);
  const ahead = v.trips.filter(x => tripUpcoming(x, t)).sort((a, b) => tripNextDate(a, t).localeCompare(tripNextDate(b, t)));
  const nextTrip = ahead.find(x => x.mode !== 'hotel') ?? ahead[0];
  // The same figures kept in each item's own currency (shown as AED … with ~₹ underneath).
  const dueWeekBy: Totals = {};
  for (const c of v.cards) if (!c.paid && c.dueDate && c.dueDate <= week) addTotal(dueWeekBy, c.outstanding, c.currency ?? 'INR');
  for (const x of billDues(v.bills, '0000-01-01', week, t)) addTotal(dueWeekBy, x.amount, x.currency);
  const subsMonthlyBy: Totals = {};
  for (const x of v.subscriptions) if (liveSubscription(x, t)) addTotal(subsMonthlyBy, x.amount, x.currency ?? 'INR', SUB_PER_MONTH[x.cycle]);
  const hasForeign = [...v.cards, ...v.bills, ...v.subscriptions].some(x => (x as { currency?: string }).currency && (x as { currency?: string }).currency !== 'INR');
  return { dueWeek, dueWeekBy, subsMonthlyBy, cardOutstanding, invested, value, gain: value - invested, subsMonthly, nextTrip, hasForeign };
}

/** Open the screen an item lives on, with that item shown (screens pick it up via takeFocus). */
export function focusItem(it: Pick<TimelineItem, 'ref'>) {
  if (!it.ref) return;
  if (it.ref.tab) sessionStorage.setItem(it.ref.tab[0], it.ref.tab[1]);
  sessionStorage.setItem('navras.focus', it.ref.id);
}
