// Reminders: medicines, dues, renewals, trips, birthdays, morning brief.
// Native (Capacitor): OS-scheduled local notifications that fire even when the app is closed.
// Web/PWA: notifications fired while the app (or its service worker) is alive.

import { newerBill } from './dues';
import { ownerOf } from './types';
import { Capacitor } from '@capacitor/core';
import type { VaultData } from './types';
import { addDays, todayIso, nextAnnual, shortDate } from './format';
import { fmtMoney } from './money';
import { dosesOf } from './meds';
import { status as cycleStatus } from './cycle';
import { legsOf } from './ingest/flights';
import { upcomingEmis, loanStatus } from './finance';
import { occurrences, REPEAT_LABEL } from './repeat';

import { cityOf, tzOf, isDomestic } from './ingest/airports';
import { isShown } from './sections';
import { eventOccurrences, liveEvent, fmtTimeRange } from './calendar';
import type { SectionId } from './types';

/** Which section each reminder belongs to (by its key), so switched-off sections stay quiet. */
const KEY_SECTION: Record<string, SectionId> = {
  med: 'health', cycle: 'health', card: 'money', bill: 'bills', sub: 'subscriptions', trip: 'travel', checkin: 'travel', leave: 'travel', chart: 'travel',
  bday: 'people', order: 'orders', tkt: 'travel', dep: 'investments', emi: 'investments', pol: 'notes', idexp: 'notes', note: 'notes', noteexp: 'notes'
};

/** Is this medicine scheduled on that day (date range + chosen weekdays)? */
export function medDueOn(m: { startDate: string; endDate?: string; days?: number[] }, day: string): boolean {
  if (m.startDate > day || (m.endDate && m.endDate < day)) return false;
  if (!m.days?.length || m.days.length === 7) return true;
  return m.days.includes(new Date(`${day}T00:00:00`).getDay());
}

/** Days-before alerts for a reminder: always 1 day before (time to arrange rent, funds…), plus any the user picked.
 *  Daily reminders skip it (yesterday's own alert already covers that). */
export function reminderLeads(n: { repeat?: string; before?: number[] }): number[] {
  const set = new Set((n.before ?? []).filter(b => b > 0));
  if (n.repeat !== 'daily') set.add(1);
  return [...set].sort((a, b) => b - a);
}

export interface PlannedNotification { id: number; title: string; body: string; at: Date }

const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 2_000_000_000; };
const atTime = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00`);

export function planNotifications(v: VaultData, days = 7, max = 60): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const t = todayIso();
  const now = Date.now();
  const add = (key: string, title: string, body: string, at: Date) => { const sec = KEY_SECTION[key.split('-')[0]]; if (+at > now && (!sec || isShown(v, sec))) out.push({ id: hash(key), title, body, at }); };
  // Each item can carry its own reminder time; without one, it comes at the morning brief time.
  const brief = v.settings.morningBriefTime || '08:00';
  const tm = (x?: { remindTime?: string }) => x?.remindTime || brief;
  const horizon = addDays(t, days);

  for (let i = 0; i < days; i++) {
    const day = addDays(t, i);
    add(`brief-${day}`, 'Your Navras brief is ready', 'Today’s dues, trips, medicines and birthdays in one view.', atTime(day, v.settings.morningBriefTime));
    for (const m of v.medicines) {
      if (!medDueOn(m, day)) continue;
      for (const d of dosesOf(m, v.settings.mealTimes)) add(`med-${m.id}-${day}-${d.time}`, `💊 Time for ${m.name}`, d.slot ? d.label : 'Tap to mark as taken', atTime(day, d.time));
    }
  }
  const dueSoon = (due: string | undefined, key: string, title: string, body: string, time: string) => {
    if (!due) return;
    for (const before of [3, 1, 0]) add(`${key}-${due}-${before}`, title, `${body} · ${before === 0 ? 'due today' : `due in ${before} day${before > 1 ? 's' : ''}`}`, atTime(addDays(due, -before), time));
  };
  for (const c of v.cards) if (!c.paid && (c.outstanding ?? 0) > 0) dueSoon(c.dueDate, `card-${c.id}`, `${c.institution} ••${c.last4 ?? ''}`, fmtMoney(c.outstanding, c.currency), tm(c));
  // Repeating bills (rent, school fees…) keep reminding for each coming due date, paid or not.
  for (const b of v.bills) {
    if (!b.dueDate) continue;
    const rep = b.recurring && b.recurring !== 'none' ? b.recurring : undefined;
    // A newer bill from the same payee replaces this one's repeats (its own amount, its own reminders).
    const replaced = rep && newerBill(b, v.bills);
    const dates = rep && !replaced ? occurrences(b.dueDate, rep, b.paid ? addDays(b.dueDate, 1) : t, addDays(horizon, 3), 4, b.until) : b.paid ? [] : [b.dueDate];
    for (const due of dates) dueSoon(due, `bill-${b.id}`, b.payee, fmtMoney(b.amount, b.currency), tm(b));
  }
  for (const s of v.subscriptions) { const until = s.validTill ?? s.renewsOn; if (s.active && until) for (const b of [2, 1]) add(`sub-${s.id}${b === 1 ? '-1' : ''}`, `${s.merchant} ${s.autoRenew === false ? 'expires' : 'renews'} ${b === 1 ? 'tomorrow' : 'in 2 days'}`, `${fmtMoney(s.amount, s.currency)} · manage it in the app if not needed`, atTime(addDays(until, -b), tm(s))); }
  for (const tr of v.trips) {
    if (tr.status === 'cancelled') continue;
    const legs = legsOf(tr).filter(l => !l.cancelled);
    if (!legs.length) {
      if (!tr.start) continue;
      const start = new Date(tr.start);
      add(`trip-${tr.id}`, `Tomorrow: ${tr.title}`, `${tr.carrier ?? ''} ${tr.number ?? ''}`.trim(), new Date(+start - 24 * 3600e3));
      continue;
    }
    // Per flight: web check-in (48 h before) and a day-before reminder with terminal and baggage.
    legs.forEach((l, i) => {
      if (!l.depart) return;              // no departure time known: nothing to remind about
      // Departure is printed in the airport's local time: turn it into a real moment.
      const tz = tzOf(l.from);
      const dep = tz != null && l.depart.length > 10 ? new Date(Date.parse(`${l.depart}:00Z`) - tz * 3600e3) : new Date(l.depart);
      const place = (c: string, n?: string) => (cityOf(c) !== c ? cityOf(c) : n ?? c);
      const route = `${place(l.from, l.fromName)} → ${place(l.to, l.toName)}`;
      const who = ownerOf(tr);   // someone else's trip shared with you: "Vinayak's …"
      const checkedBag = (l.baggage ?? tr.baggage)?.checked;
      const bag = checkedBag ? ` · checked bag ${checkedBag}` : '';
      if (tr.mode === 'flight') add(`checkin-${tr.id}-${i}-${l.depart}`, `Web check-in open: ${who}${l.number ?? route}`, `${route} · PNR ${l.pnr ?? tr.pnr ?? '—'}`, new Date(+dep - 48 * 3600e3));
      add(`trip-${tr.id}-${i}-${l.depart}`, `Tomorrow ${l.depart.slice(11, 16)}: ${who}${route}`, `${[l.number, l.fromTerminal && `Terminal ${l.fromTerminal}`].filter(Boolean).join(' · ')}${bag}`, new Date(+dep - 24 * 3600e3));
      // Leave for the airport: domestic 3 h before take-off (be there 2 h before),
      // international 4 h before (be there 3 h before).
      if (tr.mode === 'train' && l.depart.length > 10) {
        // Leave 90 min before departure (be on the platform 30 min early). If any berth is not
        // confirmed yet, a nudge just before the chart is prepared (about 4 h before departure).
        const berth = tr.passengers?.[0]?.seat ? ` · ${tr.passengers[0].seat}` : '';
        const reach = new Date(Date.parse(`${l.depart}:00Z`) - 30 * 60e3).toISOString().slice(11, 16);
        add(`leave-${tr.id}-${i}-${l.depart}`, who ? `🚆 ${who}${l.number ?? route} departs at ${l.depart.slice(11, 16)}` : `🚆 Leave for the station now · ${l.number ?? route} at ${l.depart.slice(11, 16)}`,
          `${route}${berth} · ${who ? 'shared with you' : `be on the platform by ${reach}`} · PNR ${tr.pnr ?? '—'}`, new Date(+dep - 90 * 60e3));
        const waiting = (tr.passengers ?? []).filter(p => p.status && p.status !== 'Confirmed' && p.status !== 'Cancelled');
        if (waiting.length) add(`chart-${tr.id}-${i}-${l.depart}`, `🚆 Check PNR ${tr.pnr ?? ''}: chart is prepared soon`, `${waiting.length} not confirmed yet (${waiting.map(p => p.status).join(', ')}) · ${l.number ?? route}`, new Date(+dep - 4.5 * 3600e3));
      } else if (l.depart.length > 10) {
        const dom = isDomestic(l.from, l.to);
        const reach = new Date(Date.parse(`${l.depart}:00Z`) - (dom ? 2 : 3) * 3600e3).toISOString().slice(11, 16);
        add(`leave-${tr.id}-${i}-${l.depart}`, who ? `✈ ${who}${l.number ?? route} departs at ${l.depart.slice(11, 16)}` : `✈ Leave for the airport now · ${l.number ?? route} at ${l.depart.slice(11, 16)}`,
          `${route}${l.fromTerminal ? ` · Terminal ${l.fromTerminal}` : ''} · ${who ? 'shared with you' : `be at the airport by ${reach} (${dom ? '2 h before a domestic flight' : '3 h before an international flight'})`} · PNR ${l.pnr ?? tr.pnr ?? '—'}`,
          new Date(+dep - (dom ? 3 : 4) * 3600e3));
      }
    });
  }
  for (const p of v.people) {
    const nb = nextAnnual(p.birthday ?? p.anniversary);
    if (nb) add(`bday-${p.id}-${nb}-1`, `${p.name}'s ${p.birthday ? 'birthday' : 'anniversary'} is tomorrow`, 'Time to plan a wish or a gift', atTime(addDays(nb, -1), tm(p)));
    if (nb) add(`bday-${p.id}-${nb}`, `${p.name}'s ${p.birthday ? 'birthday' : 'anniversary'} is today`, 'Send your wishes 🎉', atTime(nb, tm(p)));
  }
  // Weekly sweep reminder for inboxes that cannot auto-forward (e.g. free Yahoo).
  for (const mb of v.mailboxes.filter(m => m.mode === 'manual' && m.status !== 'revoked')) {
    for (let i = 0; i < days; i++) {
      const day = addDays(t, i);
      if (new Date(`${day}T00:00:00`).getDay() === 0) add(`sweep-${mb.id}-${day}`, `1-minute sweep: ${mb.label}`, 'Search your inbox with the Navras query and forward new bills and statements.', atTime(day, '10:30'));
    }
  }
  for (const o of v.orders ?? []) {
    if (!o.expected || ['delivered', 'cancelled', 'returned', 'refunded'].includes(o.status)) continue;
    add(`order-${o.id}-${o.expected}`, `📦 Arriving today: ${o.items.slice(0, 40)}`, `${o.merchant}${o.courier ? ' via ' + o.courier : ''}`, atTime(o.expected, tm(o)));
  }
  // P-Track: discreet wording on purpose (lock screens are visible to others).
  if (v.cycle?.remind && v.identity.gender === 'female') {
    const st = cycleStatus(v.cycle);
    if (st.nextStart && !st.lateBy) add(`cycle-${st.nextStart}`, 'Cycle reminder', 'Open Navras → Health → P-Track', atTime(addDays(st.nextStart, -2), '09:00'));
  }
  // Deposits: 30, 7 and 1 day before maturity.
  for (const d of v.deposits ?? []) if (!d.closed) for (const before of [30, 7, 1, 0]) add(`dep-${d.id}-${before}`, before ? `${d.bank} ${d.kind.toUpperCase()} matures in ${before} day${before > 1 ? 's' : ''}` : `${d.bank} ${d.kind.toUpperCase()} matures today`, `${d.accountNo ? `No. ${d.accountNo} · ` : ''}decide: renew or withdraw`, atTime(addDays(d.maturity, -before), tm(d)));
  // Loans: 3 days and 1 day before each of the next EMIs, and on the day.
  for (const l of v.loans ?? []) if (!l.closed) for (const due of upcomingEmis(l, 3)) for (const before of [3, 1, 0]) add(`emi-${l.id}-${due}-${before}`, before ? `${l.lender} EMI in ${before} day${before > 1 ? 's' : ''}` : `${l.lender} EMI due today`, `${fmtMoney(Math.round(loanStatus(l).emi), l.currency ?? 'INR')} · keep the balance in your account`, atTime(addDays(due, -before), tm(l)));
  // Insurance: 30, 7 and 1 day before renewal.
  // A single-premium policy (a trip's travel cover) doesn't renew: no renewal reminders for it.
  for (const p of v.policies ?? []) if (p.renewal && p.frequency !== 'single') for (const before of [30, 7, 1, 0]) add(`pol-${p.id}-${before}`, before ? `${p.insurer} ${p.kind} policy renews in ${before} day${before > 1 ? 's' : ''}` : `${p.insurer} ${p.kind} policy renews today`, `${p.policyNo ? `Policy ${p.policyNo} · ` : ''}${p.premium ? `premium ${fmtMoney(p.premium, p.currency ?? 'INR')}` : 'check the renewal'}`, atTime(addDays(p.renewal, -before), tm(p)));
  for (const x of v.ids ?? []) if (x.validTo) for (const before of [60, 30, 7, 1, 0]) add(`idexp-${x.id}-${before}`, before ? `${x.type} expires in ${before} day${before > 1 ? 's' : ''}` : `${x.type} expires today`, `${x.number ? `No. ${x.number} · ` : ''}valid till ${x.validTo}`, atTime(addDays(x.validTo, -before), tm(x)));
  // Reminders: their own time (or the brief time), repeating if set, plus any "days before".
  for (const n of v.notes) {
    if (!n.remindAt || n.done) continue;
    const time = n.remindAt.length > 10 ? n.remindAt.slice(11, 16) : tm(n);
    for (const day of occurrences(n.remindAt.slice(0, 10), n.repeat, t, addDays(horizon, 31), 6, n.until)) {
      add(`note-${n.id}-${day}`, n.title, n.body.slice(0, 80) || (n.repeat && n.repeat !== 'none' ? REPEAT_LABEL[n.repeat] : 'Reminder'), atTime(day, time));
      for (const b of reminderLeads(n)) add(`note-${n.id}-${day}-b${b}`, b === 1 ? `Tomorrow: ${n.title}` : `${n.title} in ${b} days`, `${shortDate(day)}${n.remindAt.length > 10 ? ` at ${time}` : ''} · ${b === 1 ? 'arrange what you need today' : 'coming up'}`, atTime(addDays(day, -b), time));
    }
  }
  // Tickets: the evening before (at the brief time) and two hours before the show.
  for (const k of v.tickets ?? []) {
    if (!k.start || k.status === 'cancelled' || k.start.slice(0, 10) < t) continue;
    const day = k.start.slice(0, 10), time = k.start.length > 10 ? k.start.slice(11, 16) : undefined;
    const where = k.venue ? ` · ${k.venue.split(',')[0]}` : '';
    add(`tkt-${k.id}-d1`, `Tomorrow: ${k.title}${time ? ` at ${time}` : ''}`, `${k.quantity ? `${k.quantity} tickets` : 'Tickets'}${where}${k.qr ? ' · QR in Navras' : k.ticketsApp ? ` · in the ${k.ticketsApp}` : ''}`, atTime(addDays(day, -1), brief));
    if (time) add(`tkt-${k.id}-h2`, `In 2 hours: ${k.title}`, `${time}${where}${k.seats ? ` · seats ${k.seats}` : ''}${k.qr ? ' · open Navras for the QR' : ''}`, new Date(+atTime(day, time) - 2 * 3600e3));
  }
  // Calendar events: the event's own reminder (else 15 min before; all-day at the brief time), and a day before.
  for (const e of v.events ?? []) {
    if (!liveEvent(e)) continue;
    for (const occ of eventOccurrences(e, t, addDays(horizon, 1), 20)) {
      const where = e.location ? ` · ${e.location.split(',')[0]}` : '';
      if (e.allDay) {
        add(`evt-${e.key}-${occ}`, `Today: ${e.title}`, `All day${where}`, atTime(occ, brief));
        add(`evt-${e.key}-${occ}-d1`, `Tomorrow: ${e.title}`, `All day${where}`, atTime(addDays(occ, -1), brief));
        continue;
      }
      const at = Date.parse(occ);
      const lead = e.alarmMins ?? 15;
      const range = fmtTimeRange(e, occ);
      add(`evt-${e.key}-${occ}`, lead ? `In ${lead >= 60 && lead % 60 === 0 ? `${lead / 60} h` : `${lead} min`}: ${e.title}` : `Now: ${e.title}`, `${range}${where}`, new Date(at - lead * 60e3));
      add(`evt-${e.key}-${occ}-d1`, `Tomorrow: ${e.title}`, `${range}${where}`, new Date(at - 24 * 3600e3));
    }
  }
  for (const n of v.notes) if (n.expiry && !n.remindAt) for (const b of [30, 7, 1]) add(`noteexp-${n.id}-${b}`, `${n.title}: deadline in ${b} day${b > 1 ? 's' : ''}`, `Due ${n.expiry}`, atTime(addDays(n.expiry, -b), tm(n)));
  return out.sort((a, b) => +a.at - +b.at).slice(0, max); // iOS caps pending local notifications at 64
}

let webTimers: number[] = [];

export async function requestPermission(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  }
  if (!('Notification' in globalThis)) return false;
  return (await Notification.requestPermission()) === 'granted';
}

export async function scheduleAll(v: VaultData): Promise<number> {
  const plan = planNotifications(v);
  if (Capacitor.isNativePlatform()) {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
    await LocalNotifications.schedule({ notifications: plan.map(p => ({ id: p.id, title: p.title, body: p.body, schedule: { at: p.at, allowWhileIdle: true } })) });
    return plan.length;
  }
  webTimers.forEach(clearTimeout);
  webTimers = [];
  if (v.push?.enabled) {
    // Server-delivered push covers locked-screen delivery; no duplicate in-page timers.
    const { syncPushSchedule } = await import('./push');
    return syncPushSchedule(v).catch(() => 0);
  }
  if (!('Notification' in globalThis) || Notification.permission !== 'granted') return 0;
  const horizon = Date.now() + 24 * 3600e3;
  for (const p of plan.filter(p => +p.at < horizon)) {
    webTimers.push(window.setTimeout(async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg) reg.showNotification(p.title, { body: p.body, icon: '/icon.svg', tag: String(p.id) });
      else new Notification(p.title, { body: p.body });
    }, +p.at - Date.now()));
  }
  return plan.length;
}
