import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { RefreshCw, Inbox, Check, UserRound, ArrowUpRight, ShieldCheck, CalendarDays, Bell } from 'lucide-react';
import { useStore, type Route } from '../lib/store';
import { buildTimeline, snapshot, focusItem } from '../lib/timeline';
import { billDues } from '../lib/dues';
import { todayIso, relDay, daysUntil, shortDate, nextAnnual, ageOn, addDays, ampm, ticketTime } from '../lib/format';
import { section, SUBTEXT, shownSections, isShown } from '../lib/sections';
import { Card, SectionTitle, SampleTag, LedgerRow, Ledger, Sparkline } from '../components/ui';
import { Art, NavrasMark, type ArtName } from '../components/Art';
import { fmtMoney } from '../lib/money';
import { medDueOn } from '../lib/notify';
import { upcomingEmis, loanStatus, maturityOf } from '../lib/finance';
import { nextLeg, legsOf } from '../lib/ingest/flights';
import { cityOf } from '../lib/ingest/airports';
import { nextOccurrence } from '../lib/repeat';
import { dosesOf } from '../lib/meds';
import { WishSheet } from './People';
import { needsPan } from './Inbox';
import { EventSheet } from '../components/EventSheet';
import { useFestive, festiveGreeting, Garland } from '../components/Festive';
import { SosButton, useSos } from '../components/Sos';
import { arrivingToday } from './Orders';
import { setupState, inboxStatus, learningPhase } from '../lib/setup';
import { GMAIL_CONNECT_URL } from '../lib/connect';
import { InstallSheet } from '../components/InstallApp';
import { DidYouKnow } from '../components/DidYouKnow';
import { MarketStrip } from '../components/MarketStrip';
import { QuickTell, TellBar } from '../components/QuickTell';
import { Amt, TotalAmt, useApproxInr } from '../components/Amt';
import { portfolioReturns } from '../lib/market';
import { DayTotal, dayPeriod } from '../components/DayChange';
import type { SectionId } from '../lib/types';

interface Action { key: string; section: SectionId; title: string; sub: string; art: ArtName; onTap: () => void; urgent?: boolean; always?: boolean; when?: string }

export function Today() {
  const data = useStore(s => s.data);
  const go = useStore(s => s.go);
  const approx = useApproxInr();
  const syncAll = useStore(s => s.syncAll);
  const syncing = useStore(s => s.syncing);
  const prog = useStore(s => s.syncProgress);
  const waiting = useStore(s => s.mailWaiting);
  const askAlerts = useStore(s => s.needsAlertPermission);
  const festive = useFestive();
  const update = useStore(s => s.update);
  const [wishId, setWishId] = useState<string | null>(null);
  const [evt, setEvt] = useState<{ id: string; occ?: string } | null>(null);
  const [tell, setTell] = useState<false | 'text' | 'voice'>(false);
  const [install, setInstall] = useState(false);
  const sos = useSos();
  const t = todayIso();
  const snap = useMemo(() => snapshot(data), [data]);
  const setup = setupState(data);
  const ret = useMemo(() => portfolioReturns(data.holdings), [data.holdings]);
  const timeline = useMemo(() => buildTimeline(data, 14), [data]);
  const next5 = useMemo(() => timeline.filter(it => it.date <= addDays(todayIso(), 4)), [timeline]);
  const name = data.identity.fullName?.split(' ')[0];
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';

  const meds = data.medicines.flatMap(m => medDueOn(m, t) ? dosesOf(m, data.settings.mealTimes).map(d => ({ m, time: d.time, label: d.slot ? d.label : ampm(d.time), done: !!m.taken[t]?.includes(d.time) })) : [])
    .sort((a, b) => a.time.localeCompare(b.time));
  // Medicines appear only once their time has come and they aren't marked taken
  // (the reminder rings at the time); future doses stay out of the way.
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setClock(new Date()), 60e3); return () => clearInterval(i); }, []);
  const nowHM = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`;
  const medsLeft = isShown(data, 'health') ? meds.filter(x => !x.done && x.time <= nowHM) : [];

  const toggleMed = (id: string, time: string) => update(d => {
    const m = d.medicines.find(x => x.id === id)!;
    const list = m.taken[t] ?? [];
    const has = list.includes(time);
    m.taken[t] = has ? list.filter(x => x !== time) : [...list, time];
    if (m.stock != null) m.stock = Math.max(0, m.stock + (has ? 1 : -1));
  });

  // ---- Everything that needs you today, as action tiles ----
  const actions = useMemo<Action[]>(() => {
    const out: Action[] = [];
    const goS = (s: SectionId, id?: string) => () => { if (id) sessionStorage.setItem('navras.focus', id); go({ name: s } as Route); };
    const soon = (d?: string, n = 3) => d && (daysUntil(d) ?? 99) <= n;
    for (const c of data.cards) if (!c.paid && (c.outstanding ?? 0) > 0 && soon(c.dueDate))
      out.push({ when: c.dueDate, key: `c${c.id}`, section: 'money', art: 'card', title: `${c.institution.replace(/ Bank$/, '')} card due`, sub: `${(daysUntil(c.dueDate) ?? 0) < 0 ? `overdue since ${shortDate(c.dueDate)}` : relDay(c.dueDate).toLowerCase()} · ${fmtMoney(c.outstanding, c.currency)}${approx(c.outstanding, c.currency) ? ` (${approx(c.outstanding, c.currency)})` : ''}`, onTap: goS('money', c.id), urgent: (daysUntil(c.dueDate) ?? 9) <= 1 });
    // Bills: the same list the Bills screen, timeline and reminders use (see lib/dues).
    for (const x of billDues(data.bills, t, addDays(t, 3), t)) {
      const b = x.bill;
      const amt = x.amount != null ? `${x.estimate ? 'about ' : ''}${fmtMoney(x.amount, x.currency)}${approx(x.amount, x.currency) ? ` (${approx(x.amount, x.currency)})` : ''}` : '';
      out.push({ when: x.date, key: `b${b.id}${x.date}`, section: 'bills', art: 'bulb', title: `Pay ${b.payee.split(/\s[—–-]\s/)[0].trim()}`, sub: [(daysUntil(x.date) ?? 0) < 0 ? `overdue since ${shortDate(x.date)}` : relDay(x.date).toLowerCase(), amt, x.expected ? 'expected' : ''].filter(Boolean).join(' · '), onTap: goS('bills', b.id), urgent: (daysUntil(x.date) ?? 9) <= 0 });
    }
    for (const o of data.orders ?? []) if (arrivingToday(o, t))
      out.push({ when: t, key: `o${o.id}`, section: 'orders', art: 'parcel', title: `${o.items.split(' ').slice(0, 3).join(' ')} arriving`, sub: `today · ${o.merchant}`, onTap: goS('orders', o.id) });
    for (const p of data.people) {
      const nd = nextAnnual(p.birthday ?? p.anniversary);
      if (!soon(nd, 2) || p.wishedFor === nd) continue;
      const age = ageOn(p.birthday ?? p.anniversary, nd!);
      out.push({ when: nd, key: `p${p.id}`, section: 'people', art: 'gift', title: p.birthday ? `${p.name.split(' ')[0]} turns ${age ?? ''}`.trim() : `${p.name} anniversary`, sub: `${relDay(nd).toLowerCase()} · send a wish`, onTap: () => setWishId(p.id) });
    }

    for (const tr of data.trips) {
      if (tr.mode === 'hotel' || tr.status === 'cancelled') continue;
      // The next flight still to fly — the return leg of a booking counts once the outbound has flown.
      const leg = nextLeg(tr, t);
      const when = leg?.depart ?? tr.start;
      if (!soon(when, 2) || when.slice(0, 10) < t) continue;
      const what = leg && legsOf(tr).length > 1 ? `${cityOf(leg.from)} → ${cityOf(leg.to)}` : tr.title;
      // Only flights are "Fly …"; trains "Train …"; anything else (an event saved as a trip) keeps its own name.
      const verb = tr.mode === 'train' ? 'Train' : tr.mode === 'flight' || (!tr.mode && legsOf(tr).length) ? 'Fly' : '';
      out.push({ when: when.slice(0, 10), key: `t${tr.id}${when}`, section: 'travel', art: 'plane', title: tr.sharedBy ? `${tr.sharedBy} ${tr.mode === 'train' ? 'travels' : 'flies'} ${leg ? `${cityOf(leg.from)} → ${cityOf(leg.to)}` : what.replace(`${tr.sharedBy}'s `, '')}` : `${verb ? `${verb} ` : ''}${what}`, sub: `${relDay(when).toLowerCase()}${ticketTime(when) ? ' · ' + ticketTime(when) : ''}`, onTap: () => { sessionStorage.setItem('navras.focus', tr.id); go({ name: 'travel' }); } });
    }
    for (const s of data.subscriptions) { const u = s.validTill ?? s.renewsOn; if (s.active && soon(u, 3) && u! >= t) out.push({ key: `s${s.id}`, section: 'subscriptions', art: 'loop', title: `${s.merchant} ${s.autoRenew === false ? 'expires' : 'renews'}`, sub: `${relDay(u).toLowerCase()} · ${fmtMoney(s.amount, s.currency)}${approx(s.amount, s.currency) ? ` (${approx(s.amount, s.currency)})` : ''}`, onTap: goS('subscriptions', s.id) }); }
    const tab = (s: SectionId, key: string, val: string, id?: string) => () => { sessionStorage.setItem(key, val); if (id) sessionStorage.setItem('navras.focus', id); go({ name: s } as Route); };
    const money = (a?: number, cur = 'INR') => (a ? ` · ${fmtMoney(a, cur)}${approx(a, cur) ? ` (${approx(a, cur)})` : ''}` : '');
    const when = (d: string) => ((daysUntil(d) ?? 0) < 0 ? `overdue since ${shortDate(d)}` : relDay(d).toLowerCase());
    for (const l of data.loans ?? []) {
      if (l.closed) continue;
      const due = upcomingEmis(l, 1, t)[0];
      if (due && soon(due, 3)) out.push({ key: `emi${l.id}`, section: 'investments', art: 'coins', title: `${l.lender} EMI`, sub: `${when(due)}${money(Math.round(loanStatus(l, t).emi), l.currency ?? 'INR')}`, onTap: tab('investments', 'navras.investTab', 'loans', l.id), urgent: due <= t });
    }
    for (const d of data.deposits ?? []) if (!d.closed && soon(d.maturity, 7))
      out.push({ key: `dep${d.id}`, section: 'investments', art: 'plant', title: `${d.bank} ${d.kind.toUpperCase()} ${d.maturity < t ? 'matured' : 'matures'}`, sub: `${d.maturity < t ? `matured ${shortDate(d.maturity)}` : when(d.maturity)}${money(Math.round(maturityOf(d)), d.currency ?? 'INR')} · renew or withdraw`, onTap: tab('investments', 'navras.investTab', 'deposits', d.id), urgent: d.maturity <= t });
    for (const p of data.policies ?? []) if (p.renewal && soon(p.renewal, 15))
      out.push({ key: `pol${p.id}`, section: 'notes', art: 'shield', title: `${p.insurer} policy ${p.renewal < t ? 'lapsed?' : 'renews'}`, sub: `${when(p.renewal)}${money(p.premium, p.currency ?? 'INR')}`, onTap: tab('notes', 'navras.notesTab', 'insurance', p.id), urgent: (daysUntil(p.renewal) ?? 9) <= 3 });
    for (const x of data.ids ?? []) if (x.validTo && soon(x.validTo, 30))
      out.push({ key: `id${x.id}`, section: 'notes', art: 'shield', title: `${x.type} ${x.validTo < t ? 'expired' : 'expires'}`, sub: `${x.validTo < t ? `on ${shortDate(x.validTo)}` : relDay(x.validTo).toLowerCase()} · renew it`, onTap: tab('notes', 'navras.notesTab', 'ids', x.id), urgent: (daysUntil(x.validTo) ?? 9) <= 7 });
    for (const n of data.notes) if (!n.done && n.expiry && soon(n.expiry, 7))
      out.push({ key: `ne${n.id}`, section: 'notes', art: 'notebook', title: `${n.title} ${n.expiry < t ? 'deadline passed' : 'expires'}`, sub: n.expiry < t ? `overdue since ${shortDate(n.expiry)}` : relDay(n.expiry).toLowerCase(), onTap: tab('notes', 'navras.notesTab', 'notes', n.id), urgent: n.expiry <= t });
    // Fund statements waiting only for the PAN: ask directly (one field, then they open themselves).
    const lockedFunds = data.pending.filter(p => p.locked);
    if (needsPan(lockedFunds, data.identity.pan)) out.push({ key: 'pan', section: 'investments', always: true, urgent: true, art: 'plant', title: `Add your PAN to open ${lockedFunds.length} statement${lockedFunds.length > 1 ? 's' : ''}`, sub: 'once · your funds update by themselves', onTap: () => go({ name: 'inbox' }) });
    if (data.pending.length) out.push({ key: 'review', section: 'notes', art: 'inbox', always: true, title: `${data.pending.length} item${data.pending.length > 1 ? 's' : ''} to review`, sub: learningPhase(data.mailboxes) ? 'Navras is learning your senders · one tap each' : 'new senders · one tap each', onTap: () => go({ name: 'inbox' }) });
    // Gmail inboxes still on Gmail's own forwarding: move them to one-tap Connect (banks block forwarded statements).
    if (GMAIL_CONNECT_URL) for (const m of data.mailboxes.filter(x => !x.sample && x.provider === 'gmail' && x.status !== 'revoked' && !x.connected && inboxStatus(x) !== 'pending'))
      out.push({ key: `ot${m.id}`, section: 'notes', always: true, urgent: true, art: 'inbox', title: `Reconnect ${m.label}`, sub: 'one tap · some bank statements can’t come in until you do', onTap: () => go({ name: 'mailbox', id: m.id }) });
    for (const m of data.mailboxes.filter(x => x.status === 'silent')) out.push({ key: `mb${m.id}`, section: 'notes', always: true, art: 'shield', title: `${m.label} went quiet`, sub: `nothing since ${shortDate(m.lastItemAt)}`, onTap: () => go({ name: 'mailbox', id: m.id }) });
    for (const n of data.notes) {
      if (n.done || !n.remindAt) continue;
      // A one-time reminder stays here, overdue, until it is marked done.
      const once = !n.repeat || n.repeat === 'none';
      const nx = once ? n.remindAt.slice(0, 10) : nextOccurrence(n.remindAt.slice(0, 10), n.repeat, addDays(t, -1), n.until);
      // Due tomorrow shows today too (the day to arrange rent, funds…), like the day-before alert.
      if (nx && nx <= addDays(t, 1)) out.push({ when: nx, key: `n${n.id}`, section: 'notes', art: 'notebook', urgent: nx < t, title: n.title, sub: `${nx > t ? 'tomorrow · get it ready' : `reminder · ${nx < t ? `overdue since ${shortDate(nx)}` : 'today'}`}${n.remindAt.length > 10 ? ' · ' + ampm(n.remindAt.slice(11, 16)) : ''}`, onTap: tab('notes', 'navras.notesTab', 'notes', n.id) });
    }
    // Tickets for today (movie, concert…): one tap to the QR.
    for (const k of data.tickets ?? []) if (k.start?.slice(0, 10) === t && k.status !== 'cancelled' && isShown(data, 'travel'))
      out.push({ when: k.start, key: `tk${k.id}`, section: 'travel', art: 'bell', title: k.title, sub: [k.start.length > 10 ? ampm(k.start.slice(11, 16)) : 'today', k.venue?.split(',')[0], k.qr ? 'tap for QR' : k.ticketsApp ? `in ${k.ticketsApp}` : ''].filter(Boolean).join(' · '), urgent: k.start.length > 10 && Date.parse(k.start) - Date.now() < 3 * 3600e3, onTap: tab('travel', 'navras.travelTab', 'tickets', k.id) });
    // Meetings still ahead today (Google Calendar, invites).
    for (const it of timeline) if (it.eventId && it.date === t) out.push({ when: it.date, key: it.key, section: 'today', always: true, art: 'bell', title: it.title, sub: [it.time ? ampm(it.time) : 'all day', it.detail.replace(/^(Meeting|All day)( · )?/, '')].filter(Boolean).join(' · '), urgent: it.urgent, onTap: () => setEvt({ id: it.eventId!, occ: it.occurrence }) });
    // Most pressing first: overdue/due today, then by how soon it is due, then the order above.
    // Sections the user switched off stay out of Today (their data is kept).
    return out.filter(a => a.always || isShown(data, a.section)).map((a, i) => [a, i] as const).sort((x, y) => Number(!!y[0].urgent) - Number(!!x[0].urgent) || (x[0].when ?? '9999').localeCompare(y[0].when ?? '9999') || x[1] - y[1]).map(x => x[0]);
  }, [data, t, timeline]); // eslint-disable-line

  const stats = (['due', 'inv', 'subs'] as const).filter(x => (x === 'due' ? isShown(data, 'bills') || isShown(data, 'money') : isShown(data, x === 'inv' ? 'investments' : 'subscriptions')));
  const [allTiles, setAllTiles] = useState(false);
  const shown = allTiles ? actions : actions.slice(0, 6);
  const unseen = (data.updates ?? []).filter(u => !u.seen).length;
  const empty = !data.mailboxes.length && !data.cards.length && !data.holdings.length && !data.notes.length;

  return (
    <div className="relative z-10 min-h-dvh" style={{ paddingTop: 'calc(10px + var(--safe-top))', paddingBottom: 'calc(150px + var(--safe-bottom))' }}>
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-5 pt-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <NavrasMark size={30} />
          <span className="serif truncate text-[25px] leading-none max-[440px]:hidden">Navras</span>
          {data.settings.demo && <SampleTag />}
        </div>
        <div className="flex shrink-0 gap-2">
          {sos.visible && !sos.senior && <SosButton compact />}
          <button onClick={() => go({ name: 'profile' })} className="pressable grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]" aria-label="Profile"><UserRound size={18} /></button>
          <button onClick={() => go({ name: 'updates' })} className="pressable relative grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]" aria-label="Updates">
            <Bell size={18} />
            {unseen > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#B4441C] px-1 text-[10.5px] font-bold text-white ring-2 ring-[#F6F1EC]">{unseen}</span>}
          </button>
          <button onClick={() => go({ name: 'inbox' })} className="pressable relative grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]" aria-label="New sources">
            <Inbox size={18} />
            {data.pending.length > 0 && <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#B4441C] px-1 text-[10.5px] font-bold text-white ring-2 ring-[#F6F1EC]">{data.pending.length}</span>}
          </button>
          <button onClick={() => syncAll()} className="pressable grid h-10 w-10 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]" aria-label="Sync"><RefreshCw size={18} className={clsx(syncing && 'spin')} /></button>
        </div>
      </div>

      <div className="rise px-6 pt-7">
        {festive && <Garland />}
        <div className="kicker">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}{festive && festiveGreeting() ? <span className="ml-1.5 text-[#B94A44]">· {festiveGreeting()} ✦</span> : null}</div>
        <h1 className="display mt-1.5 text-[34px] leading-[1.06]">
          <span className="font-light">{hello}{name ? `, ${name}` : ''}.</span><br />
          <span className="font-extrabold">{shown.length ? `${actions.length} thing${actions.length > 1 ? 's' : ''} today.` : 'All clear today.'}</span>
        </h1>
      </div>

      <div className="mt-5 space-y-4 px-3">
        {sos.senior && <div className="rise rise-1"><SosButton /></div>}

        {data.settings.demo && (
          <div className="rise flex items-center gap-3 rounded-[22px] border border-dashed border-[#C9A24A] bg-[#FBF3DF] p-3.5">
            <SampleTag />
            <div className="flex-1 text-[12.5px] leading-snug">You’re viewing <b>sample data</b>. Items tagged SAMPLE aren’t yours.</div>
            <button onClick={async () => { const n = await useStore.getState().clearSample(); useStore.getState().toast(`${n} sample items removed`); }} className="pressable shrink-0 rounded-xl bg-[#191714] px-3 py-2 text-[12px] font-bold text-white">Clear</button>
          </div>
        )}

        {prog && prog.total > 3 && (
          <div className="rise rounded-[22px] bg-white px-4 py-3 shadow-[0_10px_28px_-20px_rgba(80,50,30,.3)]">
            <div className="flex items-center gap-2 text-[13px] font-semibold"><RefreshCw size={14} className="spin" /> Reading your mail on this phone · {prog.done} of {prog.total}</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#191714]/[.07]"><div className="h-full rounded-full bg-[#2F6B2A] transition-all" style={{ width: `${(prog.done / prog.total) * 100}%` }} /></div>
          </div>
        )}
        {askAlerts && (
          <button onClick={async () => { const m = await useStore.getState().enableAlerts(); useStore.getState().toast(m ?? 'Reminders on', m?.startsWith('Reminders on') ? 'ok' : 'warn'); }}
            className="pressable rise flex w-full items-center gap-3 rounded-[22px] bg-[#191714] px-4 py-3.5 text-left text-white shadow-[0_10px_28px_-20px_rgba(80,50,30,.5)]">
            <Bell size={18} className="shrink-0" />
            <span className="min-w-0 flex-1"><span className="block text-[14px] font-bold">Allow reminders on this phone</span><span className="block text-[12px] text-white/70">Morning brief, dues, medicines and new-email alerts, even when Navras is closed</span></span>
            <span className="rounded-full bg-white px-3 py-1 text-[12px] font-bold text-[#191714]">Allow</span>
          </button>
        )}
        {!prog && waiting ? (
          <div className="rise rounded-[22px] bg-white px-4 py-3 text-[13px] font-semibold shadow-[0_10px_28px_-20px_rgba(80,50,30,.3)]">{waiting} email{waiting > 1 ? 's' : ''} waiting to be read · Navras reads {waiting > 1 ? 'them' : 'it'} shortly</div>
        ) : null}

        <TellBar onOpen={voice => setTell(voice ? 'voice' : 'text')} />

        {/* Medicines that are due now (time passed, not yet taken) */}
        {medsLeft.length > 0 && (
          <div className="rise space-y-2">
            {medsLeft.map(({ m, time, label }) => (
              <div key={m.id + time} className="flex items-center gap-3 rounded-[22px] bg-[#FFD9C8] p-3.5">
                <Art name="pill" size={34} className="shrink-0" />
                <div className="min-w-0 flex-1"><div className="truncate text-[14.5px] font-bold">Take {m.name}</div><div className="num text-[12px] text-[#6E675D]">due {ampm(time)}{label !== ampm(time) ? ` · ${label.toLowerCase()}` : ''}</div></div>
                <button onClick={() => toggleMed(m.id, time)} className="pressable inline-flex h-10 shrink-0 items-center gap-1.5 rounded-2xl bg-[#191714] px-3.5 text-[13px] font-semibold text-white"><Check size={15} strokeWidth={3} /> Taken</button>
              </div>
            ))}
          </div>
        )}

        {/* Action tiles */}
        {shown.length > 0 ? (
          <div className="grid grid-cols-2 gap-2">
            {shown.map((a, i) => {
              const m = section(a.section);
              return (
                <button key={a.key} onClick={a.onTap} className={clsx('pressable rise relative flex min-h-[152px] min-w-0 flex-col overflow-hidden rounded-[28px] p-4 text-left', `rise-${Math.min(6, i + 1)}`)} style={{ background: m.pastel }}>
                  {a.urgent && <span className="kicker absolute top-3 right-3.5 !text-[#B4441C]">●</span>}
                  <div className="display line-clamp-3 pr-3 text-[15px] leading-tight font-bold break-words">{a.title}</div>
                  <div className="display mt-0.5 line-clamp-2 text-[13px] leading-snug font-light break-words">{a.sub}</div>
                  {/* Picture and arrow sit below the text, so long text grows the card instead of overlapping. */}
                  <div className="mt-auto flex items-end justify-between pt-2">
                    <Art name={a.art} size={42} />
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: m.deep }}><ArrowUpRight size={16} /></span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : !empty && (
          <div className="rise flex items-center gap-3 overflow-hidden rounded-[28px] bg-[#D9E0C8] p-5">
            <div className="min-w-0 flex-1"><div className="display text-[17px] font-bold">Nothing needs you right now</div>
            <div className="display text-[13.5px] font-light">Enjoy your day. Navras keeps watching.</div></div>
            <Art name="sun" size={60} className="shrink-0" />
          </div>
        )}
        {actions.length > 6 && <button onClick={() => setAllTiles(v => !v)} className="kicker pressable block w-full text-center">{allTiles ? 'Show fewer' : `+ ${actions.length - 6} more · show all`}</button>}

        {/* Key numbers strip */}
        {stats.length > 0 && (
          <div className="rise grid rounded-[26px] bg-white px-4 py-3.5 shadow-[0_10px_28px_-20px_rgba(80,50,30,.3)]" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
            {stats.map((x, k) => <div key={x} className={clsx('min-w-0 overflow-hidden', k > 0 && 'border-l border-[#E6DED2] pl-3')}>{
              x === 'due' ? <button onClick={() => go({ name: isShown(data, 'bills') ? 'bills' : 'money' })} className="w-full text-left"><div className="kicker">Due 7d</div><div className="serif num text-[20px] leading-tight"><TotalAmt totals={snap.dueWeekBy} compact /></div></button>
              : x === 'inv' ? <button onClick={() => go({ name: 'investments' })} className="w-full text-left"><div className="kicker">Day’s change</div><div className="serif num text-[20px] leading-tight"><DayTotal day={ret.day} compact /></div><div className="mt-0.5 truncate text-[11.5px] font-semibold text-[#6E675D]">{dayPeriod(ret.day, true)}</div></button>
              : <button onClick={() => go({ name: 'subscriptions' })} className="w-full text-left"><div className="kicker">Subs / mo</div><div className="serif num text-[20px] leading-tight"><TotalAmt totals={snap.subsMonthlyBy} /></div></button>
            }</div>)}
          </div>
        )}

        <MarketStrip />

        {!setup.done && !data.settings.demo && (
          <Card className="p-5">
            <div className="display text-[18px] font-extrabold">Finish setting up</div>
            <p className="mt-0.5 text-[13px] text-[#6E675D]">Three steps, then a 1-minute tour. Pick up where you left off.</p>
            <div className="mt-3 space-y-2">
              {[
                { ok: setup.install, label: 'Install the app', sub: 'On your home screen, about 30 seconds', go: () => setInstall(true) },
                { ok: setup.profile, label: 'Your profile', sub: 'Name, date of birth: used to open locked statements', go: () => go({ name: 'profile' }) },
                { ok: setup.inbox, label: setup.pendingInbox ? 'Finish linking your inbox' : 'Link your email', sub: setup.pendingInbox ? setup.pendingInbox.address : 'About 3 minutes, no passwords', go: () => (setup.pendingInbox ? go({ name: 'mailbox', id: setup.pendingInbox.id }) : go({ name: 'addMailbox' })) }
              ].map((s, k) => (
                <button key={k} onClick={s.go} disabled={s.ok} className="pressable flex w-full items-center gap-3 rounded-2xl bg-[#191714]/[.04] p-3 text-left disabled:opacity-60">
                  <span className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full border-[1.6px] border-[#191714]', s.ok && 'bg-[#191714] text-white')}>{s.ok ? <Check size={15} strokeWidth={3} /> : <span className="text-[12px] font-bold">{k + 1}</span>}</span>
                  <span className="min-w-0 flex-1"><span className={clsx('block text-[14.5px] font-bold', s.ok && 'line-through')}>{s.label}</span><span className="block truncate text-[12px] text-[#6E675D]">{s.ok ? 'Done' : s.sub}</span></span>
                  {!s.ok && <ArrowUpRight size={17} />}
                </button>
              ))}
            </div>
          </Card>
        )}
        <InstallSheet open={install} onClose={() => setInstall(false)} />

        {/* This week — ledger */}
        <SectionTitle action={<span className="flex items-center gap-3">
          <button onClick={() => go({ name: 'calendar' } as Route)} aria-label="Calendar" className="pressable grid h-8 w-8 place-items-center rounded-full bg-white shadow-[0_4px_14px_-8px_rgba(80,50,30,.4)]"><CalendarDays size={16} /></button>
          <button onClick={() => go({ name: 'timeline' } as Route)}>See all days →</button>
        </span>}>Next 5 days</SectionTitle>
        {next5.length === 0 ? <div className="px-3 text-[13px] text-[#6E675D]">Nothing in the next 5 days.</div> : (
          <Ledger>
            {next5.map(it => {
              const d = daysUntil(it.date) ?? 0;
              return (
                <LedgerRow sans key={it.key}
                  onClick={() => (it.eventId ? setEvt({ id: it.eventId, occ: it.occurrence }) : it.section === 'people' ? setWishId(it.key.slice(1)) : (focusItem(it), go({ name: it.ref?.route ?? it.section } as Route)))}
                  name={it.title}
                  detail={<>{d < 0 ? <span className="text-[#B4441C]">Overdue {-d === 1 ? 'by 1 day' : `by ${-d} days`}</span> : relDay(it.date)} · {it.detail}{it.time ? ` · ${it.section === 'travel' ? it.time : ampm(it.time)}` : ''}</>}
                  tag={it.source?.sample ? <SampleTag /> : undefined}
                  amount={it.amount != null ? <Amt amount={it.amount} currency={it.currency} /> : it.eventId ? (it.time ? ampm(it.time) : 'All day') : it.section === 'people' ? <span className="text-[#B4441C]">Wish →</span> : it.section === 'orders' ? <span className="text-[#1F6B5C]">Arriving</span> : it.section === 'travel' ? (it.time ?? '✈') : ''}
                  amountClass={d < 0 ? 'text-[#B4441C]' : undefined}
                />
              );
            })}
          </Ledger>
        )}

        {/* All sections */}
        <SectionTitle>Everything</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          {shownSections(data).filter(s => s.id !== 'today').map((s, i) => (
            <button key={s.id} onClick={() => go({ name: s.id } as Route)} className={clsx('pressable rise relative flex min-h-[96px] min-w-0 flex-col overflow-hidden rounded-[24px] p-3 text-left', `rise-${Math.min(6, i + 1)}`)} style={{ background: s.pastel }}>
              <span className="display line-clamp-2 text-[13.5px] leading-tight font-bold break-words">{s.label}</span>
              {SUBTEXT[s.id] && <span className="text-[10.5px] leading-tight font-semibold text-[#191714]/70">{SUBTEXT[s.id]}</span>}
              <span className="mt-auto flex justify-end"><Art name={s.art} size={36} /></span>
            </button>
          ))}
        </div>

        {isShown(data, 'investments') && data.holdings.length > 0 && (data.history?.length ?? 0) > 1 && (
          <Card onClick={() => go({ name: 'investments' })} className="flex items-center justify-between p-4">
            <div className="min-w-0 flex-1"><div className="kicker">Investments · day’s change</div><div className="serif num text-[24px] leading-tight"><DayTotal day={ret.day} /></div><div className="num text-[12px] font-semibold text-[#6E675D]">{dayPeriod(ret.day)}</div></div>
            <Sparkline points={data.history.map(x => x.value)} color="#191714" width={110} height={44} />
          </Card>
        )}

        <DidYouKnow />

        <div className="flex items-center justify-center gap-1.5 pt-2 text-[11.5px] text-[#6E675D]">
          <ShieldCheck size={13} /> Kept on this phone · {data.mailboxes.length} inbox{data.mailboxes.length === 1 ? '' : 'es'} linked
        </div>
        {data.mailboxes.filter(m => !m.sample && inboxStatus(m) === 'pending').map(m => (
          <button key={m.id} onClick={() => go({ name: 'mailbox', id: m.id })} className="kicker block w-full text-center !text-[#B4441C]">Finish setting up {m.label} →</button>
        ))}
        <div className="pt-1 text-center text-[10.5px] tracking-wide text-[#191714]/25">Created by Vinayak</div>
      </div>
      {evt && <EventSheet id={evt.id} occurrence={evt.occ} onClose={() => setEvt(null)} />}
      {tell && <QuickTell voice={tell === 'voice'} onClose={() => setTell(false)} />}
      {wishId && data.people.find(p => p.id === wishId) && <WishSheet person={data.people.find(p => p.id === wishId)!} onClose={() => setWishId(null)} />}
    </div>
  );
}
