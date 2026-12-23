import { planCycle, addCycle, isPersonalMailDomain } from './ingest/extract';
import { senderCurrency } from './money';
import { nextOccurrence } from './repeat';
import { repairDuplicates } from './holdings';
// Encrypted persistence. The vault is a single AES-GCM sealed JSON document in IndexedDB.
// Passcode-derived key wraps a random data key; nothing is ever stored in plaintext.

import { get, set, del, keys } from 'idb-keyval';
import { createVaultKey, unlockVaultKey, rewrapVaultKey, sealJson, openJson, type VaultEnvelope } from './crypto';
import type { VaultData } from './types';
import { merge3 } from './merge';

const KEY = 'navras.vault.v1';

export function emptyVault(demo = false): VaultData {
  return {
    version: 1, mailboxes: [], cards: [], bills: [], subscriptions: [], holdings: [], trips: [],
    medicines: [], people: [], notes: [], senders: [], pending: [], seenMessageIds: [],
    identity: {},
    settings: { relayDomain: import.meta.env?.VITE_MAIL_DOMAIN || 'in.navras.app', relayUrl: import.meta.env?.VITE_RELAY_URL || '', morningBriefTime: '07:30', currency: 'INR', demo },
    log: [],
    history: []
  };
}

export async function vaultExists(): Promise<boolean> {
  return !!(await get(KEY));
}

export async function createVault(passcode: string, data: VaultData): Promise<CryptoKey> {
  const { dek, header } = await createVaultKey(passcode);
  const sealed = await sealJson(dek, data);
  const old = (await get(KEY)) as (VaultEnvelope & { items?: number; rev?: number }) | undefined;
  if (old?.ct) await keepRestorePoint(old, 'replaced').catch(() => {});   // never replace a vault without keeping it
  const rev = (old?.rev ?? 0) + 1;
  await set(KEY, { ...header, ...sealed, items: itemCount(data), rev });
  mine = { rev, json: JSON.stringify(data), key: header.wrappedDek };
  return dek;
}

export async function unlockVault(passcode: string): Promise<{ dek: CryptoKey; data: VaultData }> {
  const env = (await get(KEY)) as VaultEnvelope | undefined;
  if (!env) throw new Error('No vault');
  const dek = await unlockVaultKey(passcode, env); // throws on wrong passcode (GCM auth failure)
  const data = await openJson<VaultData>(dek, env.iv, env.ct);
  const v = normalise(data);
  // A one-time repair changed something: the copy from before it is kept as a restore point.
  if ((v.migrations ?? []).length !== (data.migrations ?? []).length && (data.migrations ?? []).length) await keepRestorePoint(env, 'replaced').catch(() => {});
  remember(env, v);
  return { dek, data: v };
}

/** Same as unlockVault, with the data key kept from a moment ago (see grace below). */
export async function openVaultWithKey(dek: CryptoKey): Promise<VaultData> {
  const env = (await get(KEY)) as VaultEnvelope | undefined;
  if (!env) throw new Error('No vault');
  const v = normalise(await openJson<VaultData>(dek, env.iv, env.ct));
  remember(env, v);
  return v;
}

/** Fill defaults and run one-time data repairs (each runs once per vault). */
export function normalise(data: VaultData): VaultData {
  const defaults = emptyVault().settings;
  // A relay URL baked into this build fills in for vaults created before it existed.
  const v: VaultData = { ...emptyVault(), ...data, settings: { ...defaults, ...data.settings, relayUrl: data.settings?.relayUrl || defaults.relayUrl } };
  const done = new Set(v.migrations ?? []);
  if (!done.has('bill-paid-2026-12')) {
    // Older builds read "last payment received" on a new statement as "this bill is paid".
    const today = new Date().toISOString().slice(0, 10);
    for (const b of v.bills) if (b.paid && b.source?.channel === 'email' && b.dueDate && b.dueDate >= today && !b.paidBy) b.paid = false;
    done.add('bill-paid-2026-12');
  }
  if (!done.has('repeat-done-2026-12')) {
    // "Mark done" on a repeating reminder used to end the whole series (e.g. monthly rent never came
    // back). It now completes one occurrence; bring such series back from their next date.
    const today = new Date().toISOString().slice(0, 10);
    for (const n of v.notes) if (n.done && n.remindAt && n.repeat && n.repeat !== 'none' && (!n.until || n.until >= today)) {
      const nx = nextOccurrence(n.remindAt.slice(0, 10), n.repeat, today, n.until);
      if (nx) { n.remindAt = nx + n.remindAt.slice(10); n.done = false; }
    }
    done.add('repeat-done-2026-12');
  }
  if (!done.has('event-trips-2026-12')) {
    // Cinema and event bookings read as trips by older versions ("Fly Star Cinemas") become tickets.
    const EVENTY = /cinema|movie|platinumlist|ticketmaster|bookmyshow|vox\b|coca-?cola arena|etihad arena|dubai opera|concert|stadium/i;
    const moved = v.trips.filter(t => t.source?.channel === 'email' && !t.legs?.length && EVENTY.test(`${t.title} ${t.carrier ?? ''} ${t.provider ?? ''} ${t.source?.sender ?? ''}`));
    if (moved.length) {
      v.tickets ??= [];
      for (const t of moved) {
        if (v.tickets.some(k => k.title === t.title && k.start?.slice(0, 10) === t.start?.slice(0, 10))) continue;
        v.tickets.push({ id: t.id, createdAt: t.createdAt, source: t.source, kind: /cinema|movie|vox/i.test(`${t.title} ${t.carrier} ${t.source?.sender}`) ? 'movie' : 'other', title: t.title, provider: t.carrier ?? t.provider, start: t.start, ref: t.bookingNo, files: t.files, amount: t.amount, currency: t.currency });
      }
      v.trips = v.trips.filter(t => !moved.includes(t));
    }
    done.add('event-trips-2026-12');
  }
  if (!done.has('empty-trips-2026-12')) {
    // Older builds made a travel card from emails with nothing usable in them (no route, flight,
    // reference or ticket). Those cards are removed; trips you added yourself are never touched.
    v.trips = v.trips.filter(t => !(t.source?.channel === 'email' && !t.legs?.length && !(t.from && t.to) && !t.pnr && !t.number && !t.bookingNo && !t.files?.length));
    done.add('empty-trips-2026-12');
  }
  if (!done.has('sender-currency-2026-12')) {
    // Statements with bare numbers used to default to rupees even from UAE senders (Mawarid showed ₹).
    const fix = (x: { currency?: string; source?: { sender?: string } }) => { const c = senderCurrency(x.source?.sender); if (c && c !== 'INR' && (!x.currency || x.currency === 'INR')) x.currency = c; };
    v.cards.forEach(fix); v.bills.forEach(fix); v.subscriptions.forEach(fix); (v.orders ?? []).forEach(fix);
    done.add('sender-currency-2026-12');
  }
  if (!done.has('tickets-from-orders-2026-12')) {
    // Cinema and event bookings used to be filed as shopping orders. They become tickets; their emails
    // are forgotten as "already read" so the next collection reads them again with date, venue and QR.
    const TICKETY = /cinema|movie|platinumlist|ticketmaster|bookmyshow|vox\b|reel\s*cinemas|novo\s*cinemas|roxy|coca-?cola arena|dubai opera|etihad arena|\bticket(s)?\b/i;
    const moved = (v.orders ?? []).filter(o => TICKETY.test(`${o.merchant} ${o.items}`) && !/order(ed)?\s+(?:a\s+)?(?:book|shirt|phone)/i.test(o.items));
    if (moved.length) {
      v.tickets ??= [];
      const forget = new Set<string>();
      for (const o of moved) {
        const subj = (o.source?.subject ?? '').replace(/^(?:fwd?|re):\s*/i, '').replace(/booking confirmed:?|purchase confirmation|get ready for|order\s*#?\s*\d+/gi, ' ')
          .replace(/[\s\-–!:]+$/, '').replace(/\s+in\s+[A-Z][a-z]+$/, '').replace(/[\s\-–!:]+$/, '').replace(/\s+/g, ' ').trim();
        const qty = Number(o.items.match(/(\d+)\s*(?:x\s*)?[\w\s]*tickets?/i)?.[1]) || undefined;
        const title = /\btickets?\b/i.test(o.items) && subj.length > 3 ? subj : o.items.replace(/,?\s*\d+\s*tickets?.*$/i, '').trim() || o.items;
        v.tickets.push({ id: o.id, createdAt: o.createdAt, source: o.source, kind: /cinema|movie|vox|reel|novo|roxy/i.test(o.merchant) ? 'movie' : 'other', title, provider: o.merchant, ref: o.orderId, quantity: qty, amount: o.amount, currency: o.currency });
        if (o.source?.messageId) forget.add(o.source.messageId);
      }
      v.orders = (v.orders ?? []).filter(o => !moved.includes(o));
      v.seenMessageIds = v.seenMessageIds.filter(id => !forget.has(id));
      if (forget.size) v.recollect = Math.max(v.recollect ?? 0, 31);
    }
    done.add('tickets-from-orders-2026-12');
  }
  if (!done.has('plan-cycle-2026-12')) {
    // "Custom 12-month plan" read as monthly (price ×12 a year): the plan's stated length wins.
    for (const sub of v.subscriptions) {
      const sold = planCycle(sub.plan ?? '');
      if (!sold || sold === sub.cycle) continue;
      sub.cycle = sold;
      if (sub.validEstimated && sub.lastCharged) { sub.validTill = addCycle(sub.lastCharged, sold); if (sub.autoRenew !== false) sub.renewsOn = sub.validTill; }
    }
    done.add('plan-cycle-2026-12');
  }
  if (!done.has('reread-unknown-2026-12')) {
    // "Couldn't tell what this is" items from an inbox Navras collects itself (Continue with Google)
    // are read again by the new readers (fund transactions, tickets…) on the next collection.
    const google = new Set(v.mailboxes.filter(m => m.connected?.via === 'google').map(m => m.id));
    const again = v.pending.filter(p => !p.locked && p.entity.type === 'note' && /^Couldn’t tell what this is/.test(p.summary) && google.has(p.source.mailboxId ?? ''));
    if (again.length) {
      const forget = new Set(again.map(p => p.source.messageId).filter(Boolean) as string[]);
      v.pending = v.pending.filter(p => !again.includes(p));
      v.seenMessageIds = v.seenMessageIds.filter(id => !forget.has(id));
      if (forget.size) v.recollect = Math.max(v.recollect ?? 0, 31);
    }
    done.add('reread-unknown-2026-12');
  }
  if (!done.has('ticket-placeholders-2026-12')) {
    // A ticket named only after the cinema/organiser (moved from an old "trip") carries nothing: removed.
    // Its email is forgotten as "read" so the reader can build the real ticket from it.
    const norm = (s?: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const junk = (v.tickets ?? []).filter(k => !k.ref && !k.qr && !k.files?.length && (norm(k.title) === norm(k.provider) || /^(star\s*cinemas?|vox(\s*cinemas)?|reel\s*cinemas|novo\s*cinemas|platinumlist|cinema)$/i.test(k.title.trim())));
    if (junk.length) {
      const forget = new Set(junk.map(k => k.source?.messageId).filter(Boolean) as string[]);
      v.tickets = (v.tickets ?? []).filter(k => !junk.includes(k));
      v.seenMessageIds = v.seenMessageIds.filter(id => !forget.has(id));
      if (forget.size) v.recollect = Math.max(v.recollect ?? 0, 31);
    }
    done.add('ticket-placeholders-2026-12');
  }
  if (!done.has('holding-dupes-2026-12')) {
    // Fund confirmations read twice (re-collection, two mailboxes) were counted twice: removed and the
    // units/cost they added taken back out.
    for (const h of v.holdings ?? []) repairDuplicates(h);
    done.add('holding-dupes-2026-12');
  }
  if (!done.has('streamline-2026-12')) {
    // 1. Items put back by the recovery tools (old reminders, leftover files) are removed: only your own
    //    backups restore data. 2. Review had filled up with mail the basic reader sorted while the engine
    //    was at capacity: that mail is forgotten as "read" and the last 7 days are collected again for
    //    the engine (documents waiting for a password stay).
    const RECOVERED = /^Recovered from (your reminders|this phone)$/;
    for (const k of ['cards', 'bills', 'subscriptions', 'holdings', 'trips', 'medicines', 'people', 'notes', 'orders', 'tickets', 'ids', 'policies', 'deposits', 'loans'] as const)
      (v as any)[k] = (((v as any)[k] ?? []) as any[]).filter(x => !RECOVERED.test(x?.source?.sender ?? ''));
    const redo = v.pending.filter(p => !p.locked && p.source.channel === 'email');
    if (redo.length) {
      const forget = new Set(redo.map(p => p.source.messageId).filter(Boolean) as string[]);
      v.pending = v.pending.filter(p => !redo.includes(p));
      v.seenMessageIds = v.seenMessageIds.filter(id => !forget.has(id));
      v.recollect = 7;
    }
    done.add('streamline-2026-12');
  }
  if (!done.has('quality-2026-12-17')) {
    // Readings the stricter rules no longer accept: a "ticket" with nothing a ticket carries (no QR,
    // ticket PDF, seats, reference or amount), notes made from company mail, and paid receipts that
    // were filed as open bills (a receipt for a renewing plan becomes a subscription).
    v.tickets = (v.tickets ?? []).filter(k => k.qr || k.files?.some(f => !/invoice|receipt|tax|bill/i.test(f.name)) || k.seats || (k.ref && /\d/.test(k.ref)) || (k.amount ?? 0) > 0 || k.kind === 'movie' || !!k.venue || k.source?.channel !== 'email');
    const company = (x: { source?: { channel?: string; sender?: string } }) => x.source?.channel === 'email' && !isPersonalMailDomain(((x.source.sender ?? '').match(/<([^>]+)>/)?.[1] ?? x.source.sender ?? '').split('@').pop()?.toLowerCase() ?? '');
    v.notes = v.notes.filter(n => !(company(n) && !n.remindAt && !n.pinned));
    for (const b of [...v.bills]) {
      if (b.dueDate || b.source?.channel !== 'email' || !/receipt|paid|payment (received|successful)/i.test(b.source?.subject ?? '')) continue;
      if (b.recurring && b.recurring !== 'none' && ['monthly', 'quarterly', 'yearly', 'weekly'].includes(b.recurring)) {
        const on = (b.source?.receivedAt ?? b.createdAt ?? '').slice(0, 10);
        const till = on ? addCycle(on, b.recurring) : undefined;
        v.subscriptions.push({ id: b.id, createdAt: b.createdAt, source: b.source, merchant: b.payee, amount: b.amount, currency: b.currency, cycle: b.recurring as any, lastCharged: on || undefined, validTill: till, renewsOn: till, validEstimated: true, active: true } as any);
        v.bills = v.bills.filter(x => x !== b);
      } else b.paid = true;
    }
    done.add('quality-2026-12-17');
  }
  if (!done.has('sender-currency-2026-12-17')) {
    // The same repair again: the PDF layout reader itself still stamped bare figures as rupees, so new
    // statements came in as ₹ after the first repair. That reader is fixed; this mends what it saved.
    const fix = (x: { currency?: string; source?: { sender?: string } }) => { const c = senderCurrency(x.source?.sender); if (c && c !== 'INR' && (!x.currency || x.currency === 'INR')) x.currency = c; };
    v.cards.forEach(fix); v.bills.forEach(fix); v.subscriptions.forEach(fix); (v.orders ?? []).forEach(fix);
    for (const c of v.cards) if (c.institution === 'Mawarid Card Statement') c.institution = 'Mawarid Finance';
    done.add('sender-currency-2026-12-17');
  }
  if (!done.has('event-trips-to-tickets-2026-12-17')) {
    // Events used to be added as "trips" (with a PNR box). They belong under Events with the tickets.
    const ev = v.trips.filter(t => t.mode === 'event');
    if (ev.length) {
      v.tickets = [...(v.tickets ?? []), ...ev.map(t => ({ id: t.id, createdAt: t.createdAt, source: t.source, kind: 'other' as const, title: t.title, start: t.start ? String(t.start).slice(0, 16) : undefined, venue: t.to || undefined, ref: t.pnr || t.bookingNo || undefined, files: t.files, amount: t.amount, currency: t.currency }))];
      v.trips = v.trips.filter(t => t.mode !== 'event');
    }
    done.add('event-trips-to-tickets-2026-12-17');
  }
  if (!done.has('insurance-to-policies-2026-12-23')) {
    // Insurance mails used to become "paid bills" (in ₹ and again in US$ from the cover, once per mail),
    // and the policies never reached the Insurance tab. Those bills are removed and their mails read
    // again with the insurance reader (policies, with their schedule PDFs).
    const wrong = v.bills.filter(b => b.source?.channel === 'email' && (b.category === 'insurance' || /insur|assur|policybazaar|ergo\b/i.test(`${b.payee} ${b.source?.subject ?? ''}`)) && (b.paid || !b.dueDate));
    if (wrong.length) {
      const ids = new Set(wrong.map(b => b.source?.messageId).filter(Boolean) as string[]);
      v.bills = v.bills.filter(b => !wrong.includes(b));
      v.seenMessageIds = v.seenMessageIds.filter(id => !ids.has(id));
      v.recheck = [...(v.recheck ?? []), { q: '(insurance OR premium OR "sum insured" OR "policy issued")', days: 45 }];
    }
    done.add('insurance-to-policies-2026-12-23');
  }
  // Dates must be text (an item with a number or object for a date broke whole screens).
  for (const t of v.trips) {
    if (t.start != null && typeof t.start !== 'string') delete (t as any).start;
    if (t.end != null && typeof t.end !== 'string') delete (t as any).end;
    if (t.legs) t.legs = t.legs.filter(l => l && typeof l === 'object').map(l => (l.depart != null && typeof l.depart !== 'string' ? { ...l, depart: undefined as any } : l));
  }
  for (const k of v.tickets ?? []) if (k.start != null && typeof k.start !== 'string') delete (k as any).start;
  v.migrations = [...done];
  return v;
}

// ---------- 3-minute grace ----------
// Android often reloads a web app when you switch to the file picker, camera or another app.
// For 3 minutes after leaving, the data key is kept on this phone (as a non-readable browser
// key object, never as text) so coming back doesn't ask for the passcode again.
const GRACE = 'navras.grace';
export const GRACE_MS = 3 * 60 * 1000;
export async function setGrace(dek: CryptoKey): Promise<void> { await set(GRACE, { dek, until: Date.now() + GRACE_MS }); }
export async function clearGrace(): Promise<void> { await del(GRACE); }
export async function takeGrace(): Promise<CryptoKey | undefined> {
  const g = (await get(GRACE)) as { dek: CryptoKey; until: number } | undefined;
  if (!g || g.until < Date.now()) { if (g) await del(GRACE); return undefined; }
  return g.dek;
}

/** Digits in the passcode (4 for new vaults; 6 for vaults made before the change). */
export async function passcodeLength(): Promise<number> {
  const env = (await get(KEY)) as VaultEnvelope | undefined;
  return env?.len ?? 6;
}

/** Change the passcode; throws if the current one is wrong. */
export async function changePasscode(current: string, next: string): Promise<void> {
  const env = (await get(KEY)) as VaultEnvelope;
  const header = await rewrapVaultKey(current, next, env);   // same data key, new wrapping
  await updateEnvelope(e => ({ ...e, ...header }));
  if (mine && mine.key === env.wrappedDek) mine.key = header.wrappedDek;
}

/** Changes the vault's header (passcode wrap, fingerprint) under the save lock, so a save running at
 *  the same moment can't be overwritten with an older copy of the data. */
export async function updateEnvelope(fn: (e: VaultEnvelope) => VaultEnvelope): Promise<void> {
  const run = async () => { const e = (await get(KEY)) as VaultEnvelope; if (e) await set(KEY, fn(e)); };
  const locks = (globalThis.navigator as any)?.locks;
  await (locks?.request ? locks.request('navras-vault-save', run) : run());
}

// Wrong-passcode throttle: 4 digits are few, so after 5 misses each try waits longer.
const FAILS = 'navras.fails';
export function lockoutLeft(): number {
  try { const f = JSON.parse(localStorage.getItem(FAILS) ?? '{}'); return Math.max(0, (f.until ?? 0) - Date.now()); } catch { return 0; }
}
export function recordFail(): number {
  let f: { n: number; until?: number } = { n: 0 };
  try { f = JSON.parse(localStorage.getItem(FAILS) ?? '{"n":0}'); } catch { /* reset */ }
  f.n += 1;
  if (f.n >= 5) f.until = Date.now() + Math.min(15 * 60e3, 30e3 * 2 ** (f.n - 5));
  localStorage.setItem(FAILS, JSON.stringify(f));
  return lockoutLeft();
}
export function clearFails() { localStorage.removeItem(FAILS); }

/** How much a vault holds (items across every section): kept beside the sealed copy, never sent anywhere. */
export function itemCount(d: Partial<VaultData>): number {
  let n = 0;
  // Your own items only: sample/demo items don't count (clearing them is not a loss).
  for (const k of ['cards', 'bills', 'subscriptions', 'holdings', 'trips', 'medicines', 'people', 'notes', 'orders', 'deposits', 'loans', 'policies', 'ids', 'tickets', 'mailboxes', 'events'] as const)
    for (const x of ((d as any)[k] as any[] | undefined) ?? []) if (!x?.source?.sample && !x?.sample) n++;
  return n;
}

// ---------- restore points ----------
// The sealed vault as it was: one a day (last 7 days) and one just before any save that would drop
// more than half of what it held. Same encryption and passcode as the vault; they never leave the phone.
const RESTORE = 'navras.vault.restore';
export interface RestorePoint { at: string; items: number; reason: 'daily' | 'drop' | 'replaced'; env: VaultEnvelope & { items?: number } }
export const listRestorePoints = async (): Promise<RestorePoint[]> => ((await get(RESTORE)) as RestorePoint[] | undefined) ?? [];
export async function useRestorePoint(at: string): Promise<void> {
  const p = (await listRestorePoints()).find(x => x.at === at);
  if (!p) throw new Error('That copy is no longer on this phone');
  await replaceVault(p.env);
}

/** Puts another sealed vault in place (a restore point or a backup file): under the save lock, so no
 *  save running at that moment can mix the two; the current one is kept as a restore point first. */
async function replaceVault(next: VaultEnvelope & { items?: number; rev?: number }) {
  const run = async () => {
    const cur = (await get(KEY)) as (VaultEnvelope & { items?: number; rev?: number }) | undefined;
    if (cur?.ct) await keepRestorePoint(cur, 'replaced').catch(() => {});
    await set(KEY, { ...next, rev: Math.max(cur?.rev ?? 0, next.rev ?? 0) + 1 });   // never counts backwards
    mine = undefined;
  };
  const locks = (globalThis.navigator as any)?.locks;
  await (locks?.request ? locks.request('navras-vault-save', run) : run());
  try { if (typeof BroadcastChannel !== 'undefined') { const c = new BroadcastChannel('navras-vault'); c.postMessage('replaced'); c.close(); } } catch { /* ignore */ }
}
async function keepRestorePoint(env: VaultEnvelope & { items?: number }, reason: RestorePoint['reason']) {
  const all = await listRestorePoints();
  if (all.some(p => p.env.ct === env.ct)) return;
  all.unshift({ at: new Date().toISOString(), items: env.items ?? 0, reason, env });
  const daily = all.filter(p => p.reason === 'daily').slice(0, 7), drops = all.filter(p => p.reason === 'drop').slice(0, 5), replaced = all.filter(p => p.reason === 'replaced').slice(0, 5);
  // The fullest copy ever kept is never pushed out by newer ones.
  const fullest = all.reduce<RestorePoint | undefined>((b, p) => (!b || p.items > b.items ? p : b), undefined);
  await set(RESTORE, all.filter(p => p === fullest || daily.includes(p) || drops.includes(p) || replaced.includes(p)));
}

// What this copy of the app last read or wrote. If the stored vault has moved on since (Navras open
// in a second tab or window saved in between), the two are merged instead of one overwriting the other.
let mine: { rev: number; json: string; key: string } | undefined;
function remember(env: { rev?: number; wrappedDek: string }, data: VaultData) { mine = { rev: env.rev ?? 0, json: JSON.stringify(data), key: env.wrappedDek }; }
export const forgetVaultState = () => { mine = undefined; };

/** Seals and stores the data. Returns what was stored: the data itself, or a merge with a newer copy
 *  saved by another window meanwhile (the caller shows that). Saves from all windows run one at a time. */
export async function saveVault(dek: CryptoKey, data: VaultData): Promise<VaultData> {
  const run = () => saveVaultNow(dek, data);
  const locks = (globalThis.navigator as any)?.locks;
  return locks?.request ? locks.request('navras-vault-save', run) : run();
}
async function saveVaultNow(dek: CryptoKey, data: VaultData): Promise<VaultData> {
  const env = (await get(KEY)) as VaultEnvelope & { items?: number; rev?: number };
  if (!env?.ct) throw new Error('No vault on this phone');
  // The stored vault was replaced (restore, backup, another passcode set-up): never write into it
  // with this session's key, which would make it unopenable. Unlock again instead.
  if (!mine || env.wrappedDek !== mine.key) throw new Error('The vault was replaced — unlock again');
  if ((env.rev ?? 0) !== mine.rev) {
    const theirs = await openJson<VaultData>(dek, env.iv, env.ct).catch(() => undefined);
    if (!theirs) throw new Error('The vault changed in a way this window can’t open — unlock again');
    data = merge3(JSON.parse(mine.json), data, theirs) as VaultData;
  }
  const items = itemCount(data);
  if (env?.ct) {
    const before = env.items ?? 0;
    const today = new Date().toISOString().slice(0, 10);
    try {
      const last = (await listRestorePoints()).find(p => p.reason === 'daily');
      if (before >= 10 && items < before * 0.5) await keepRestorePoint(env, 'drop');
      else if (last?.at.slice(0, 10) !== today) await keepRestorePoint(env, 'daily');
    } catch { /* storage full: the save itself matters more than an extra copy */ }
  }
  const sealed = await sealJson(dek, data);
  const rev = (env.rev ?? 0) + 1;
  await set(KEY, { ...env, ...sealed, items, rev });
  mine = { rev, json: JSON.stringify(data), key: env.wrappedDek };
  return data;
}

/** Encrypted backup file — still requires the passcode to open. */
export async function exportVaultFile(): Promise<Blob> {
  const env = await get(KEY);
  return new Blob([JSON.stringify({ app: 'navras', exportedAt: new Date().toISOString(), envelope: env })], { type: 'application/json' });
}

export async function importVaultFile(text: string): Promise<void> {
  const parsed = JSON.parse(text);
  if (parsed?.app !== 'navras' || !parsed.envelope?.ct) throw new Error('Not a Navras backup');
  await replaceVault(parsed.envelope);
}

export async function wipeVault(): Promise<void> {
  await del(KEY);
  await del(RESTORE);   // "Erase" means everything, earlier copies and files included
  for (const id of await allBlobIds()) await del(BLOB(id));
}

// ---------- Encrypted blobs (locked statement PDFs waiting for a password) ----------

export const BLOB = (id: string) => `navras.blob.${id}`;
export const hasBlob = async (id: string) => (await get(BLOB(id))) != null;

export async function saveBlob(dek: CryptoKey, id: string, bytes: Uint8Array): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, bytes.slice());
  await set(BLOB(id), { iv, ct: new Uint8Array(ct) });
}

export async function loadBlob(dek: CryptoKey, id: string): Promise<Uint8Array | undefined> {
  const rec = (await get(BLOB(id))) as { iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer> } | undefined;
  if (!rec) return undefined;
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, dek, rec.ct));
}

/** Every encrypted file kept on this phone (statements, tickets, documents), by id. */
export async function allBlobIds(): Promise<string[]> {
  return (await keys()).map(String).filter(k => k.startsWith('navras.blob.')).map(k => k.slice('navras.blob.'.length));
}

export async function deleteBlob(id: string): Promise<void> {
  await del(BLOB(id));
}

// ---------- Emergency card (readable on the lock screen, like a phone's Medical ID) ----------
// Holds ONLY: your first name and the SOS contacts you chose. Nothing else leaves the vault.

export interface SosCard { name?: string; contacts: { name: string; phone: string }[] }
const SOS_KEY = 'navras.sos.card';

export async function writeSosCard(card: SosCard | null): Promise<void> {
  if (card) await set(SOS_KEY, card);
  else await del(SOS_KEY);
}
export async function readSosCard(): Promise<SosCard | undefined> {
  return (await get(SOS_KEY)) as SosCard | undefined;
}
