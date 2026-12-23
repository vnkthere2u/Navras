import { samePayee, payeeKey } from './dues';
import { create } from 'zustand';
import { sameTrip, mergeTrip, parseFlightBooking, bookingToTrip, PARSER_V } from './ingest/flights';
import { parseTrainTicket, TRAIN_V } from './ingest/trains';
import type { VaultData, PendingItem, Mailbox, Provider, SenderProfile, Card, Bill, Subscription, Holding, Trip, Person, Note, Order, TickerItem, UpdateEntry, EventTicket, Policy, IdDoc } from './types';
import { STATUS_RANK } from './ingest/orders';
import { createSpace, deleteSpace, parseLink, syncOnce, rebase, primeFreshDevice, clearBase, clearPendingLink, type SyncConfig } from './sync';
import { createVault, unlockVault, saveVault, vaultExists, emptyVault, wipeVault, saveBlob, loadBlob, deleteBlob, writeSosCard, openVaultWithKey, clearGrace, takeGrace } from './vault';
import { demoVault } from './demo';
import { ingestRawEmail, ingestFile, unlockPdf, ingestDocumentText, confirmedBooking, bookedVia, engineEntity, type IngestResult, type IngestContext } from './ingest/pipeline';
import { convertEntity, rereadAs } from './convert';
import { ruleCandidates } from './ingest/pwrule';
import type { SectionId, EntityType } from './types';
import { fxFromRates, fmtMoney } from './money';
import { shortDate } from './format';
import { applyCalendar, localParts, type CalendarChange } from './calendar';
import { ensureEraseKeys, eraseOnServer, stopPhoneAlerts } from './erase';
import { readWithKnowledge, merged, absorb, learnFrom, fromEntity, type Learned } from './knowledge';
import { learnConfirmed } from './ingest/review';
import { sharedKnowledge, shareLearned } from './knowclient';
import { googlePass, listNew, fetchRaw, calendarRaw, listQuery, messageIdOf, BACKFILL_DAYS, QUERY_V, diag } from './googlemail';
import { relayEngine, relayFileReader, relayReviewer, EngineBusy, checkResult, NOISE, NOISE_LABEL, type EngineReader } from './engine';
import { lastStats, registerAlias, listInbox, fetchItem, ackItem, revokeAlias } from './relay';
import { randomId } from './crypto';
import { senderDomain, isPersonalMailDomain, addCycle } from './ingest/extract';
import { cleanSharedText } from './share';
import { scheduleAll } from './notify';
import { fetchNavs, fetchPrevNavs, revalue, fetchEquity, revalueEquity, marketDay, isoDay } from './market';
import { merge3 } from './merge';
import { addTransactions, applyStatement, uniqueTxns, txnKey, type Txn } from './holdings';

type Phase = 'loading' | 'welcome' | 'locked' | 'ready';

export type Route =
  | { name: 'today' } | { name: 'money' } | { name: 'investments' } | { name: 'bills' } | { name: 'subscriptions' }
  | { name: 'travel' } | { name: 'health' } | { name: 'people' } | { name: 'notes' } | { name: 'more' }
  | { name: 'mailboxes' } | { name: 'addMailbox' } | { name: 'mailbox'; id: string } | { name: 'inbox' }
  | { name: 'settings' } | { name: 'privacy' } | { name: 'lab' } | { name: 'profile' } | { name: 'orders' } | { name: 'timeline' } | { name: 'calendar' } | { name: 'updates' } | { name: 'shared'; id?: string };

interface Toast { id: number; text: string; tone?: 'ok' | 'warn' | 'err' }

interface State {
  phase: Phase;
  data: VaultData;
  dek?: CryptoKey;
  route: Route;
  history: Route[];
  toasts: Toast[];
  syncing: boolean;
  mailWaiting?: number;
  /** Reminders can't reach this phone until the person allows notifications (one tap on Today). */
  needsAlertPermission?: boolean;
  /** Turn on locked-phone reminders and new-mail alerts for this phone (asks the browser for permission). */
  enableAlerts(): Promise<string | undefined>;
  mailChecked?: number;        // when Gmail was last looked at (this session; not saved)        // emails on the relay waiting for the engine (at capacity)
  /** Mail being read right now: how many of how many (shown on the inbox page and Today). */
  syncProgress?: { done: number; total: number };
  /** A longer job in progress (documents being read, policies checked), shown in a bar on every screen. */
  work?: { label: string; done: number; total: number; detail?: string };
  boot(): Promise<void>;
  createVault(passcode: string, demo: boolean): Promise<void>;
  unlock(passcode: string): Promise<boolean>;
  /** Fingerprint / face. true, 'cancelled', or an error message. */
  unlockBio(): Promise<true | string>;
  finishUnlock(dek: CryptoKey, data: VaultData): Promise<true>;
  lock(discard?: boolean): void;
  flushSave(): Promise<void>;   // save a change still waiting on its timer, now (app going to the background)   // discard: the vault on disk was just replaced (restore) — don't save over it
  wipe(): Promise<void>;
  go(r: Route): void;
  back(): void;
  toast(text: string, tone?: Toast['tone']): void;
  update(fn: (d: VaultData) => void): Promise<void>;
  addMailbox(input: { address: string; label: string; provider: Provider; mode: Mailbox['mode'] }): Promise<Mailbox>;
  removeMailbox(id: string): Promise<void>;
  ingestEmail(raw: Uint8Array | string, mailboxId?: string, sample?: boolean): Promise<IngestResult>;
  /** A file attached in a form ("Add event", "Add trip"): read and reviewed like any shared document;
   *  its details, entry codes and the file itself come back to fill the form. */
  readAttachment(file: File, expect: 'event' | 'travel'): Promise<{ type?: string; data: Record<string, any>; missing: string[]; note?: string; locked?: boolean }>;
  /** Save a ticket added or edited by hand (merged with the same booking when there is one). */
  saveTicket(data: Record<string, unknown>, id?: string): Promise<void>;
  ingestFiles(files: File[], sample?: boolean, keys?: string[]): Promise<IngestResult[]>;
  restoreIgnored(id: string): Promise<void>;
  /** Save instructions understood by the quick-add reader (typed or shared from WhatsApp). */
  /** Save a read-only item someone shared (its documents are stored encrypted). Returns its id. */
  importShare(pkg: import('./sharelink').SharePackage): Promise<string>;
  /** Turn a shared (read-only) item into your own copy with reminders, tagged with the sender's name. */
  adoptShared(sharedId: string): Promise<{ section: SectionId; updated: boolean } | undefined>;
  addQuick(items: { section: SectionId; type: 'bill' | 'note'; summary: string; data: Record<string, any> }[], channel: 'manual' | 'share'): Promise<void>;
  /** Text read from a shared image/PDF → Review. */
  ingestText(text: string, name: string): Promise<number>;
  forgetSender(sender: string): Promise<void>;
  decide(pendingId: string, decision: 'track' | 'ignore' | 'once', edits?: { section?: SectionId; data?: Record<string, any> }): Promise<void>;
  unlockPending(pendingId: string, password: string, remember: boolean): Promise<boolean>;
  moveItem(type: EntityType, id: string, to: SectionId): Promise<void>;
  clearSample(): Promise<number>;
  refreshFx(force?: boolean): Promise<void>;
  refreshTicker(force?: boolean): Promise<void>;
  /** Linked devices: create a link, join one, sync now, unlink. */
  enableSync(): Promise<void>;
  joinSync(input: string, fresh?: boolean): Promise<string | undefined>;
  syncDevices(silent?: boolean): Promise<void>;
  disableSync(eraseCopy: boolean): Promise<void>;
  syncAll(silent?: boolean): Promise<void>;
  refreshPrices(silent?: boolean): Promise<void>;
  /** Once a day after market close (8 pm IST), when the app is opened. */
  dailyPrices(): Promise<void>;
  rereadTickets(): Promise<void>;
  updateTripFromFile(tripId: string, file: File): Promise<boolean>;
  /** Check locked-screen reminder delivery with the relay and repair it if broken. */
  repairPush(force?: boolean): Promise<string | undefined>;
}

const clone = <T,>(v: T): T => structuredClone(v);

type Change = Omit<UpdateEntry, 'id' | 'at' | 'from'>;
const ORDER_LABEL: Record<string, string> = { ordered: 'Ordered', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned', refunded: 'Refunded', delayed: 'Delayed' };
const amtDue = (amount?: number, cur?: string, due?: string, word = 'due') => [amount != null ? fmtMoney(amount, cur ?? 'INR') : '', due ? `${word} ${shortDate(due)}` : ''].filter(Boolean).join(' · ') || undefined;

/** The subscription a receipt belongs to: same service, whatever the spelling ("Anthropic, PBC" = "Anthropic"). */
export const sameSubscription = (d: VaultData, merchant: string) =>
  d.subscriptions.find(s => s.merchant.toLowerCase() === merchant.toLowerCase()) ?? d.subscriptions.find(s => payeeKey(s.merchant) === payeeKey(merchant));

/** Mail about something you already track (a renewal, a new cycle, a statement) updates it on its own:
 *  you said yes to it once. Gaps a renewal can leave are filled from what is already known. */
export function knownItem(d: VaultData, p: PendingItem): boolean {
  if (p.locked) return false;
  const e = p.entity.data;
  if (p.entity.type === 'subscription') {
    const s = sameSubscription(d, String(e.merchant ?? ''));
    if (!s) return false;
    if (e.amount == null && s.amount != null) { e.amount = s.amount; e.currency = s.currency; }
    const cycle = e.cycle && e.cycle !== 'unknown' ? e.cycle : s.cycle;
    if (!e.validTill && cycle && cycle !== 'unknown') {
      const from = e.lastCharged ?? p.source.receivedAt?.slice(0, 10);
      const till = from ? addCycle(from, cycle) : undefined;
      if (till) { e.validTill = till; e.renewsOn = e.active === false ? undefined : till; e.validEstimated = true; e.cycle = cycle; }
    }
    return e.validTill != null;
  }
  // A policy or ID is saved only after you've looked at it — unless it's one already saved with exactly
  // these details (the same document shared again): then nothing needs asking.
  if (p.entity.type === 'policy' || p.entity.type === 'iddoc') {
    const sq = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = p.entity.type === 'policy' ? 'policyNo' : 'number';
    const list: any[] = p.entity.type === 'policy' ? d.policies ?? [] : d.ids ?? [];
    const old = e[key] ? list.find(x => sq(x[key]) === sq(e[key])) : undefined;
    return !!old && Object.entries(e).every(([k, v]) => v == null || v === '' || typeof v === 'object' || sq(old[k]) === sq(v));
  }
  if (p.missing?.length) return false;
  if (p.entity.type === 'bill') return d.bills.some(b => samePayee(b, { payee: String(e.payee ?? ''), reference: e.reference }));
  if (p.entity.type === 'card') return d.cards.some(c => !!c.institution && !!e.institution && c.institution.toLowerCase() === String(e.institution).toLowerCase() && !!c.last4 && !!e.last4 && (c.last4.endsWith(e.last4) || e.last4.endsWith(c.last4)));
  return false;
}

/** Pending draft → typed collection item. Returns what changed, for the Updates history. */
const squashRef = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function commit(d: VaultData, p: PendingItem): Change | undefined {
  const base = { id: randomId(), source: p.source, createdAt: new Date().toISOString() };
  const e = p.entity.data;
  let ch: Change | undefined;
  const C = (kind: Change['kind'], route: string, itemId: string, title: string, detail?: string, tab?: [string, string]) => { ch = { kind, route, itemId, title, detail, tab }; };
  switch (p.entity.type) {
    case 'card': {
      // Same card: same bank and the visible digits agree ("98" is the tail of "6798"). A mail that
      // shows no card number (statement PDF still locked) belongs to the bank's only card.
      const sameBank = d.cards.filter(c => c.institution && e.institution && c.institution.toLowerCase() === String(e.institution).toLowerCase());
      const tailMatch = (a?: string, b?: string) => !!a && !!b && (a.endsWith(b) || b.endsWith(a));
      const existing = sameBank.find(c => tailMatch(c.last4, e.last4)) ?? (!e.last4 && sameBank.length === 1 ? sameBank[0] : undefined) ?? (e.last4 && sameBank.length === 1 && !sameBank[0].last4 ? sameBank[0] : undefined);
      if (existing) {
        const keepLonger = existing.last4 && e.last4 && existing.last4.length > e.last4.length ? existing.last4 : undefined;
        Object.assign(existing, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)), { source: p.source, paid: e.outstanding === 0 ? true : false });
        if (keepLonger) existing.last4 = keepLonger;
      }
      else d.cards.push({ ...base, kind: 'credit_card', ...e, ...(e.outstanding === 0 ? { paid: true } : {}) } as Card);
      const c = existing ?? d.cards[d.cards.length - 1];
      C(existing ? 'changed' : 'new', 'money', c.id, `${c.institution}${c.last4 ? ` ••${c.last4}` : ''} statement`, amtDue(c.outstanding, c.currency, c.dueDate));
      break;
    }
    case 'bill': {
      const same = (b: Bill) => samePayee(b, { payee: String(e.payee ?? ''), reference: e.reference });
      const near = (a?: string, b?: string) => !!a && !!b && Math.abs(Date.parse(a) - Date.parse(b)) <= 10 * 864e5;
      // A payment confirmation settles the matching unpaid bill instead of adding a new one.
      if (e.paid) {
        const open = d.bills.filter(b => !b.paid && same(b)).sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))[0];
        if (open) { open.paid = true; open.paidBy = 'mail'; C('paid', 'bills', open.id, `${open.payee} bill paid`, amtDue(open.amount, open.currency)); break; }
      }
      // The same bill again (reminder, duplicate forward): update it rather than add a twin.
      const twin = d.bills.find(b => same(b) && (near(b.dueDate, e.dueDate) || (!e.dueDate && b.amount === e.amount)));
      if (twin) { Object.assign(twin, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)), { source: p.source }); C('changed', 'bills', twin.id, `${twin.payee} bill updated`, amtDue(twin.amount, twin.currency, twin.dueDate)); break; }
      // A newer cycle of a repeating bill: the new one carries the repeat, so the old one stops projecting.
      for (const b of d.bills) if (same(b) && b.dueDate && e.dueDate && b.dueDate < e.dueDate && b.recurring && b.recurring !== 'none') b.recurring = 'none';
      const nb = { ...base, category: 'other', recurring: 'none', ...e } as Bill;
      d.bills.push(nb);
      C(nb.paid ? 'paid' : 'new', 'bills', nb.id, nb.paid ? `${nb.payee} bill paid` : `New bill: ${nb.payee}`, amtDue(nb.amount, nb.currency, nb.paid ? undefined : nb.dueDate));
      break;
    }
    case 'subscription': {
      const existing = sameSubscription(d, String(e.merchant ?? ''));
      // A renewal: the paid period moved forward. The old period is kept in history.
      const renewed = !!existing && !!e.validTill && (!existing.validTill || e.validTill > existing.validTill);
      const prev = existing ? { from: existing.lastCharged, to: existing.validTill, amount: existing.amount, currency: existing.currency } : undefined;
      if (existing) {
        if (renewed && prev?.to) existing.history = [prev, ...(existing.history ?? [])].slice(0, 36);
        const keepName = existing.merchant;
        Object.assign(existing, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)), { source: p.source });
        existing.merchant = keepName;
        if (renewed && e.validEstimated !== true) existing.validEstimated = false;
      }
      else d.subscriptions.push({ ...base, cycle: 'unknown', active: true, ...e } as Subscription);
      const sb = existing ?? d.subscriptions[d.subscriptions.length - 1];
      if (renewed) C('changed', 'subscriptions', sb.id, `${sb.merchant} renewed`, [sb.amount != null ? `${fmtMoney(sb.amount, sb.currency ?? 'INR')} paid` : '', sb.validTill ? `valid till ${shortDate(sb.validTill)}` : '', prev?.to ? `previous period ended ${shortDate(prev.to)}` : ''].filter(Boolean).join(' · '));
      else C(existing ? 'changed' : 'new', 'subscriptions', sb.id, existing ? `${sb.merchant} subscription updated` : `New subscription: ${sb.merchant}`, amtDue(sb.amount, sb.currency, sb.renewsOn, 'renews'));
      break;
    }
    case 'holding': {
      // The same fund, however the fund house words it ("… Fund Regular Plan - Growth" vs "… Fund - Regular Growth").
      const fundKey = (n: string) => n.toLowerCase().replace(/\b(fund|plan|option|regular|growth|direct|scheme|the|-)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
      const plan = (n: string) => (/direct/i.test(n) ? 'direct' : 'regular') + (/idcw|dividend/i.test(n) ? '-idcw' : '-growth');
      const key = (h: Holding) => (h.isin && e.isin ? h.isin === e.isin : !!e.name && (h.name.toLowerCase() === String(e.name).toLowerCase() || (fundKey(h.name) === fundKey(String(e.name)) && plan(h.name) === plan(String(e.name)))));
      // A sold-out holding is updated where it is; it comes back to the list only once it has units again.
      const existing = d.holdings.find(key) ?? d.closedHoldings?.find(key);
      const settle = () => {
        if (!existing) return;
        const closed = !!d.closedHoldings?.includes(existing);
        if (closed && existing.units > 0) { d.closedHoldings = d.closedHoldings!.filter(x => x !== existing); d.holdings.push(existing); }
        else if (!closed && !(existing.units > 0)) { d.holdings = d.holdings.filter(x => x !== existing); (d.closedHoldings ??= []).push(existing); }   // sold out: off the list, kept
      };
      const { txn, ...fields } = e;
      if (existing && txn) {
        // Confirmation email: counted once, by its fingerprint; already inside a later statement → recorded only.
        const added = addTransactions(existing, fields.units ?? 0, fields.invested ?? 0, fields.transactions ?? [], fields.price, fields.pricedAt);
        if (!added) return undefined;
        settle();
        C('changed', 'investments', existing.id, `${existing.name}: new transaction`, fields.units ? `${fields.units > 0 ? '+' : ''}${fields.units} units` : undefined, ['navras.investTab', 'holdings']);
      } else if (existing) {
        // Statement: the position as of its date, plus confirmations dated after it.
        if (!existing.asOf || !fields.asOf || fields.asOf >= existing.asOf) {
          const { before, after } = applyStatement(existing, { ...fields, source: p.source } as Partial<Holding>);
          settle();
          if (!(existing.units > 0) && !(before > 0)) return undefined;     // still sold out: nothing to show
          const fixed = Math.abs(after - before) > 0.001 && before > 0;
          C('changed', 'investments', existing.id, `${existing.name} ${fixed ? 'checked against statement' : 'updated from statement'}`, fixed ? `${before} → ${after} units` : `${after} units`, ['navras.investTab', 'holdings']);
        } else {
          // An older statement: its transactions fill the history; units stay as the newer one says.
          const have = new Set((existing.transactions ?? []).map(txnKey));
          const add = (fields.transactions ?? []).filter((t: Txn) => !have.has(txnKey(t)));
          if (!add.length) return undefined;
          existing.transactions = uniqueTxns([...(existing.transactions ?? []), ...add]).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
        }
      } else if ((fields.units ?? 0) <= 0 && txn && fields.transactions?.length) {
        // A redemption read before its purchase: kept aside (not shown) so nothing is lost or double counted.
        (d.closedHoldings ??= []).push({ ...base, ...fields, transactions: uniqueTxns(fields.transactions) } as Holding);
        return undefined;
      } else if ((fields.units ?? 0) > 0) {
        const tx = fields.transactions?.length || !txn ? uniqueTxns(fields.transactions ?? []) : [{ date: fields.pricedAt ?? '', amount: -(fields.invested ?? 0), units: fields.units, kind: 'Purchase' }];
        const nh = { ...base, ...fields, transactions: tx } as Holding;
        d.holdings.push(nh);
        C('new', 'investments', nh.id, `New holding: ${nh.name}`, `${nh.units} units`, ['navras.investTab', 'holdings']);
      }
      break;
    }
    case 'trip': {
      // A later email about the same booking (time change, seat, cancellation) revises that trip.
      const onlyIfExisting = !!e.onlyIfExisting;
      delete e.onlyIfExisting;
      const existing = d.trips.find(t => sameTrip(t, e));
      if (!existing && onlyIfExisting) return undefined;   // e.g. a boarding pass for a flight long gone
      // Tickets and boarding passes from later emails are kept with the trip.
      if (existing && e.files?.length) {
        const have = new Set((existing.files ?? []).map(f => f.name));
        const add = e.files.filter((f: { name: string }) => !have.has(f.name));
        existing.files = [...(existing.files ?? []), ...add];
        if (add.length && !e.legs?.length && e.status !== 'cancelled') C('changed', 'travel', existing.id, `Ticket saved to ${existing.title}`, add.map((f: { name: string }) => f.name).join(', '));
      }
      // Boarding-pass / ticket codes join the trip they belong to (the same code is kept once).
      if (existing && e.codes?.length) {
        const key = (c: { text?: string; blobId: string }) => c.text ?? c.blobId;
        const have = new Set((existing.codes ?? []).map(key));
        existing.codes = [...(existing.codes ?? []), ...e.codes.filter((c: { text?: string; blobId: string }) => !have.has(key(c)))];
        delete e.codes;
      }
      // A fully read booking supersedes an earlier half-read copy of it (no flights, same travel day).
      if (!existing && e.legs?.length) {
        const day = e.legs[0].depart.slice(0, 10);
        const stale = d.trips.filter(t => !t.legs?.length && (t.mode === 'flight' || !t.mode) && t.start?.slice(0, 10) === day);
        if (stale.length) d.trips = d.trips.filter(t => !stale.includes(t));
      }
      if (existing) {
        if (e.legs?.length || e.status === 'cancelled') { mergeTrip(existing, e, p.source.receivedAt ?? new Date().toISOString()); existing.source = p.source; }
        else for (const [k, v] of Object.entries(e)) if (v != null && (existing as any)[k] == null) (existing as any)[k] = v;
        if (e.status === 'cancelled') existing.status = 'cancelled';
        if (e.status === 'cancelled') C('cancelled', 'travel', existing.id, `Trip cancelled: ${existing.title}`);
        else if (e.legs?.length) C('changed', 'travel', existing.id, `Trip updated: ${existing.title}`, existing.legs?.[0]?.depart ? shortDate(existing.legs[0].depart) : undefined);
        break;
      }
      { const nt = { ...base, ...e } as Trip; d.trips.push(nt); C('new', 'travel', nt.id, `Trip booked: ${nt.title}`, nt.legs?.[0]?.depart ? shortDate(nt.legs[0].depart) : undefined); }
      break;
    }
    case 'ticket': {
      d.tickets ??= [];
      // The same booking again (e.g. "your tickets are ready" after the confirmation): fill it in.
      const same = d.tickets.find(x => (e.ref && x.ref === e.ref && (!e.provider || !x.provider || x.provider === e.provider)) || (!e.ref && x.title === e.title && x.start === e.start));
      if (same) {
        for (const [k, v] of Object.entries(e)) if (v != null && k !== 'files' && k !== 'codes' && ((same as any)[k] == null || k === 'start' || k === 'status' || k === 'qr' || k === 'ticketsAt')) (same as any)[k] = v;
        if (e.files?.length) { const have = new Set((same.files ?? []).map(f => f.name)); same.files = [...(same.files ?? []), ...e.files.filter((f: { name: string }) => !have.has(f.name))]; }
        // Each ticket of the booking keeps its own entry code ("Ticket 1 of 2", "Ticket 2 of 2"…).
        if (e.codes?.length) {
          // The same ticket shared twice (PDF, then a screenshot of it) is one code: matched by what it scans as.
          const key = (c: { text?: string; label?: string; blobId: string }) => c.text ?? c.label ?? c.blobId;
          const have = new Set((same.codes ?? []).map(key));
          same.codes = [...(same.codes ?? []), ...e.codes.filter((c: { text?: string; label?: string; blobId: string }) => !have.has(key(c)))];
          if (!same.qr && same.codes[0]) same.qr = same.codes[0];
        }
        if (e.quantity && (!same.quantity || e.quantity > same.quantity)) same.quantity = e.quantity;
        if (e.seats && same.seats && !same.seats.includes(e.seats)) same.seats = `${same.seats}; ${e.seats}`;
        C('changed', 'travel', same.id, `Tickets updated: ${same.title}`, same.start ? shortDate(same.start) : undefined, ['navras.travelTab', 'tickets']);
        break;
      }
      const nt = { ...base, ...e } as EventTicket;
      d.tickets.push(nt);
      C('new', 'travel', nt.id, `Tickets: ${nt.title}`, [nt.start ? shortDate(nt.start) : '', nt.venue?.split(',')[0]].filter(Boolean).join(' · ') || undefined, ['navras.travelTab', 'tickets']);
      break;
    }
    case 'policy': {
      d.policies ??= [];
      const q = (v?: string) => (v ? squashRef(v) : '');
      const sameInsurer = (a?: string, b?: string) => !!a && !!b && (a.toLowerCase().includes(b.toLowerCase().split(' ')[0]) || b.toLowerCase().includes(a.toLowerCase().split(' ')[0]));
      const samePeriod = (x: Policy) => !!e.start && x.start === e.start && (!e.renewal || !x.renewal || x.renewal === e.renewal);
      const tab: [string, string] = ['navras.notesTab', 'insurance'];
      // 1. The same policy (its number), or the same booking reference: brought up to date.
      let same = d.policies.find(x => (e.policyNo && x.policyNo && q(x.policyNo) === q(e.policyNo)) || (e.ref && x.ref && q(x.ref) === q(e.ref) && (!e.policyNo || !x.policyNo)));
      // 2. A mail with no policy number (payment confirmation) for policies already filed from their
      //    schedules: it marks them paid; it is not another policy.
      if (!same && !e.policyNo) {
        const group = d.policies.filter(x => x.policyNo && sameInsurer(x.insurer, e.insurer) && samePeriod(x));
        if (group.length) {
          for (const x of group) if (e.paidOn && !x.paidOn) x.paidOn = e.paidOn;
          C('changed', 'notes', group[0].id, `Premium paid: ${group[0].insurer}`, group.length > 1 ? `${group.length} policies` : undefined, tab);
          break;
        }
      }
      // 3. A schedule (with its number) for a policy first recorded from a payment mail: that record becomes this policy.
      if (!same && e.policyNo) same = d.policies.find(x => !x.policyNo && sameInsurer(x.insurer, e.insurer) && samePeriod(x));
      if (same) {
        const keepPaid = same.paidOn;
        for (const [k, v] of Object.entries(e)) if (v != null && v !== '' && (e.policyNo || (same as any)[k] == null)) (same as any)[k] = v;
        if (keepPaid && !same.paidOn) same.paidOn = keepPaid;
        C('changed', 'notes', same.id, `Policy updated: ${same.insurer}`, same.renewal ? `Valid till ${shortDate(same.renewal)}` : undefined, tab);
        break;
      }
      const np = { ...base, kind: 'other', insurer: 'Insurance', ...e } as Policy;
      // Bought together (same insurer, same cover dates) and the payment already recorded: paid too.
      if (!np.paidOn) np.paidOn = d.policies.find(x => x.paidOn && sameInsurer(x.insurer, np.insurer) && !!np.start && x.start === np.start && (!np.renewal || !x.renewal || x.renewal === np.renewal))?.paidOn;
      d.policies.push(np);
      C('new', 'notes', np.id, `Policy saved: ${np.insurer}${np.insured ? ` · ${np.insured.split(',')[0]}` : ''}`, np.renewal ? `Valid till ${shortDate(np.renewal)}` : undefined, tab);
      break;
    }
    case 'iddoc': {
      d.ids ??= [];
      const same = d.ids.find(x => e.number && x.number && squashRef(x.number) === squashRef(e.number));
      if (same) { for (const [k, v] of Object.entries(e)) if (v != null && v !== '') (same as any)[k] = v; C('changed', 'notes', same.id, `ID updated: ${same.type}`, e.validTo ? `Valid till ${shortDate(e.validTo)}` : undefined, ['navras.notesTab', 'ids']); break; }
      const ni = { ...base, type: 'ID', ...e } as IdDoc;
      d.ids.push(ni);
      C('new', 'notes', ni.id, `ID saved: ${ni.type}`, ni.validTo ? `Valid till ${shortDate(ni.validTo)}` : undefined, ['navras.notesTab', 'ids']);
      break;
    }
    case 'person': { const np = { ...base, ...e } as Person; d.people.push(np); C('new', 'people', np.id, `Added ${np.name}`); break; }
    case 'note': { const nn = { ...base, body: '', ...e } as Note; d.notes.push(nn); C('new', 'notes', nn.id, `Note: ${nn.title}`, undefined, ['navras.notesTab', 'notes']); break; }
    case 'order': {
      d.orders ??= [];
      const at = p.source.receivedAt ?? new Date().toISOString();
      const norm = (s?: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30);
      const existing = d.orders.find(o => (e.orderId && o.orderId === e.orderId) || (!e.orderId && o.merchant === e.merchant && norm(o.items) === norm(e.items) && o.status !== 'delivered'))
        ?? (e.trackingNo ? d.orders.find(o => o.trackingNo === e.trackingNo) : undefined);
      if (existing) {
        const newer = at >= existing.statusAt || STATUS_RANK[e.status as Order['status']] > STATUS_RANK[existing.status];
        for (const k of ['expected', 'courier', 'trackingNo', 'trackUrl', 'amount', 'currency', 'orderId'] as const) if (e[k] != null && (newer || existing[k] == null)) (existing as any)[k] = e[k];
        if (existing.items.length < 4 || /^(order|your order)/i.test(existing.items)) existing.items = e.items;
        const was = existing.status;
        if (newer) { existing.status = e.status; existing.statusAt = at; }
        if (existing.status !== was) C('status', 'orders', existing.id, `${ORDER_LABEL[existing.status] ?? existing.status}: ${existing.items}`, [existing.merchant, existing.expected && !['delivered', 'cancelled', 'refunded', 'returned'].includes(existing.status) ? `arriving ${shortDate(existing.expected)}` : ''].filter(Boolean).join(' · '));
        if (!existing.history.some(h => h.status === e.status)) existing.history = [...existing.history, { status: e.status, at }].sort((a, b) => a.at.localeCompare(b.at));
        existing.source = p.source;
      } else {
        const no = { ...base, ...e, statusAt: at, history: [{ status: e.status, at }] } as Order;
        d.orders.push(no);
        C(no.status === 'ordered' ? 'new' : 'status', 'orders', no.id, `${ORDER_LABEL[no.status] ?? 'Order'}: ${no.items}`, [no.merchant, no.expected ? `arriving ${shortDate(no.expected)}` : ''].filter(Boolean).join(' · '));
      }
      break;
    }
    case 'locked': break;
  }
  return ch;
}

/** A phone notification for each update (the last few, then one summary), replacing "New email". */
async function notifyUpdates(list: UpdateEntry[]) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  for (const n of await reg.getNotifications({ tag: 'navras-mail' })) n.close();
  const show = list.slice(0, 4);
  for (const u of show) await reg.showNotification(u.title, { body: [u.detail, u.from ? `from ${u.from}` : ''].filter(Boolean).join(' · '), tag: `upd-${u.id}`, icon: '/icon-192.png', badge: '/badge-96.png', data: { url: '/?open=updates' } } as NotificationOptions);
  if (list.length > show.length) await reg.showNotification(`${list.length - show.length} more updates`, { body: 'Open Navras → Updates to see them all.', tag: 'upd-more', icon: '/icon-192.png', badge: '/badge-96.png', data: { url: '/?open=updates' } } as NotificationOptions);
}

/** Add to the Updates history (newest first; 6 months, at most 500). */
export function addUpdate(d: VaultData, c: Change, from?: string) {
  const cutoff = new Date(Date.now() - 183 * 864e5).toISOString();
  d.updates = [{ id: randomId(), at: new Date().toISOString(), from, ...c }, ...(d.updates ?? [])].filter(u => u.at >= cutoff).slice(0, 500);
}

/** Keep ignored items for 90 days (max 100) so they can be restored from Review → Ignored. */
function parkIgnored(d: VaultData, items: PendingItem[]) {
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  d.ignored = [...items.filter(p => !p.locked).map(({ docText: _, ...p }) => p), ...(d.ignored ?? [])].filter(p => (p.source.receivedAt ?? '') >= cutoff || !p.source.receivedAt).slice(0, 100);
}

const addrOf = (s?: string) => (s?.match(/<([^>\s]+@[^>\s]+)>/)?.[1] ?? s?.match(/([^\s<>"]+@[^\s<>"]+)/)?.[1] ?? '').toLowerCase();

/** Meeting invites and Google Calendar syncs: saved straight away, changes noted in Updates. */
export function applyCalendars(d: VaultData, r: IngestResult) {
  const mine = d.mailboxes.flatMap(m => [m.address.toLowerCase(), ...(m.connected?.account ? [m.connected.account.toLowerCase()] : [])]);
  for (const { cal, source } of r.calendars ?? []) {
    // Only Navras Connect running in your own Gmail may replace (and remove) synced events.
    const from = addrOf(source.sender);
    const trusted = !!cal.sync && mine.includes(from);
    if (cal.sync && !trusted) continue;
    const first = trusted && !(d.events ?? []).some(e => e.origin === 'google');
    const mb = trusted ? d.mailboxes.find(m => m.address.toLowerCase() === from || m.connected?.account?.toLowerCase() === from) : undefined;
    // Only what was made or changed in Google since this calendar was last read is announced.
    const changes = applyCalendar(d, cal, source, mine, trusted, mb?.calendarAt);
    if (mb) { mb.calendarAt = new Date().toISOString(); mb.status = 'live'; }
    noteCalendarChanges(d, changes, first, source.sender);
  }
}

function noteCalendarChanges(d: VaultData, changes: CalendarChange[], first: boolean, from?: string) {
  const when = (iso: string) => { const p = localParts(iso); return `${shortDate(p.date)}${p.time ? `, ${p.time}` : ''}`; };
  const people = changes.filter(c => c.person);
  const events = changes.filter(c => !c.person);
  if (first && events.length) addUpdate(d, { kind: 'new', route: 'calendar', title: `Google Calendar connected · ${events.length} event${events.length > 1 ? 's' : ''} added`, detail: 'Meetings show on Today and in the calendar' }, from);
  else for (const c of events.slice(0, 5)) addUpdate(d, c.kind === 'cancelled'
    ? { kind: 'cancelled', route: 'calendar', title: `Cancelled: ${c.title}`, detail: when(c.start) }
    : { kind: c.kind, route: 'calendar', title: `${c.kind === 'new' ? 'New' : 'Changed'}: ${c.title}`, detail: when(c.start) }, from);
  if (!first && events.length > 5) addUpdate(d, { kind: 'changed', route: 'calendar', title: `${events.length - 5} more calendar changes`, detail: 'Open the calendar to see them' }, from);
  for (const c of people.slice(0, 10)) addUpdate(d, { kind: c.kind === 'new' ? 'new' : 'changed', route: 'people', title: `${c.title}: date added from your calendar`, detail: when(c.start) }, from);
}

function applyResult(d: VaultData, r: IngestResult, mailboxId?: string) {
  applyCalendars(d, r);
  for (const p of r.autoCommit) { const c = commit(d, p); if (c) addUpdate(d, c, p.source.sender); }
  if (r.ignoredItems?.length) parkIgnored(d, r.ignoredItems);
  // New senders (and share-sheet files) wait in the review tray until the user confirms.
  for (const p of r.items) {
    if (knownItem(d, p)) { const c = commit(d, p); if (c) addUpdate(d, c, p.source.sender); continue; }
    if (!d.pending.some(x => x.source.messageId && x.source.messageId === p.source.messageId && x.summary === p.summary)) {
      d.pending.unshift(p);
      if (!p.locked) addUpdate(d, { kind: 'review', route: 'inbox', title: `Waiting for you in Review: ${p.summary}`, detail: 'New sender: tap to keep or ignore' }, p.source.sender);
    }
  }
  if (r.learnedPassword?.pattern) {
    const s = d.senders.find(x => x.sender === r.learnedPassword!.sender);
    if (s) s.pdfPasswordPattern = r.learnedPassword.pattern;
  }
  const now = new Date().toISOString();
  if (mailboxId) {
    const mb = d.mailboxes.find(m => m.id === mailboxId);
    if (mb) {
      if (r.verification) {
        mb.verification = { ...r.verification, at: now };
        // A new confirmation email means Gmail does not consider the address verified (any more).
        if (r.verification.link && r.verification.link !== mb.confirmedLink) {
          mb.setup = (mb.setup ?? []).filter(k => k !== 'confirm');
          addUpdate(d, { kind: 'review', route: 'mailbox', itemId: mb.id, title: `${mb.label}: confirm forwarding in Gmail`, detail: 'Tap to open the confirm step' });
        }
      }
      const n = r.items.length + r.autoCommit.length;
      // Gmail's confirmation email is not real mail: it must not mark the inbox live or finish the setup.
      if (n) { mb.status = 'live'; mb.lastItemAt = now; mb.itemCount += n; }
    }
  }
  r.blocked.forEach(() => d.log.unshift({ at: now, text: 'Authentication email destroyed unread by the OTP firewall', kind: 'blocked' }));
  if (r.duplicates) d.log.unshift({ at: now, text: `${r.duplicates} duplicate email(s) merged across mailboxes`, kind: 'info' });
  r.lockedPdf?.forEach(l => d.log.unshift({ at: now, text: `Locked PDF "${l.filename}" is waiting for its password in Review`, kind: 'error' }));
  r.log.filter(x => /no holding details|Nothing recognisable|unreadable/.test(x)).forEach(text => d.log.unshift({ at: now, text, kind: 'info' }));
  d.log = d.log.slice(0, 200);
}

/** Append today's portfolio snapshot (one per day) so trends build up from real data. */
let pricesBusy = false;

function recordHistory(d: VaultData) {
  if (!d.holdings.length) return;
  const date = new Date().toISOString().slice(0, 10);
  const value = d.holdings.reduce((s, h) => s + (h.price != null ? h.units * h.price : h.invested), 0);
  const invested = d.holdings.reduce((s, h) => s + h.invested, 0);
  d.history = [...(d.history ?? []).filter(h => h.date !== date), { date, value, invested }].slice(-730);
}

/** Mark mailboxes that normally deliver but went quiet (forwarding may have been disabled). */
/** Items already waiting in Review that turn out to be about something you track (a renewal that
 *  arrived before this rule existed) are applied, and leave Review. Returns how many. */
export function settleKnownPending(d: VaultData): number {
  let n = 0;
  for (const p of [...d.pending]) {
    if (p.entity.type === 'subscription') {
      // Invoice PDFs list the pre-tax line amount; when the document also shows the amount you already
      // pay (the total), that is the amount.
      const s = sameSubscription(d, String(p.entity.data.merchant ?? ''));
      if (s?.amount != null && p.entity.data.amount !== s.amount && p.docText?.includes(s.amount.toFixed(2))) { p.entity.data.amount = s.amount; p.entity.data.currency = s.currency; }
    }
    if (!knownItem(d, p)) continue;
    const c = commit(d, p);
    if (c) addUpdate(d, c, p.source.sender);
    d.pending = d.pending.filter(x => x !== p);
    n++;
  }
  return n;
}
const settleLater = (get: () => State) => setTimeout(() => {
  if (settleKnownPending(structuredClone(get().data))) get().update(d => { settleKnownPending(d); });
  resortPending(get).catch(() => {});
  askRecollect(get).catch(() => {});
}, 700);

/** After a fix forgot some emails as "read", ask the Google connection to send recent mail again. */
async function askRecollect(get: () => State) {
  const d = get().data;
  if (!d.recollect) return;
  // Gmail is read on this phone: going back means moving its start date back and forgetting what was read.
  const back = Math.floor(Date.now() / 1000) - Math.min(BACKFILL_DAYS, d.recollect) * 86400;
  await get().update(v => {
    for (const m of v.mailboxes) if (m.connected?.via === 'google') m.gmail = { ...(m.gmail ?? { since: back, done: [] }), since: Math.min(m.gmail?.since ?? back, back), done: [] };
    v.recollect = undefined;
  });
}

/** Review clean-up: items that arrived before Navras's engine (or while it was unreachable) are read
 *  again: promotions and chatter are filed away, statements and bills it can now read completely are
 *  filed. Anything still uncertain stays. Runs in the background, a few dozen items per unlock. */
export async function resortPending(get: () => State, readerFor?: (mailboxId?: string) => EngineReader | undefined) {
  const d0 = get().data;
  if (d0.settings.demo || !d0.settings.relayUrl) return;
  const reader = readerFor ?? ((id?: string) => { const mb = get().data.mailboxes.find(m => m.id === id); return mb?.relayToken ? relayEngine(get().data.settings.relayUrl!, mb.alias, mb.relayToken) : undefined; });
  const todo = d0.pending.filter(p => !p.locked && !p.checked && p.source.channel === 'email' && !p.source.sample).slice(0, 40);
  for (const p of todo) {
    const read = reader(p.source.mailboxId);
    if (!read) continue;
    const text = [p.docText, typeof p.entity.data?.body === 'string' ? p.entity.data.body : ''].filter(Boolean).join('\n');
    const er = await read({ from: p.source.sender, subject: p.source.subject, date: p.source.receivedAt, text: text || (p.source.subject ?? '') }).catch(() => undefined);
    if (!er) { if (!get().data.pending.some(x => x.id === p.id)) continue; break; }   // engine unreachable: try next time
    await get().update(d => {
      const cur = d.pending.find(x => x.id === p.id);
      if (!cur) return;
      cur.checked = true;
      const dom = senderDomain(p.source.sender);
      const tracked = d.senders.some(s => (s.sender === dom || s.sender === p.source.sender) && s.decision === 'track');
      if (NOISE.includes(er.kind) && er.confidence >= 0.6 && !tracked && cur.entity.type !== 'order') {
        d.pending = d.pending.filter(x => x !== cur);
        parkIgnored(d, [{ ...cur, summary: `${NOISE_LABEL[er.kind] ?? 'Filed away'}: ${p.source.subject ?? cur.summary}`, note: 'Filed away automatically' }]);
        return;
      }
      const full = [p.source.subject, text].join('\n');
      const c = checkResult(er, full);
      const e = engineEntity(er.kind, c.result, p.source.sender, full, p.source.receivedAt, p.source.subject);
      if (!e || c.problems.length) return;
      const merged = { ...Object.fromEntries(Object.entries(cur.entity.data ?? {}).filter(([, v]) => v != null && v !== '')), ...e.data };
      if (e.type === cur.entity.type || cur.entity.type === 'note') { cur.entity = { type: e.type, data: merged }; cur.section = e.section; cur.summary = e.summary; }
      const missing = e.type === 'card' ? (['outstanding', 'dueDate'] as const).filter(k => merged[k] == null && !(k === 'dueDate' && merged.outstanding === 0))
        : e.type === 'bill' ? (['amount', 'dueDate'] as const).filter(k => merged[k] == null && !(k === 'dueDate' && merged.paid))
        : e.type === 'subscription' ? (['amount'] as const).filter(k => merged[k] == null) : [];
      cur.missing = [...missing];
      if (!missing.length && er.confidence >= 0.7 && cur.entity.type === e.type) {
        const ch = commit(d, cur);
        if (ch) addUpdate(d, ch, p.source.sender);
        d.pending = d.pending.filter(x => x !== cur);
      }
    });
  }
}

function healthCheck(d: VaultData) {
  const now = Date.now();
  for (const m of d.mailboxes) {
    if (m.status === 'revoked' || m.mode === 'manual' || !m.lastItemAt) continue;
    const quietDays = (now - new Date(m.lastItemAt).getTime()) / 864e5;
    if (m.itemCount >= 3 && quietDays > 10) m.status = 'silent';
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
// Bumped on every lock/wipe. Work that started before (mail being read, a device sync, a save
// waiting on its timer) belongs to the unlocked session and must never touch the locked state:
// the locked app holds an EMPTY copy of the data, and saving that would erase the vault.
let session = 0;
export const currentSession = () => session;
// Other windows of Navras on this phone are told when the vault was saved, so they show the same data.
const vaultChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('navras-vault') : undefined;
vaultChannel?.addEventListener('message', () => {
  const st = useStore.getState();
  if (st.phase !== 'ready' || !st.dek || saveTimer || saving) return;      // our own save merges anyway
  const dek = st.dek, mine = session, before = st.data;
  openVaultWithKey(dek).then(data => { if (mine === session && !saveTimer && !saving && useStore.getState().dek === dek && useStore.getState().data === before) useStore.setState({ data }); })
    .catch(() => { if (mine === session) useStore.getState().lock(true); });     // replaced by a restore in another window
});
let saving = 0;
const relayLook = new Map<string, number>();   // when each Google-connected inbox's relay copy was last looked at
/** Every save goes through here: counted, so another window's reload never lands on top of one. */
async function persist(dek: CryptoKey, data: VaultData): Promise<VaultData> {
  saving++;
  try { return await saveVault(dek, data); } finally { saving--; }
}
const announceSave = () => { try { vaultChannel?.postMessage('saved'); } catch { /* closed */ } };
let devSyncTimer: ReturnType<typeof setTimeout> | undefined;
let devSyncBusy = false;

/** Keep the lock-screen emergency card in step with Profile → SOS. */
async function syncSosCard(d: VaultData) {
  const dob = d.identity.dob;
  const t = new Date().toISOString().slice(0, 10);
  const age = dob ? Number(t.slice(0, 4)) - Number(dob.slice(0, 4)) - (t.slice(5) < dob.slice(5) ? 1 : 0) : undefined;
  const on = (age != null && age >= 60) || !!d.settings.sosEnabled;
  await writeSosCard(on ? { name: d.identity.fullName?.split(' ')[0], contacts: (d.sos?.contacts ?? []).map(c => ({ name: c.name, phone: c.phone })) } : null);
}
export let lastSync = 0;

/** Tidy-ups on every unlock. Nothing with content is ever deleted here. */
function prepareOnUnlock(data: VaultData) {
  // Holdings at 0 units or less (sold out, or a redemption read before its purchase) leave the list
  // but are kept with their transactions, so a later statement or purchase picks them up again.
  const closed = data.holdings.filter(h => !(h.units > 0));
  if (closed.length) {
    data.holdings = data.holdings.filter(h => h.units > 0);
    data.closedHoldings = [...(data.closedHoldings ?? []), ...closed.filter(h => h.transactions?.length)];
  }
  // A trip saved without a date (an email that gave none): its first flight's departure or its end
  // stands in; legs without a departure time are kept but never used for dates.
  for (const t of data.trips) if (!t.start) { const d = t.legs?.find(l => l.depart)?.depart ?? t.end; if (d) t.start = d; }
  // Earlier builds stored rules for a whole personal-mail domain ("gmail.com"), which muted or
  // re-filed every Gmail user's mail, including your own forwards. Drop those rules.
  data.senders = (data.senders ?? []).filter(s => !isPersonalMailDomain(s.sender.split('@').pop() ?? ''));
  // A sharing app's caption saved as a note by earlier builds ("Emailing DOC-….pdf") — only if it holds nothing else.
  data.notes = data.notes.filter(n => !(n.source?.sender === 'Shared to Navras' && !n.files?.length && !n.remindAt && !cleanSharedText(`${n.title}\n${n.body ?? ''}`)));
}

/** The phone's text recognition and Navras's engine (document review, mail reading) for this vault. */
function readersFor(d: VaultData) {
  const mb = d.mailboxes.find(m => m.relayToken && !m.sample && m.status !== 'revoked');
  const relay = d.settings.relayUrl;
  const live = !d.settings.demo && mb && relay;
  return {
    read: live ? relayEngine(relay!, mb!.alias, mb!.relayToken!) : undefined,
    readFile: live ? relayFileReader(relay!, mb!.alias, mb!.relayToken!) : undefined,
    hooks: live ? docHooks(relay!, mb!.alias, mb!.relayToken!) : undefined,
    ocr: relay ? async (b: Blob) => (await import('./ocr')).ocrImage(b, relay) : undefined
  };
}
/** The check before a document's reading is saved: formats learned on any phone, else the engine's
 *  review — whose formats are kept here and shared (labels only). */
function docHooks(relay: string, alias: string, token: string): import('./ingest/review').ReviewHooks {
  return {
    review: relayReviewer(relay, alias, token),
    knowledge: async domain => merged(await sharedKnowledge(relay, domain, alias, token), useStore.getState().data.learned?.[domain]),
    learn: l => { useStore.getState().update(v => { absorb((v.learned ??= {}), l); }).catch(() => {}); shareLearned(relay, alias, token, l); }
  };
}
const blobSaver = (dek?: CryptoKey) => dek ? async (bytes: Uint8Array) => { const id = randomId(16); await saveBlob(dek, id, bytes); return id; } : undefined;


/** After the app reloads (update, iOS memory), go back to an inbox setup that was in progress. */
function resumeRoute(): Route | undefined {
  try { const r = JSON.parse(sessionStorage.getItem('navras.route') ?? ''); return r && ['mailbox', 'addMailbox'].includes(r.name) ? r : undefined; } catch { return undefined; }
}

export const useStore = create<State>((set, get) => ({
  phase: 'loading',
  data: emptyVault(),
  route: { name: 'today' },
  history: [],
  toasts: [],
  syncing: false,

  async boot() {
    if (!(await vaultExists())) { set({ phase: 'welcome' }); return; }
    // Came back within 3 minutes of leaving (e.g. Android reloaded the page after a file picker).
    const dek = await takeGrace().catch(() => undefined);
    if (dek) {
      try {
        const data = await openVaultWithKey(dek);
        healthCheck(data);
        let route: Route = { name: 'today' };
        try { route = JSON.parse(sessionStorage.getItem('navras.route') ?? '') ?? route; } catch { /* default */ }
        set({ dek, data, phase: 'ready', route, history: [] });
        await clearGrace();
        scheduleAll(data).catch(() => {});
        setTimeout(() => get().syncDevices().catch(() => {}), 800);
        return;
      } catch { await clearGrace(); }
    }
    set({ phase: 'locked' });
  },

  async createVault(passcode, demo) {
    const data = demo ? demoVault() : emptyVault(false);
    if (!demo) data.settings.sectionsPicked = false;   // ask which sections they want, once
    healthCheck(data);
    const dek = await createVault(passcode, data);
    set({ dek, data, phase: 'ready', route: { name: 'today' }, history: [] });
    scheduleAll(data).catch(() => {});
  },

  async unlockBio() {
    try {
      const { bioUnlockKey } = await import('./bio');
      const dek = await bioUnlockKey();
      const data = await openVaultWithKey(dek);
      return await get().finishUnlock(dek, data);
    } catch (e: any) {
      return e?.name === 'NotAllowedError' || e?.name === 'AbortError' ? 'cancelled' : (e?.message ?? 'failed');
    }
  },

  async finishUnlock(dek, data) {
    healthCheck(data);
    prepareOnUnlock(data);
    recordHistory(data);
    { const r = resumeRoute(); set(r ? { dek, data, phase: 'ready', route: r, history: [] } : { dek, data, phase: 'ready' }); }
    scheduleAll(data).catch(() => {});
    get().refreshFx().catch(() => {});
    setTimeout(() => ensureEraseKeys(get().data).catch(() => {}), 5000);
    setTimeout(() => get().syncAll(true).catch(() => {}), 400);
    setTimeout(() => get().dailyPrices().catch(() => {}), 1500);
    setTimeout(() => get().repairPush().catch(() => {}), 3000);
    setTimeout(() => get().syncDevices().catch(() => {}), 800);
    settleLater(get);
    return true as const;
  },

  async unlock(passcode) {
    try {
      const { dek, data } = await unlockVault(passcode);
      healthCheck(data);
      prepareOnUnlock(data);
      recordHistory(data);
      { const r = resumeRoute(); set(r ? { dek, data, phase: 'ready', route: r, history: [] } : { dek, data, phase: 'ready' }); }
      scheduleAll(data).catch(() => {});
      get().refreshFx().catch(() => {});
      setTimeout(() => ensureEraseKeys(get().data).catch(() => {}), 5000);
      setTimeout(() => get().syncAll(true).catch(() => {}), 400);
      setTimeout(() => get().dailyPrices().catch(() => {}), 1500);
      setTimeout(() => get().rereadTickets().catch(() => {}), 2500);
      settleLater(get);
      setTimeout(() => get().repairPush().catch(() => {}), 3000);
      setTimeout(() => get().syncDevices().catch(() => {}), 800);
      return true;
    } catch {
      return false;
    }
  },

  lock(discard) {
    // Save a change still waiting on its timer first, then close the session.
    const { dek, data, phase } = get();
    const waiting = !!saveTimer;
    clearTimeout(saveTimer); saveTimer = undefined;
    if (waiting && !discard && dek && phase === 'ready') persist(dek, data).then(saved => { announceSave(); scheduleAll(saved).catch(() => {}); syncSosCard(saved).catch(() => {}); }).catch(e => console.error('Save on lock failed', e));
    session++;
    clearGrace().catch(() => {});
    set({ dek: undefined, data: emptyVault(), phase: 'locked', route: { name: 'today' }, history: [] });
  },

  async flushSave() {
    const { dek, data, phase } = get();
    // Leaving the app: a device-sync upload still waiting on its batch timer goes now.
    if (devSyncTimer && phase === 'ready') { clearTimeout(devSyncTimer); devSyncTimer = undefined; get().syncDevices().catch(() => {}); }
    if (!saveTimer || !dek || phase !== 'ready') return;
    clearTimeout(saveTimer); saveTimer = undefined;
    const mine = session;
    try {
      const saved = await persist(dek, data);
      if (saved !== data && mine === session) set({ data: get().data === data ? saved : merge3(data, get().data, saved) as VaultData });
      announceSave();
      scheduleAll(saved).catch(() => {}); syncSosCard(saved).catch(() => {});
    } catch (e: any) { get().toast(`Save failed: ${e?.message ?? e}`, 'err'); }
  },

  async wipe() {
    clearTimeout(saveTimer); saveTimer = undefined;
    session++;
    // Everything set up on the server goes too: addresses, Gmail connection, scheduled reminders.
    await eraseOnServer().catch(() => {});
    await stopPhoneAlerts();
    await clearGrace();
    await wipeVault();
    await writeSosCard(null);
    set({ dek: undefined, data: emptyVault(), phase: 'welcome', route: { name: 'today' }, history: [] });
  },

  go(r) {
    set(s => ({ history: [...s.history, s.route].slice(-20), route: r }));
    window.scrollTo({ top: 0 });
  },
  back() {
    set(s => ({ route: s.history[s.history.length - 1] ?? { name: 'today' }, history: s.history.slice(0, -1) }));
  },

  toast(text, tone = 'ok') {
    const id = Date.now() + Math.random();
    set(s => ({ toasts: [...s.toasts, { id, text, tone }] }));
    setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), 3200);
  },

  async update(fn) {
    // Locked: the data on hand is an empty placeholder. Late work from before the lock is dropped
    // (mail stays on the relay and is read again after unlock), never applied or saved.
    if (get().phase === 'locked') return;
    const data = clone(get().data);
    fn(data);
    set({ data });
    const dek = get().dek;
    if (!dek) return;
    clearTimeout(saveTimer);
    const mine = session;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      if (mine !== session || get().dek !== dek || get().phase !== 'ready') return;
      const snap = get().data;
      persist(dek, snap).then(saved => {
        // Merged with a save from another window: show that, keeping any edit made since.
        if (saved !== snap && mine === session) set({ data: get().data === snap ? saved : merge3(snap, get().data, saved) as VaultData });
        announceSave();
      }).catch(e => get().toast(`Save failed: ${e.message}`, 'err'));
      syncSosCard(get().data).catch(() => {});
      scheduleAll(get().data).catch(() => {});
    }, 250);
    // Changes reach your other devices in batches (at most every 2 minutes, and when you leave the app): one
    // upload for many small changes keeps server writes inside the free tier.
    if (data.sync && !devSyncTimer) devSyncTimer = setTimeout(() => { devSyncTimer = undefined; get().syncDevices().catch(() => {}); }, 120e3);
  },

  async enableSync() {
    const { data, dek } = get();
    if (!dek || !data.settings.relayUrl) throw new Error('No relay configured');
    const cfg = await createSpace(data.settings.relayUrl);
    await clearBase();
    await get().update(d => { d.sync = cfg; });
    await get().syncDevices(false);
  },

  async joinSync(input, fresh) {
    const { data, dek } = get();
    const p = parseLink(input);
    if (!p) return 'That isn’t a Navras link or code';
    if (!dek || !data.settings.relayUrl) return 'Unlock first';
    if (data.sync?.id === p.id) return 'Already linked';
    if (data.sync) await get().disableSync(false);
    await clearBase();
    const next = { ...get().data, sync: { ...p } };
    if (fresh) await primeFreshDevice(dek, next);
    set({ data: next });
    const mine = session;
    try {
      const res = await syncOnce(data.settings.relayUrl, dek, next);
      if (mine !== session || get().dek !== dek) return 'Locked before linking finished — try again';
      const saved = await persist(dek, res.data);
      if (mine !== session) return 'Locked before linking finished — try again';
      set({ data: saved });
      scheduleAll(res.data).catch(() => {});
      clearPendingLink();
      return undefined;
    } catch (e: any) {
      set({ data: { ...get().data, sync: undefined } });
      return e?.message === 'unlinked' ? 'This link was switched off on the other device' : (e?.message ?? 'Couldn’t link');
    }
  },

  async syncDevices(silent = true) {
    const { data: snap, dek } = get();
    if (!dek || !snap.sync || !snap.settings.relayUrl || devSyncBusy || !navigator.onLine) return;
    devSyncBusy = true;
    const mine = session;
    try {
      const res = await syncOnce(snap.settings.relayUrl, dek, snap);
      if (mine !== session || get().dek !== dek) return;
      const cur = get().data;
      const base = rebase(snap, cur, res.data);
      const next = await persist(dek, base);
      if (mine !== session) return;
      // Edits made while this was saving are kept (merged on top), and saved by their own timer.
      const now = get().data;
      set({ data: now === cur ? next : merge3(cur, now, next) as VaultData });
      if (res.changed) { scheduleAll(next).catch(() => {}); syncSosCard(next).catch(() => {}); }
      if (cur !== snap && !devSyncTimer) devSyncTimer = setTimeout(() => { devSyncTimer = undefined; get().syncDevices().catch(() => {}); }, 120e3);
      if (!silent) get().toast(res.changed ? 'Synced — updates from your other devices are in' : 'All devices are up to date');
    } catch (e: any) {
      const msg = e?.message === 'unlinked' ? 'This device was unlinked from your other devices' : (e?.message ?? 'Sync failed');
      set(st => ({ data: st.data.sync ? { ...st.data, sync: { ...st.data.sync, error: msg } } : st.data }));
      if (!silent) get().toast(msg, 'err');
    } finally { devSyncBusy = false; }
  },

  async disableSync(eraseCopy) {
    const { data } = get();
    if (data.sync && eraseCopy && data.settings.relayUrl) await deleteSpace(data.settings.relayUrl, data.sync as SyncConfig);
    await clearBase();
    await get().update(d => { d.sync = undefined; });
  },

  async addMailbox({ address, label, provider, mode }) {
    const { data } = get();
    let alias = `${randomId(8)}@${data.settings.relayDomain}`;
    let token: string | undefined;
    let privateKeyJwk: JsonWebKey | undefined;
    if (data.settings.relayUrl) {
      const r = await registerAlias(data.settings.relayUrl);
      alias = r.alias; token = r.token; privateKeyJwk = r.privateJwk;
    }
    const mb: Mailbox = {
      id: randomId(), provider, address, label: label || address.split('@')[0], alias, relayToken: token, privateKeyJwk,
      mode, status: 'pending', createdAt: new Date().toISOString(), itemCount: 0
    };
    await get().update(d => { d.mailboxes.push(mb); });
    return mb;
  },

  async removeMailbox(id) {
    const { data } = get();
    const mb = data.mailboxes.find(m => m.id === id);
    if (mb?.relayToken && data.settings.relayUrl) await revokeAlias(data.settings.relayUrl, mb.alias, mb.relayToken).catch(() => {});
    await get().update(d => { d.mailboxes = d.mailboxes.filter(m => m.id !== id); });
  },

  async ingestEmail(raw, mailboxId, sample) {
    const d = get().data;
    const seen = new Set(d.seenMessageIds);
    const mbx = mailboxId ? d.mailboxes.find(x => x.id === mailboxId) : undefined;
    // Navras's engine reads through the relay with this inbox's own key (not for sample data).
    const read = !sample && !d.settings.demo && mbx?.relayToken && d.settings.relayUrl ? relayEngine(d.settings.relayUrl, mbx.alias, mbx.relayToken) : undefined;
    const relay = d.settings.relayUrl;
    // Known company formats read mail with no AI; formats the engine finds are learned (and shared, labels only).
    const knowledge = read && relay ? async (mail: { from?: string; subject?: string; text: string }) => {
      const domain = (mail.from?.match(/<([^>]+)>/)?.[1] ?? mail.from ?? '').split('@')[1]?.toLowerCase().trim();
      if (!domain) return undefined;
      return readWithKnowledge(merged(await sharedKnowledge(relay, domain, mbx?.alias, mbx?.relayToken), get().data.learned?.[domain]), mail);
    } : undefined;
    const learn = read && relay && mbx?.relayToken ? (l: Learned) => {
      get().update(v => { absorb((v.learned ??= {}), l); }).catch(() => {});
      shareLearned(relay, mbx.alias, mbx.relayToken!, l);
    } : undefined;
    const ctx: IngestContext = { mailboxId, channel: 'email', identity: d.identity, senders: d.senders, seen, sample, saveBlob: blobSaver(get().dek), read, knowledge, learn, readFile: read ? readersFor(d).readFile : undefined, hooks: read ? readersFor(d).hooks : undefined, ocr: readersFor(d).ocr,
      progress: (label, done, total) => set({ work: label && done < total ? { label: `Reading attachments · ${done + 1} of ${total}`, done, total, detail: label.replace(/^Reading\s+/, '') } : undefined }) };
    const mine = session;
    const r = await ingestRawEmail(raw, ctx);
    if (mine !== session) return r;
    await get().update(v => {
      applyResult(v, r, mailboxId);
      v.seenMessageIds = [...new Set([...v.seenMessageIds, ...seen])].slice(-5000);   // union: another read may have run meanwhile
      // What happened to this mail, shown on the inbox page ("Recent mail").
      const mb = mailboxId ? v.mailboxes.find(x => x.id === mailboxId) : undefined;
      if (mb) {
        const outcome = r.verification ? 'Forwarding confirmation captured'
          : r.blocked.length ? 'Login/OTP email — destroyed unread'
          : r.duplicates ? 'Duplicate of a mail already read'
          : r.ignored ? (r.log.some(l => /filed away/.test(l)) ? `${r.log.find(l => /filed away/.test(l))!.replace(/ filed away$/, '')} — filed away (Review → Ignored)` : 'Sender is ignored — kept under Review → Ignored')
          : r.autoCommit.length ? `Added automatically (${r.autoCommit.map(x => x.section).join(', ')})`
          : r.items.length ? `Waiting in Review (${r.items.map(x => x.section).join(', ')})`
          : 'Nothing found in it';
        const subj = r.blocked.length ? '(hidden)' : r.mails?.[0]?.subject || r.items[0]?.source.subject || '(no subject)';
        mb.recent = [{ at: new Date().toISOString(), subject: subj, from: r.mails?.[0]?.from, outcome }, ...(mb.recent ?? [])].slice(0, 20);
      }
    });
    return r;
  },

  async readAttachment(file, expect) {
    const d = get().data;
    const { readDocument, attach } = await import('./ingest/router');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const f = { name: file.name, type: file.type, bytes };
    const { documentDrafts } = await import('./ingest/pipeline');
    const read = await readDocument(f, { ...readersFor(d), identity: d.identity, saveBlob: blobSaver(get().dek), expect, builtIn: documentDrafts });
    if (read.locked) return { data: {}, missing: [], locked: true };
    const want = expect === 'event' ? 'ticket' : 'trip';
    // The form says what it is: its reading is used even when another kind scored higher.
    const chosen = read.chosen?.type === want ? read.chosen : [read.engine, ...read.readings].find(r => r?.type === want) ?? read.chosen;
    if (!chosen) return { data: (await attach(read, { type: want, section: 'travel', data: {}, summary: '', complete: false, missing: [], by: 'navras' }, f, blobSaver(get().dek))), missing: [], note: read.note };
    return { type: chosen.type, data: await attach(read, chosen, f, blobSaver(get().dek)), missing: chosen.missing, note: chosen.type !== want ? `This looks like ${chosen.summary}, not ${expect === 'event' ? 'an event ticket' : 'a trip'}.` : read.note };
  },

  async saveTicket(data, id) {
    await get().update(d => {
      d.tickets ??= [];
      const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v != null && v !== ''));
      const t = id ? d.tickets.find(x => x.id === id) : undefined;
      if (t) { Object.assign(t, clean); return; }
      const c = commit(d, { id: randomId(), section: 'travel', summary: String(clean.title ?? 'Event'), confidence: 1, entity: { type: 'ticket', data: clean }, source: { channel: 'manual', sender: 'You', subject: String(clean.title ?? 'Event'), receivedAt: new Date().toISOString() } });
      if (c) addUpdate(d, c, 'You');
    });
  },

  async ingestFiles(files, sample, keys) {
    const results: IngestResult[] = [];
    for (const [i, f] of files.entries()) {
      // Already read and saved (the app closed just before the file left the queue): not read twice.
      if (keys?.[i] && get().data.queueDone?.includes(keys[i])) continue;
      set({ work: { label: files.length > 1 ? `Reading document ${i + 1} of ${files.length}` : 'Reading your document', done: i, total: files.length, detail: f.name } });
      const d = get().data;
      const seen = new Set(d.seenMessageIds);
      // Read on this phone; Navras's engine (through this phone's own inbox key) reviews what it is.
      const r = await ingestFile({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, { channel: 'share', identity: d.identity, senders: d.senders, seen, sample, saveBlob: blobSaver(get().dek), ...(sample ? {} : readersFor(d)) });
      await get().update(v => {
        applyResult(v, r); v.seenMessageIds = [...new Set([...v.seenMessageIds, ...seen])].slice(-5000);
        // Recorded with the result itself, so a file is never saved twice whatever happens next.
        if (keys?.[i]) v.queueDone = [...(v.queueDone ?? []), keys[i]].slice(-100);
      });
      await get().flushSave?.();
      results.push(r);
    }
    set({ work: undefined });
    return results;
  },

  async decide(pendingId, decision, edits) {
    const blobIds: string[] = [];
    await get().update(d => {
      const p = d.pending.find(x => x.id === pendingId);
      if (!p) return;
      d.pending = d.pending.filter(x => x.id !== pendingId);
      if (p.locked?.blobId) blobIds.push(p.locked.blobId);
      // Apply the user's corrections: a different category and/or filled-in fields.
      if (edits?.section && edits.section !== p.section) {
        const re = rereadAs(p, edits.section);
        p.entity = { type: re.type, data: { ...re.data, ...Object.fromEntries(Object.entries(edits.data ?? {}).filter(([, v]) => v !== '' && v != null)) } };
        p.section = edits.section;
      } else if (edits?.data) {
        // A field you cleared is left out (you don't want it kept); the rest take your values.
        const data = { ...p.entity.data };
        for (const [k, v] of Object.entries(edits.data)) { if (v === '' || v == null) delete data[k]; else data[k] = v; }
        p.entity = { ...p.entity, data };
      }
      const dom = senderDomain(p.source.sender);
      if (decision !== 'ignore' && p.entity.type !== 'locked') commit(d, p);
      // What you kept (with your corrections) teaches the format, under the same rule as the engine:
      // only labels that read your values back from this very mail are learned.
      if (decision !== 'ignore' && p.docText && p.source.channel === 'email') {
        const er = fromEntity(p.entity.type, p.entity.data);
        const l = er ? learnFrom(er, p.docText, p.source.sender, p.source.subject ?? '') : undefined;
        const mb = d.mailboxes.find(m => m.id === p.source.mailboxId);
        if (l?.anchors) { absorb((d.learned ??= {}), l); if (mb?.relayToken && d.settings.relayUrl) shareLearned(d.settings.relayUrl, mb.alias, mb.relayToken, l); }
      }
      // A policy or ID you checked and saved teaches its company's format (labels only, read back from
      // this very document to your values), so the next one like it comes pre-filled — no engine needed.
      if (decision !== 'ignore' && p.docText && (p.entity.type === 'policy' || p.entity.type === 'iddoc')) {
        const l = learnConfirmed(p.entity.type, p.entity.data, p.docText);
        const mb = d.mailboxes.find(m => m.relayToken && !m.sample && m.status !== 'revoked');
        if (l) { absorb((d.learned ??= {}), l); if (mb?.relayToken && d.settings.relayUrl) shareLearned(d.settings.relayUrl, mb.alias, mb.relayToken, l); }
      }
      if (decision === 'ignore') parkIgnored(d, [p]);
      // Personal mailboxes (your own Gmail forwarding a ticket, a friend's mail) never get a
      // sender-wide rule: the choice applies to this item only.
      if (decision !== 'once' && p.source.channel === 'email' && dom !== 'unknown' && !isPersonalMailDomain(dom.split('@').pop() ?? '')) {
        const existing = d.senders.find(s => s.sender === dom);
        const profile: SenderProfile = { ...(existing ?? { sender: dom }), decision: decision === 'track' ? 'track' : 'ignore', section: edits?.section ?? existing?.section ?? (p.entity.type === 'locked' ? undefined : p.section) };
        d.senders = [...d.senders.filter(s => s.sender !== dom), profile];
        const same = d.pending.filter(x => senderDomain(x.source.sender) === dom && !x.locked && !(x.missing?.length));
        if (decision === 'track') same.forEach(q => commit(d, profile.section && profile.section !== q.section ? { ...q, section: profile.section, entity: convertEntity(q.entity.data, profile.section) } : q));
        else parkIgnored(d, same);
        d.pending = d.pending.filter(x => !same.includes(x));
      }
    });
    blobIds.forEach(id => deleteBlob(id).catch(() => {}));
  },

  async adoptShared(sharedId) {
    const it = get().data.shared?.find(x => x.id === sharedId);
    if (!it?.record) return undefined;
    const r = it.record as Record<string, any>;
    // Owner: whoever the item belongs to (a forwarded share keeps the original owner).
    const owner = (r.sharedBy as string | undefined) ?? it.from ?? 'Shared';
    const ref = (r.sharedRef as string | undefined) ?? String(r.id ?? it.id);
    const pre = `${owner}'s `;
    const tag = (s?: string) => (s && !s.startsWith(pre) ? `${pre}${s}` : s);
    const now = new Date().toISOString();
    const common = { createdAt: now, source: { channel: 'share' as const, sender: `${owner} (shared)`, subject: it.title }, sharedBy: owner, sharedRef: ref };
    const files = it.files;
    let section: SectionId = 'notes', updated = false;
    await get().update(d => {
      const put = <T extends { id: string; sharedBy?: string; sharedRef?: string }>(list: T[], item: Omit<T, 'id'>): string => {
        const old = list.find(x => x.sharedBy === owner && x.sharedRef === ref);
        if (old) { Object.assign(old, item, { id: old.id }); updated = true; return old.id; }
        const id = randomId(); list.push({ ...(item as T), id }); return id;
      };
      let id: string;
      switch (it.kind) {
        case 'trip': section = 'travel'; id = put(d.trips, { ...r, ...common, title: tag(r.title), files } as any); break;
        case 'bill': section = 'bills'; id = put(d.bills, { ...r, ...common, payee: tag(r.payee), paid: r.paid ?? false } as any); break;
        case 'note': section = 'notes'; id = put(d.notes, { ...r, ...common, title: tag(r.title) } as any); break;
        case 'id': section = 'notes'; sessionStorage.setItem('navras.notesTab', 'ids'); id = put(d.ids ??= [], { ...r, ...common, type: tag(r.type), file: files[0] } as any); break;
        case 'policy': section = 'notes'; sessionStorage.setItem('navras.notesTab', 'insurance'); id = put(d.policies ??= [], { ...r, ...common, insurer: tag(r.insurer), file: files[0] } as any); break;
        case 'deposit': section = 'investments'; sessionStorage.setItem('navras.investTab', 'deposits'); id = put(d.deposits ??= [], { ...r, ...common, bank: tag(r.bank) } as any); break;
        case 'loan': section = 'investments'; sessionStorage.setItem('navras.investTab', 'loans'); id = put(d.loans ??= [], { ...r, ...common, lender: tag(r.lender) } as any); break;
        default: return;
      }
      const s = d.shared?.find(x => x.id === sharedId);
      if (s) s.addedAs = id;
    });
    return { section, updated };
  },

  async importShare(pkg) {
    const dek = get().dek;
    if (!dek) throw new Error('Locked');
    const { b64ToBytes } = await import('./sharelink');
    const files: { blobId: string; name: string; mime: string }[] = [];
    for (const f of pkg.files ?? []) { const blobId = randomId(16); await saveBlob(dek, blobId, b64ToBytes(f.b64)); files.push({ blobId, name: f.name, mime: f.mime }); }
    const id = randomId();
    await get().update(d => {
      d.shared = [{ id, createdAt: new Date().toISOString(), source: { channel: 'share', sender: pkg.from ? `${pkg.from} (shared)` : 'Shared link', subject: pkg.title }, kind: pkg.kind, title: pkg.title, subtitle: pkg.subtitle, from: pkg.from, fields: pkg.fields, files, sharedAt: pkg.sharedAt, record: pkg.record }, ...(d.shared ?? [])];
    });
    return id;
  },

  async addQuick(items, channel) {
    await get().update(d => {
      for (const it of items) {
        commit(d, { id: randomId(), section: it.section, summary: it.summary, confidence: 1, entity: { type: it.type, data: it.data }, source: { channel, sender: channel === 'share' ? 'Shared to Navras' : 'You', subject: it.summary, receivedAt: new Date().toISOString() } });
      }
    });
    scheduleAll(get().data).catch(() => {});
  },

  async ingestText(text, name) {
    const items: PendingItem[] = [];
    const source = { channel: 'share' as const, sender: name, subject: name, receivedAt: new Date().toISOString() };
    ingestDocumentText(text, name, name, (section, summary, confidence, type, data, extra) => items.push({ id: randomId(), source, section, summary, confidence, entity: { type, data }, ...extra }));
    if (!items.length) items.push({ id: randomId(), source, section: 'notes', summary: `Couldn’t tell what this is: ${name}`, confidence: 0.2, entity: { type: 'note', data: { title: name, body: text.slice(0, 600) } } });
    await get().update(d => {
      // A booking read in full (e.g. a ticket photo) goes straight to Travel, like a forwarded one.
      for (const p of items.filter(confirmedBooking)) { const c = commit(d, p); if (c) addUpdate(d, c, name); }
      d.pending.unshift(...items.filter(p => !confirmedBooking(p)));
    });
    return items.length;
  },

  async restoreIgnored(id) {
    await get().update(d => {
      const p = (d.ignored ?? []).find(x => x.id === id);
      if (!p) return;
      d.ignored = (d.ignored ?? []).filter(x => x.id !== id);
      d.pending.unshift(p);
      // Restoring means the sender isn't junk after all: stop ignoring it.
      const dom = senderDomain(p.source.sender);
      d.senders = d.senders.filter(s => !(s.sender === dom && s.decision === 'ignore'));
    });
  },

  async forgetSender(sender) {
    await get().update(d => {
      d.senders = d.senders.filter(s => s.sender !== sender);
      // Its parked items come back for review.
      const back = (d.ignored ?? []).filter(p => senderDomain(p.source.sender) === sender);
      d.ignored = (d.ignored ?? []).filter(p => !back.includes(p));
      d.pending.unshift(...back);
    });
  },

  async unlockPending(pendingId, password, remember) {
    const { dek, data } = get();
    const p = data.pending.find(x => x.id === pendingId);
    if (!dek || !p?.locked) return false;
    const bytes = await loadBlob(dek, p.locked.blobId);
    if (!bytes) { get().toast('The locked file is no longer on this phone — forward it again', 'err'); return false; }
    const profile = data.senders.find(s => s.sender === p.locked!.sender);
    const rule = p.locked.ruleJson ? JSON.parse(p.locked.ruleJson) : undefined;
    const tries = password.trim() ? [password.trim()] : [...ruleCandidates(rule, data.identity), ...(profile?.pdfPassword ? [profile.pdfPassword] : [])];
    let r = { ok: false, drafts: [] as PendingItem[] };
    for (const pw of tries.length ? tries : ['']) { r = await unlockPdf(bytes, pw, data.identity, p.source, profile?.section); if (r.ok) break; }
    if (!r.ok) return false;
    await get().update(d => {
      d.pending = d.pending.filter(x => x.id !== pendingId);
      if (remember && password.trim()) {
        const s = d.senders.find(x => x.sender === p.locked!.sender);
        if (s) s.pdfPassword = password.trim();
        else d.senders.push({ sender: p.locked!.sender, decision: 'track', pdfPassword: password.trim() });
      }
      if (profile?.decision === 'track') r.drafts.filter(x => !(x.missing?.length)).forEach(x => commit(d, x));
      d.pending.unshift(...r.drafts.filter(x => profile?.decision !== 'track' || x.missing?.length));
      d.log.unshift({ at: new Date().toISOString(), text: `Opened "${p.locked!.filename}"${remember ? ' — password remembered for this sender' : ''}`, kind: 'info' });
    });
    await deleteBlob(p.locked.blobId).catch(() => {});
    // Retry other locked files from the same sender with this password.
    for (const q of get().data.pending.filter(x => x.locked && x.locked.sender === p.locked!.sender && x.id !== pendingId)) {
      await get().unlockPending(q.id, password, false);
    }
    return true;
  },

  async moveItem(type, id, to) {
    const coll: Record<string, keyof VaultData> = { card: 'cards', bill: 'bills', subscription: 'subscriptions', trip: 'trips', note: 'notes', person: 'people', holding: 'holdings' };
    await get().update(d => {
      const list = d[coll[type]] as any[];
      const item = list.find(x => x.id === id);
      if (!item) return;
      (d as any)[coll[type]] = list.filter(x => x.id !== id);
      const conv = convertEntity(item, to);
      commit(d, { id: randomId(), source: item.source, section: to, summary: '', confidence: 1, entity: conv });
      const dom = senderDomain(item.source?.sender);
      if (item.source?.channel === 'email' && dom !== 'unknown') {
        const s = d.senders.find(x => x.sender === dom);
        if (s) s.section = to; else d.senders.push({ sender: dom, decision: 'track', section: to });
      }
    });
    get().toast('Moved. Future emails from this sender will go there too.');
  },

  async clearSample() {
    let n = 0;
    await get().update(d => {
      const isSample = (x: { source?: { sample?: boolean } }) => !!x.source?.sample;
      for (const k of ['cards', 'bills', 'subscriptions', 'holdings', 'trips', 'medicines', 'people', 'notes', 'pending', 'orders', 'deposits', 'loans', 'policies', 'ids', 'events', 'tickets'] as const) {
        const before = ((d[k] ?? []) as any[]).length;
        (d as any)[k] = ((d[k] ?? []) as any[]).filter(x => !isSample(x));
        n += before - (d[k] as any[]).length;
      }
      const sampleMb = d.mailboxes.filter(m => (m as any).sample);
      n += sampleMb.length;
      d.mailboxes = d.mailboxes.filter(m => !(m as any).sample);
      if (d.settings.demo) { d.history = []; d.senders = d.senders.filter(s => !(s as any).sample); d.log = []; d.updates = []; }
      // The sample profile (Aarav Kapoor) must not be used to open your real statements.
      if (d.identity.pan === 'ABCPK1234F' || d.identity.fullName === 'Aarav Kapoor') d.identity = { gender: undefined };
      d.settings.demo = false;
    });
    return n;
  },

  async refreshTicker(force) {
    const { data } = get();
    if (!data.settings.relayUrl || !data.settings.ticker?.on) return;
    // The relay refreshes every 30 minutes; ask again only when ours is older than that.
    if (!force && data.ticker?.at && Date.now() - new Date(data.ticker.at).getTime() < 30 * 60e3) return;
    try {
      const r = await fetch(`${data.settings.relayUrl.replace(/\/$/, '')}/v1/market/ticker`);
      if (!r.ok) return;
      const t = await r.json() as { at: string; items: TickerItem[] };
      if (t?.at && Array.isArray(t.items)) await get().update(d => { d.ticker = { at: t.at, items: t.items }; });
    } catch { /* offline — keep the last snapshot */ }
  },

  async refreshFx(force) {
    const { data } = get();
    if (!data.settings.relayUrl) return;
    if (!force && data.fx?.at && Date.now() - new Date(data.fx.at).getTime() < 12 * 3600e3) return;
    try {
      const r = await fetch(`${data.settings.relayUrl.replace(/\/$/, '')}/v1/market/fx`);
      if (!r.ok) return;
      const fx = fxFromRates(await r.json());
      await get().update(d => { d.fx = fx; });
    } catch { /* offline — keep previous/fallback rates */ }
  },

  async syncAll(silent) {
    const { data } = get();
    if (get().syncing) {
      const p = get().syncProgress;
      if (!silent) get().toast(p?.total ? `Already reading your mail: ${p.done} of ${p.total} done` : 'Already checking for new mail…');
      return;
    }
    lastSync = Date.now();
    if (!data.settings.relayUrl) {
      await get().update(healthCheck);
      if (!silent) get().toast(data.settings.demo ? 'Sample mode — connect a relay in Settings to fetch real mail' : 'No relay configured yet (Settings → Relay)', 'warn');
      return;
    }
    set({ syncing: true, syncProgress: undefined });
    const mine = session;
    let total = 0, failed = 0;
    const startedAt = new Date().toISOString();
    try {
      // List every inbox first (for the "x of y" count), then read mail ONE AT A TIME: each one is
      // saved and removed from the relay before the next, so a big first catch-up (100+ mails with
      // PDFs) shows progress and picks up where it left off if the app is closed half-way.
      const queues: { mb: Mailbox; ids: string[] }[] = [];
      for (const mb of data.mailboxes) {
        if (!mb.relayToken || !mb.privateKeyJwk || mb.status === 'revoked') continue;
        // Gmail connected with Google is read straight from Gmail; its relay inbox only gets mail someone
        // forwards there, so it is looked at hourly rather than every minute.
        if (mb.connected?.via === 'google' && Date.now() - (relayLook.get(mb.id) ?? 0) < 3600e3) continue;
        relayLook.set(mb.id, Date.now());
        queues.push({ mb, ids: await listInbox(data.settings.relayUrl, mb.alias, mb.relayToken) });
      }
      // Gmail read straight from Google on this phone (Continue with Google).
      const gq: { mb: Mailbox; ids: string[]; complete: boolean; startedAt: number; at: string; email: string; calendar: boolean }[] = [];
      for (const mb of data.mailboxes) {
        if (mb.connected?.via !== 'google' || !mb.relayToken || mb.status === 'revoked') continue;
        try {
          const pass = await googlePass(data.settings.relayUrl, mb.alias, mb.relayToken);
          const back = Math.floor(Date.now() / 1000) - BACKFILL_DAYS * 86400;
          const g0 = mb.gmail ?? { since: back, done: [] };
          // Searches changed since this inbox was last read: look over the start window once more, so mail
          // the old searches skipped is read now (mail already read is in `done` and skipped).
          const st = (g0.qv ?? 1) < QUERY_V ? { ...g0, since: Math.min(g0.since, back) } : g0;
          const startedAt = Math.floor(Date.now() / 1000);
          const { ids, complete } = await listNew(pass.access_token, st.since, new Set(st.done));
          diag(data.settings.relayUrl, mb.alias, mb.relayToken, 'listed', 200, ids.length, complete ? 'complete' : 'more');
          set({ mailChecked: Date.now() });
          gq.push({ mb, ids, complete, startedAt, at: pass.access_token, email: pass.email, calendar: pass.calendar });
          if (mb.connected.error) await get().update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m?.connected) m.connected.error = undefined; });
        } catch (e: any) {
          diag(data.settings.relayUrl, mb.alias, mb.relayToken, e?.step ?? (e?.revoked ? 'pass-revoked' : 'pass'), e?.status ?? 0, 0, String(e?.message ?? e).slice(0, 80));
          // Said on screen, not hidden: what stopped Gmail from being read.
          const msg = e?.revoked ? 'Gmail access was removed — connect again' : `Gmail couldn’t be read just now (${e?.message ?? 'no connection'}); Navras tries again in a minute`;
          await get().update(d => { const m = d.mailboxes.find(x => x.id === mb.id); if (m?.connected) m.connected.error = msg; });
        }
      }
      const all = queues.reduce((n, q) => n + q.ids.length, 0) + gq.reduce((n, q) => n + q.ids.length, 0);
      if (all) { set({ syncProgress: { done: 0, total: all } }); if (!silent && all > 3) get().toast(`Reading ${all} emails on this phone…`); }
      let waiting = 0;
      for (const q of gq) {
        const mbId = q.mb.id;
        const mark = (id: string) => get().update(d => { const m = d.mailboxes.find(x => x.id === mbId); if (m) { const g = m.gmail ?? { since: q.startedAt - BACKFILL_DAYS * 86400, done: [] }; m.gmail = { ...g, done: [...g.done, id].slice(-5000) }; } });
        let all_ok = true;
        for (const id of q.ids) {
          if (mine !== session) return;
          if (waiting) { all_ok = false; break; }          // engine at capacity: the rest waits; calendar still syncs
          try {
            const raw = await fetchRaw(q.at, id);
            if (raw) await get().ingestEmail(raw, mbId);
            if (mine !== session) return;
            await mark(id);
            total++;
          } catch (e: any) {
            if (e instanceof EngineBusy) { waiting = all - total - failed; all_ok = false; diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, 'engine-busy', 503, waiting); break; }
            failed++; all_ok = false;
            if (failed <= 3) diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, e?.step ?? 'read', e?.status ?? 0, failed, String(e?.message ?? e).slice(0, 80));
          }
          set({ syncProgress: { done: total + failed, total: all } });
        }
        if (q.ids.length) diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, 'done', 200, total, `failed ${failed}`);
        // Everything up to now is read: the next look starts from here.
        if (all_ok && q.complete) await get().update(d => { const m = d.mailboxes.find(x => x.id === mbId); if (m) m.gmail = { ...(m.gmail ?? { done: [] }), since: q.startedAt - 600, done: m.gmail?.done ?? [], qv: QUERY_V } as any; });
        // One-time re-reads (mail an older version filed wrongly, now read again): only mail not already
        // read is downloaded (its Message-ID is checked first).
        const re = get().data.recheck;
        if (re?.length && !waiting) {
          try {
            for (const r of re) for (const id of await listQuery(q.at, r.q, r.days)) {
              if (mine !== session) return;
              const mid = await messageIdOf(q.at, id);
              const seenIds = new Set(get().data.seenMessageIds);
              if (mid && (seenIds.has(mid) || seenIds.has(mid.replace(/^<|>$/g, '')) || seenIds.has(`<${mid.replace(/^<|>$/g, '')}>`))) continue;
              const raw = await fetchRaw(q.at, id);
              if (raw) { await get().ingestEmail(raw, mbId); total++; }
            }
            await get().update(d => { d.recheck = undefined; });
          } catch (e: any) {
            if (e instanceof EngineBusy) waiting = Math.max(waiting, 1);
            diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, 'recheck', e?.status ?? 0, 0, String(e?.message ?? e).slice(0, 80));
          }
        }
        // Calendar: the next months, every 15 minutes (only a change is read again).
        const g = get().data.mailboxes.find(x => x.id === mbId)?.gmail;
        if (q.calendar && (!g?.calAt || Date.now() - g.calAt > 15 * 60e3)) {
          try {
            const cal = await calendarRaw(q.at, q.email, q.mb.alias);
            if (cal.hash !== g?.calHash) await get().ingestEmail(cal.raw, mbId);
            diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, 'calendar', 200, cal.events, `${cal.calendars} calendars${cal.hash === g?.calHash ? ' unchanged' : ''}`);
            await get().update(d => { const m = d.mailboxes.find(x => x.id === mbId); if (m) m.gmail = { ...(m.gmail ?? { since: q.startedAt, done: [] }), calHash: cal.hash, calAt: Date.now() }; });
          } catch (e: any) { diag(data.settings.relayUrl, q.mb.alias, q.mb.relayToken!, e?.step ?? 'calendar', e?.status ?? 0, 0, String(e?.message ?? e).slice(0, 80)); }
        }
      }
      outer: for (const { mb, ids } of queues) {
        if (waiting) break;
        for (const id of ids) {
          if (mine !== session) return;       // locked meanwhile: the rest is read after unlock
          try {
            const raw = await fetchItem(data.settings.relayUrl, mb.alias, mb.relayToken!, mb.privateKeyJwk!, id);
            if (raw) await get().ingestEmail(raw, mb.id);
            if (mine !== session) return;     // not saved, so not removed from the relay either
            await ackItem(data.settings.relayUrl, mb.alias, mb.relayToken!, id);
            total++;
          } catch (e: any) {
            // The engine is at capacity or the phone went offline: everything waits on the relay (nothing is
            // read the basic way, nothing goes to Review) and is read on a later check.
            if (e instanceof EngineBusy) { waiting = all - total - failed; break outer; }
            // One unreadable mail must not hold up the rest; it stays on the relay for the next check.
            failed++;
            await get().update(d => { d.log.unshift({ at: new Date().toISOString(), text: `A forwarded email couldn’t be read (${e?.message ?? e}); it will be tried again`, kind: 'error' }); d.log = d.log.slice(0, 200); });
          }
          set({ syncProgress: { done: total + failed, total: all } });
        }
      }
      if (mine !== session) return;
      set({ mailWaiting: waiting || undefined });
      if (waiting && !silent) get().toast(`${waiting} email${waiting > 1 ? 's are' : ' is'} waiting to be read — Navras will read ${waiting > 1 ? 'them' : 'it'} shortly`, 'warn');
      if (failed && !silent) get().toast(`${failed} email${failed > 1 ? 's' : ''} couldn’t be read; Navras will try again`, 'warn');
      await get().update(d => {
        healthCheck(d);
        for (const m of d.mailboxes) { const st = lastStats[m.alias]; if (st) m.relay = { received: st.received ?? 0, last: st.last, rejected: st.rejected, reason: st.reason, checkedAt: new Date().toISOString() }; }
      });
      ensureEraseKeys(get().data).catch(() => {});      // a newly added inbox or reminder registration
      const fresh = (get().data.updates ?? []).filter(u => !u.seen && u.at >= startedAt);
      if (fresh.length) get().toast(fresh.length === 1 ? `Update: ${fresh[0].title}` : `${fresh.length} updates: ${fresh[0].title} and more`, 'ok');
      if (get().data.settings.newMailAlerts !== false) notifyUpdates(fresh).catch(() => {});
      else if (total || !silent) get().toast(total ? `${total} new email${total > 1 ? 's' : ''} processed: nothing new to show` : 'All mailboxes up to date');
    } catch (e: any) {
      if (!silent) get().toast(`Sync failed: ${e.message}`, 'err');
      const gm = data.mailboxes.find(m => m.connected?.via === 'google' && m.relayToken);
      if (gm && data.settings.relayUrl) diag(data.settings.relayUrl, gm.alias, gm.relayToken!, 'sync-crash', 0, 0, String(e?.message ?? e).slice(0, 80));
    } finally {
      set({ syncing: false, syncProgress: undefined });
    }
  },

  async enableAlerts() {
    const { data } = get();
    if (!data.settings.relayUrl) return 'Reminders aren’t available right now';
    try {
      const { enablePush, syncPushSchedule } = await import('./push');
      const r = await enablePush(data.settings.relayUrl);
      await get().update(d => { d.push = { deviceId: r.deviceId, token: r.token, endpoint: r.endpoint, enabled: true }; d.settings.remindersOff = undefined; });
      const n = await syncPushSchedule(get().data, [], true);
      await get().update(d => { if (d.push) { d.push.lastSync = new Date().toISOString(); d.push.checkedAt = new Date().toISOString(); } });
      set({ needsAlertPermission: false });
      return `Reminders on: ${n} scheduled for the next 2 weeks`;
    } catch (e: any) { return e?.message ?? String(e); }
  },

  async repairPush(force) {
    const { data } = get();
    // Reminders are always on unless the person turned them off: a phone that isn't registered (a new
    // setup, an erase, a new phone) registers itself — silently when notifications are already allowed,
    // otherwise Today asks once with a one-tap card.
    if (!data.push?.enabled) {
      if (data.settings.remindersOff || data.settings.demo || !data.settings.relayUrl) return;
      const { pushSupported } = await import('./push');
      if (!pushSupported()) return;
      if (Notification.permission === 'granted') return get().enableAlerts();
      set({ needsAlertPermission: Notification.permission === 'default' });
      return;
    }
    if (!force && data.push.checkedAt && Date.now() - Date.parse(data.push.checkedAt) < 6 * 3600e3) return;
    try {
      const { checkAndRepairPush } = await import('./push');
      const r = await checkAndRepairPush(data, async p => { await get().update(d => { d.push = { ...p }; }); });
      await get().update(d => {
        if (!d.push) return;
        d.push.checkedAt = new Date().toISOString();
        d.push.pending = r.health?.pending;
        d.push.lastSent = r.health?.lastSent;
        d.push.note = r.repaired;
        if (r.repaired) d.push.lastSync = new Date().toISOString();
      });
      return r.repaired;
    } catch (e: any) {
      await get().update(d => { if (d.push) { d.push.checkedAt = new Date().toISOString(); d.push.note = `Check failed: ${e?.message ?? e}`; } });
      return `Check failed: ${e?.message ?? e}`;
    }
  },

  /** Trips keep their ticket PDFs (encrypted). When the ticket reader improves, read them again
   *  on this phone so older trips get every detail (per-flight PNR, baggage, e-tickets). */
  async rereadTickets() {
    const dek = get().dek;
    if (!dek) return;
    // Entry codes from older versions (pictures cut from the page): made real, or removed.
    {
      const { repairCodes } = await import('./coderepair');
      const save = blobSaver(dek)!;
      for (const t of [...(get().data.tickets ?? []), ...get().data.trips]) {
        const fixed = await repairCodes(t as any, dek, save).catch(() => undefined);
        if (!fixed) continue;
        await get().update(d => {
          const x: any = (d.tickets ?? []).find(k => k.id === t.id) ?? d.trips.find(k => k.id === t.id);
          if (!x) return;
          x.codes = fixed.codes.length ? fixed.codes : undefined;
          if ('qr' in x || (d.tickets ?? []).includes(x)) x.qr = fixed.qr ? { blobId: fixed.qr.blobId, name: fixed.qr.name, mime: fixed.qr.mime } : undefined;
        });
      }
    }
    const { extractPdfText } = await import('./ingest/pdf');
    const { normalizeGlyphs } = await import('./ingest/extract');
    // Policies saved by an older reader are checked again against their own schedule: the issuing insurer
    // (not one named in a previous-policy table) and the cover from the Sum Insured column (not a
    // benefit's limit) replace what was read before; gaps are filled; nothing else is touched.
    {
      const { readPolicyChecked, POLICY_V, printedAsFigure } = await import('./ingest/policy');
      const { reviewReading, implausible } = await import('./ingest/review');
      const todo = (get().data.policies ?? []).filter(p => (p.readV ?? 0) < POLICY_V && p.file && /pdf/i.test(p.file.mime));
      for (const [i, p] of todo.entries()) {
        set({ work: { label: `Checking saved policies · ${i + 1} of ${todo.length}`, done: i, total: todo.length, detail: p.insurer } });
        let text = '', cells: import('./ingest/pdf').PdfCell[] | undefined;
        try { const bytes = await loadBlob(dek, p.file!.blobId); const pdf = bytes ? await extractPdfText(bytes, get().data.identity) : undefined; if (pdf && !pdf.locked) { text = normalizeGlyphs(pdf.text); cells = pdf.cells; } } catch { /* missing file */ }
        if (!text) { await get().update(d => { const x = (d.policies ?? []).find(y => y.id === p.id); if (x) x.readV = POLICY_V; }); continue; }
        // The schedule read again, then checked like a new one (a learned format, else the engine's review).
        const fix = readPolicyChecked(text, cells);
        const draft: Record<string, any> = { ...p };
        // A saved value is replaced only when it is missing or plainly wrong: a cover that is impossible
        // for its premium, or a "figure" that only exists inside a code (a passport number); an insurer
        // the document doesn't name. A sensible saved value is never overwritten by a re-read.
        const words = (v: string) => v.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3);
        const wrong = {
          insurer: !p.insurer || !words(p.insurer).every(w => text.toLowerCase().includes(w)),
          sumInsured: p.sumInsured == null || !printedAsFigure(text, p.sumInsured) || implausible('policy', p as any).includes('sumInsured')
        };
        for (const k of fix.sure) if (fix.policy[k] != null && wrong[k]) draft[k] = fix.policy[k];
        if (fix.sure.includes('sumInsured') && (wrong.sumInsured || draft.sumInsured === fix.policy.sumInsured)) draft.sumInsuredCurrency = fix.policy.sumInsuredCurrency;
        for (const [k, v] of Object.entries(fix.policy)) if (draft[k] == null && v != null) draft[k] = v;
        if (!p.currency && fix.policy.currency) draft.currency = fix.policy.currency;
        // Re-read on the phone only: learned formats pre-fill Review, they never overwrite what is saved.
        const rv = await reviewReading('policy', draft, text, cells, undefined);
        // Engine unreachable: what the reader found is applied now; the review is tried again next time.
        const reviewed = true;   // policies are re-read on the phone only (no engine): done in one go
        const n = rv.data;
        await get().update(d => {
          const x = (d.policies ?? []).find(y => y.id === p.id);
          if (!x) return;
          if (reviewed) x.readV = POLICY_V;
          const was = { insurer: x.insurer, sumInsured: x.sumInsured, currency: x.currency, insured: x.insured };
          for (const k of ['insurer', 'kind', 'policyNo', 'insured', 'sumInsured', 'sumInsuredCurrency', 'premium', 'currency', 'start', 'renewal', 'nominee', 'agent'] as const) if (n[k] !== undefined || k === 'sumInsuredCurrency') (x as any)[k] = n[k] ?? (k === 'sumInsuredCurrency' ? undefined : (x as any)[k]);
          if (typeof n.insured !== 'string' && was.insured && /details|persons?\b|^s\s|herein|owner of/i.test(was.insured)) x.insured = undefined;
          for (const e of n.extra ?? []) if (!(x.extra ?? []).some(y => y.label.toLowerCase() === e.label.toLowerCase())) (x.extra ??= []).push(e);
          const diffs = [was.insurer !== x.insurer ? `insurer was ${was.insurer}` : '', was.sumInsured !== x.sumInsured ? `cover was ${was.sumInsured?.toLocaleString('en-IN') ?? 'blank'}` : '', (was.currency ?? 'INR') !== (x.currency ?? 'INR') ? `currency was ${was.currency ?? 'INR'}` : '', was.insured !== x.insured ? 'holder corrected' : ''].filter(Boolean);
          if (diffs.length) (d.updates ??= []).unshift({ id: randomId(), at: new Date().toISOString(), kind: 'changed', route: 'notes', itemId: x.id, title: `Policy corrected: ${x.insurer}`, detail: diffs.join(' · '), tab: ['navras.notesTab', 'insurance'] });
        });
      }
    }
    set({ work: undefined });
    for (const t of get().data.trips) {
      if (t.mode === 'train') {
        if ((t.parsedV ?? 0) >= TRAIN_V || !t.sourceText) continue;
        const n = parseTrainTicket(t.sourceText);
        await get().update(d => { const tr = d.trips.find(x => x.id === t.id); if (!tr) return; tr.parsedV = TRAIN_V; if (n) Object.assign(tr, { legs: n.legs, passengers: n.passengers, title: n.title, carrier: n.carrier, number: n.number, start: n.start, end: n.end, amount: tr.amount ?? n.amount }); });
        continue;
      }
      if ((t.parsedV ?? 0) >= PARSER_V || t.mode !== 'flight' || !(t.sourceText || t.files?.some(f => /pdf/i.test(f.mime)))) continue;
      // The text it was read from (email body + tickets), plus any ticket PDF saved with it.
      const texts: string[] = t.sourceText ? t.sourceText.split('\n\f\n') : [];
      for (const f of (t.files ?? []).filter(f => /pdf/i.test(f.mime))) {
        try { const bytes = await loadBlob(dek, f.blobId); if (!bytes) continue; const pdf = await extractPdfText(bytes, get().data.identity); if (!pdf.locked) texts.push(normalizeGlyphs(pdf.text)); } catch { /* missing blob */ }
      }
      const b = texts.length ? parseFlightBooking(texts) : null;
      await get().update(d => {
        const tr = d.trips.find(x => x.id === t.id);
        if (!tr) return;
        tr.parsedV = PARSER_V;
        if (!b) return;
        const n = bookingToTrip(b, bookedVia(texts.join('\n')) ?? tr.provider ?? '');
        const old = tr.legs ?? [];
        n.legs!.forEach(l => { const o = old.find(x => x.number === l.number && x.depart.slice(0, 10) === l.depart.slice(0, 10)); if (o?.cancelled) l.cancelled = true; if (o?.seat && !l.seat) l.seat = o.seat; });
        Object.assign(tr, { title: n.title, from: n.from, to: n.to, start: n.start, end: n.end, carrier: n.carrier, number: n.number, legs: n.legs, pnr: n.pnr ?? tr.pnr, bookingNo: n.bookingNo ?? tr.bookingNo, baggage: n.baggage, provider: n.provider || tr.provider, amount: tr.amount ?? n.amount, currency: tr.currency ?? n.currency });
        if (n.passengers?.length) tr.passengers = n.passengers.map(p => ({ ...p, seat: p.seat ?? tr.passengers?.find(x => x.name === p.name)?.seat }));
      });
    }
  },

  async updateTripFromFile(tripId, file) {
    const d = get().data;
    const r = await ingestFile({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) }, { channel: 'share', identity: d.identity, senders: [], seen: new Set(), saveBlob: blobSaver(get().dek) });
    const draft = [...r.autoCommit, ...r.items].find(p => p.entity.type === 'trip' && p.entity.data.legs?.length);
    if (!draft) return false;
    await get().update(v => {
      const tr = v.trips.find(x => x.id === tripId);
      if (!tr) return;
      const notes = mergeTrip(tr, draft.entity.data, new Date().toISOString());
      // This file is the ticket for this trip: its references and baggage are the truth.
      tr.pnr = draft.entity.data.pnr ?? tr.pnr;
      if (draft.entity.data.bookingNo) tr.bookingNo = draft.entity.data.bookingNo;
      addUpdate(v, { kind: 'changed', route: 'travel', itemId: tr.id, title: `Trip updated from ticket: ${tr.title}`, detail: notes.slice(0, 2).join(' · ') || undefined }, file.name);
    });
    return true;
  },

  async dailyPrices() {
    const { data } = get();
    if (!data.holdings.length || !data.settings.relayUrl || pricesBusy) return;
    const p = data.prices, day = marketDay();
    // Once per market day. Fund NAVs come out late at night, so if the last run got stocks
    // but not that day's NAVs (or vice versa) try again — at most every 3 hours.
    const lagging = p && ((p.nav && p.nav < p.day) || (p.eq && p.eq < p.day)) && Date.now() - Date.parse(p.at) > 3 * 3600e3;
    if (p?.day === day && !lagging) return;
    pricesBusy = true;
    try { await get().refreshPrices(true); } finally { pricesBusy = false; }
  },

  async refreshPrices(silent) {
    const { data } = get();
    if (!data.settings.relayUrl) { if (!silent) get().toast('Prices come from the relay’s public price files — add a relay URL in Settings', 'warn'); return; }
    let mf = 0, eq = 0;
    const errors: string[] = [];
    let holdings = data.holdings;
    try { const [navs, prev] = await Promise.all([fetchNavs(data.settings.relayUrl), fetchPrevNavs(data.settings.relayUrl)]); const r = revalue(holdings, navs, prev); holdings = r.holdings; mf = r.updated; } catch (e: any) { errors.push(e.message); }
    try { const r = revalueEquity(holdings, await fetchEquity(data.settings.relayUrl)); holdings = r.holdings; eq = r.updated; } catch (e: any) { errors.push(e.message); }
    await get().update(d => {
      // Holdings may have changed while prices were downloading: apply prices by id.
      const byId = new Map(holdings.map(x => [x.id, x]));
      d.holdings = d.holdings.map(x => { const n = byId.get(x.id); return n ? { ...x, price: n.price, pricedAt: n.pricedAt, priceSrc: n.priceSrc, prevPrice: n.prevPrice, prevPricedAt: n.prevPricedAt, schemeCode: n.schemeCode, symbol: n.symbol } : x; });
      const latest = (pred: (x: Holding) => boolean) => d.holdings.filter(pred).map(x => isoDay(x.pricedAt) ?? '').sort().pop() || undefined;
      if (!errors.length || mf + eq) d.prices = { day: marketDay(), at: new Date().toISOString(), nav: latest(x => x.assetClass === 'mutual_fund'), eq: latest(x => x.assetClass !== 'mutual_fund' && !!x.isin) };
      recordHistory(d);
    });
    await get().refreshFx(true);
    if (silent) return;
    if (mf + eq) get().toast(`Updated ${mf} fund${mf === 1 ? '' : 's'} and ${eq} stock/ETF/SGB price${eq === 1 ? '' : 's'}`);
    else get().toast(errors[0] ?? 'No holdings matched today’s price files (they need an ISIN)', errors.length ? 'err' : 'warn');
  }
}));
