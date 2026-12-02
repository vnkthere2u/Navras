import type { VaultData, SectionId, SourceRef } from './types';
import { daysUntil, nextAnnual, todayIso, addDays } from './format';
import { holdingValue } from './market';

export interface TimelineItem {
  key: string;
  date: string;          // YYYY-MM-DD
  time?: string;
  section: SectionId;
  title: string;
  detail: string;
  amount?: number;
  source?: SourceRef;
  urgent?: boolean;
}

export function buildTimeline(v: VaultData, horizonDays = 30, from = todayIso()): TimelineItem[] {
  const end = addDays(from, horizonDays);
  const inRange = (d?: string) => !!d && d.slice(0, 10) >= addDays(from, -3) && d.slice(0, 10) <= end;
  const out: TimelineItem[] = [];
  for (const c of v.cards) {
    if (c.paid || !(c.outstanding! > 0) || !inRange(c.dueDate)) continue;
    out.push({ key: `c${c.id}`, date: c.dueDate!, section: 'money', title: `${c.institution} ••${c.last4 ?? ''}`, detail: `Card bill · min ₹${(c.minDue ?? 0).toLocaleString('en-IN')}`, amount: c.outstanding, source: c.source, urgent: (daysUntil(c.dueDate) ?? 99) <= 3 });
  }
  for (const b of v.bills) {
    if (b.paid || !inRange(b.dueDate)) continue;
    out.push({ key: `b${b.id}`, date: b.dueDate!, section: 'bills', title: b.payee, detail: b.category === 'loan' ? 'EMI' : b.category === 'insurance' ? 'Premium' : 'Bill', amount: b.amount, source: b.source, urgent: (daysUntil(b.dueDate) ?? 99) <= 2 });
  }
  for (const s of v.subscriptions) {
    if (!s.active || !inRange(s.renewsOn)) continue;
    out.push({ key: `s${s.id}`, date: s.renewsOn!, section: 'subscriptions', title: s.merchant, detail: `Renews · ${s.cycle}`, amount: s.amount, source: s.source });
  }
  for (const t of v.trips) {
    if (!inRange(t.start)) continue;
    out.push({ key: `t${t.id}`, date: t.start.slice(0, 10), time: t.start.length > 10 ? t.start.slice(11, 16) : undefined, section: 'travel', title: t.title, detail: [t.carrier, t.number, t.pnr && `PNR ${t.pnr}`].filter(Boolean).join(' · '), source: t.source });
  }
  for (const p of v.people) {
    const d = nextAnnual(p.birthday ?? p.anniversary, from);
    if (!inRange(d)) continue;
    out.push({ key: `p${p.id}`, date: d!, section: 'people', title: p.name, detail: p.birthday ? `Birthday${p.relation ? ' · ' + p.relation : ''}` : 'Anniversary', source: p.source });
  }
  for (const n of v.notes) {
    if (n.done) continue;
    if (inRange(n.remindAt)) out.push({ key: `n${n.id}`, date: n.remindAt!.slice(0, 10), section: n.color === 'rose' ? 'health' : 'notes', title: n.title, detail: 'Reminder', source: n.source });
    if (n.expiry && (daysUntil(n.expiry) ?? 999) <= 90 && (daysUntil(n.expiry) ?? -1) >= 0) out.push({ key: `e${n.id}`, date: n.expiry, section: 'notes', title: n.title, detail: 'Expires', source: n.source, urgent: (daysUntil(n.expiry) ?? 99) <= 30 });
  }
  return out.sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
}

export function snapshot(v: VaultData) {
  const t = todayIso();
  const week = addDays(t, 7);
  const dueWeek = [...v.cards.filter(c => !c.paid && c.dueDate && c.dueDate <= week).map(c => c.outstanding ?? 0), ...v.bills.filter(b => !b.paid && b.dueDate && b.dueDate <= week).map(b => b.amount ?? 0)].reduce((a, b) => a + b, 0);
  const cardOutstanding = v.cards.reduce((s, c) => s + (c.paid ? 0 : c.outstanding ?? 0), 0);
  const invested = v.holdings.reduce((s, h) => s + h.invested, 0);
  const value = v.holdings.reduce((s, h) => s + holdingValue(h), 0);
  const subsMonthly = v.subscriptions.filter(s => s.active).reduce((s, x) => s + (x.amount ?? 0) * ({ weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 }[x.cycle]), 0);
  const nextTrip = v.trips.filter(x => x.start.slice(0, 10) >= t).sort((a, b) => a.start.localeCompare(b.start))[0];
  return { dueWeek, cardOutstanding, invested, value, gain: value - invested, subsMonthly, nextTrip };
}
