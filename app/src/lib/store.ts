import { create } from 'zustand';
import type { VaultData, PendingItem, Mailbox, Provider, SenderProfile, Card, Bill, Subscription, Holding, Trip, Person, Note } from './types';
import { createVault, unlockVault, saveVault, vaultExists, emptyVault, wipeVault } from './vault';
import { demoVault } from './demo';
import { ingestRawEmail, ingestFile, type IngestResult, type IngestContext } from './ingest/pipeline';
import { registerAlias, pullInbox, ackItem, revokeAlias } from './relay';
import { randomId } from './crypto';
import { senderDomain } from './ingest/extract';
import { scheduleAll } from './notify';
import { fetchNavs, revalue } from './market';

type Phase = 'loading' | 'welcome' | 'locked' | 'ready';

export type Route =
  | { name: 'today' } | { name: 'money' } | { name: 'investments' } | { name: 'bills' } | { name: 'subscriptions' }
  | { name: 'travel' } | { name: 'health' } | { name: 'people' } | { name: 'notes' } | { name: 'more' }
  | { name: 'mailboxes' } | { name: 'addMailbox' } | { name: 'mailbox'; id: string } | { name: 'inbox' }
  | { name: 'settings' } | { name: 'privacy' } | { name: 'lab' };

interface Toast { id: number; text: string; tone?: 'ok' | 'warn' | 'err' }

interface State {
  phase: Phase;
  data: VaultData;
  dek?: CryptoKey;
  route: Route;
  history: Route[];
  toasts: Toast[];
  syncing: boolean;
  boot(): Promise<void>;
  createVault(passcode: string, demo: boolean): Promise<void>;
  unlock(passcode: string): Promise<boolean>;
  lock(): void;
  wipe(): Promise<void>;
  go(r: Route): void;
  back(): void;
  toast(text: string, tone?: Toast['tone']): void;
  update(fn: (d: VaultData) => void): Promise<void>;
  addMailbox(input: { address: string; label: string; provider: Provider; mode: Mailbox['mode'] }): Promise<Mailbox>;
  removeMailbox(id: string): Promise<void>;
  ingestEmail(raw: Uint8Array | string, mailboxId?: string): Promise<IngestResult>;
  ingestFiles(files: File[]): Promise<IngestResult[]>;
  decide(pendingId: string, decision: 'track' | 'ignore' | 'once'): Promise<void>;
  syncAll(): Promise<void>;
  refreshPrices(): Promise<void>;
}

const clone = <T,>(v: T): T => structuredClone(v);

/** Pending draft → typed collection item. */
function commit(d: VaultData, p: PendingItem) {
  const base = { id: randomId(), source: p.source, createdAt: new Date().toISOString() };
  const e = p.entity.data;
  switch (p.entity.type) {
    case 'card': {
      const existing = d.cards.find(c => c.institution === e.institution && c.last4 && c.last4 === e.last4);
      if (existing) Object.assign(existing, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)), { source: p.source, paid: false });
      else d.cards.push({ ...base, kind: 'credit_card', ...e } as Card);
      break;
    }
    case 'bill': d.bills.push({ ...base, category: 'other', recurring: 'none', ...e } as Bill); break;
    case 'subscription': {
      const existing = d.subscriptions.find(s => s.merchant.toLowerCase() === String(e.merchant).toLowerCase());
      if (existing) Object.assign(existing, Object.fromEntries(Object.entries(e).filter(([, v]) => v != null)));
      else d.subscriptions.push({ ...base, cycle: 'unknown', active: true, ...e } as Subscription);
      break;
    }
    case 'holding': {
      const existing = d.holdings.find(h => h.isin && h.isin === e.isin);
      if (existing) Object.assign(existing, { units: e.units, invested: e.invested || existing.invested, price: e.price ?? existing.price });
      else d.holdings.push({ ...base, ...e } as Holding);
      break;
    }
    case 'trip': {
      if (e.pnr && d.trips.some(t => t.pnr === e.pnr && t.start === e.start)) break;
      d.trips.push({ ...base, ...e } as Trip); break;
    }
    case 'person': d.people.push({ ...base, ...e } as Person); break;
    case 'note': d.notes.push({ ...base, body: '', ...e } as Note); break;
  }
}

function applyResult(d: VaultData, r: IngestResult, mailboxId?: string) {
  r.autoCommit.forEach(p => commit(d, p));
  // New senders (and share-sheet files) wait in the review tray until the user confirms.
  for (const p of r.items) {
    if (!d.pending.some(x => x.source.messageId && x.source.messageId === p.source.messageId && x.summary === p.summary)) d.pending.unshift(p);
  }
  if (r.learnedPassword) {
    const s = d.senders.find(x => x.sender === r.learnedPassword!.sender);
    if (s) s.pdfPasswordPattern = r.learnedPassword.pattern;
    else d.senders.push({ sender: r.learnedPassword.sender, decision: 'track', pdfPasswordPattern: r.learnedPassword.pattern });
  }
  const now = new Date().toISOString();
  if (mailboxId) {
    const mb = d.mailboxes.find(m => m.id === mailboxId);
    if (mb) {
      if (r.verification) mb.verification = { ...r.verification, at: now };
      const n = r.items.length + r.autoCommit.length;
      if (n || r.verification) { mb.status = 'live'; mb.lastItemAt = now; mb.itemCount += n; }
    }
  }
  r.blocked.forEach(() => d.log.unshift({ at: now, text: 'Authentication email destroyed unread by the OTP firewall', kind: 'blocked' }));
  if (r.duplicates) d.log.unshift({ at: now, text: `${r.duplicates} duplicate email(s) merged across mailboxes`, kind: 'info' });
  r.lockedPdf?.forEach(l => d.log.unshift({ at: now, text: `Could not open locked PDF "${l.filename}" — add details in Settings → Statement passwords`, kind: 'error' }));
  d.log = d.log.slice(0, 200);
}

/** Append today's portfolio snapshot (one per day) so trends build up from real data. */
function recordHistory(d: VaultData) {
  if (!d.holdings.length) return;
  const date = new Date().toISOString().slice(0, 10);
  const value = d.holdings.reduce((s, h) => s + (h.price != null ? h.units * h.price : h.invested), 0);
  const invested = d.holdings.reduce((s, h) => s + h.invested, 0);
  d.history = [...(d.history ?? []).filter(h => h.date !== date), { date, value, invested }].slice(-730);
}

/** Mark mailboxes that normally deliver but went quiet (forwarding may have been disabled). */
function healthCheck(d: VaultData) {
  const now = Date.now();
  for (const m of d.mailboxes) {
    if (m.status === 'revoked' || m.mode === 'manual' || !m.lastItemAt) continue;
    const quietDays = (now - new Date(m.lastItemAt).getTime()) / 864e5;
    if (m.itemCount >= 3 && quietDays > 10) m.status = 'silent';
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => ({
  phase: 'loading',
  data: emptyVault(),
  route: { name: 'today' },
  history: [],
  toasts: [],
  syncing: false,

  async boot() {
    set({ phase: (await vaultExists()) ? 'locked' : 'welcome' });
  },

  async createVault(passcode, demo) {
    const data = demo ? demoVault() : emptyVault(false);
    healthCheck(data);
    const dek = await createVault(passcode, data);
    set({ dek, data, phase: 'ready', route: { name: 'today' }, history: [] });
    scheduleAll(data).catch(() => {});
  },

  async unlock(passcode) {
    try {
      const { dek, data } = await unlockVault(passcode);
      healthCheck(data);
      recordHistory(data);
      set({ dek, data, phase: 'ready' });
      scheduleAll(data).catch(() => {});
      return true;
    } catch {
      return false;
    }
  },

  lock() {
    set({ dek: undefined, data: emptyVault(), phase: 'locked', route: { name: 'today' }, history: [] });
  },

  async wipe() {
    await wipeVault();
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
    const data = clone(get().data);
    fn(data);
    set({ data });
    const dek = get().dek;
    if (!dek) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveVault(dek, get().data).catch(e => get().toast(`Save failed: ${e.message}`, 'err'));
      scheduleAll(get().data).catch(() => {});
    }, 250);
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

  async ingestEmail(raw, mailboxId) {
    const d = get().data;
    const seen = new Set(d.seenMessageIds);
    const ctx: IngestContext = { mailboxId, channel: 'email', identity: d.identity, senders: d.senders, seen };
    const r = await ingestRawEmail(raw, ctx);
    await get().update(v => { applyResult(v, r, mailboxId); v.seenMessageIds = [...seen].slice(-5000); });
    return r;
  },

  async ingestFiles(files) {
    const results: IngestResult[] = [];
    for (const f of files) {
      const d = get().data;
      const seen = new Set(d.seenMessageIds);
      const r = await ingestFile({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, { channel: 'share', identity: d.identity, senders: d.senders, seen });
      await get().update(v => { applyResult(v, r); v.seenMessageIds = [...seen].slice(-5000); });
      results.push(r);
    }
    return results;
  },

  async decide(pendingId, decision) {
    await get().update(d => {
      const p = d.pending.find(x => x.id === pendingId);
      if (!p) return;
      d.pending = d.pending.filter(x => x.id !== pendingId);
      const dom = senderDomain(p.source.sender);
      if (decision !== 'ignore') commit(d, p);
      if (decision !== 'once' && p.source.channel === 'email' && dom !== 'unknown') {
        const existing = d.senders.find(s => s.sender === dom);
        const profile: SenderProfile = { ...(existing ?? { sender: dom }), decision: decision === 'track' ? 'track' : 'ignore', section: p.section };
        d.senders = [...d.senders.filter(s => s.sender !== dom), profile];
        if (decision === 'track') {
          // Auto-accept other queued items from the same sender.
          for (const q of d.pending.filter(x => senderDomain(x.source.sender) === dom)) commit(d, q);
          d.pending = d.pending.filter(x => senderDomain(x.source.sender) !== dom);
        } else {
          d.pending = d.pending.filter(x => senderDomain(x.source.sender) !== dom);
        }
      }
    });
  },

  async syncAll() {
    const { data } = get();
    if (!data.settings.relayUrl) {
      await get().update(healthCheck);
      get().toast(data.settings.demo ? 'Sample mode — connect a relay in Settings to fetch real mail' : 'No relay configured yet (Settings → Relay)', 'warn');
      return;
    }
    set({ syncing: true });
    let total = 0;
    try {
      for (const mb of data.mailboxes) {
        if (!mb.relayToken || !mb.privateKeyJwk || mb.status === 'revoked') continue;
        const items = await pullInbox(data.settings.relayUrl, mb.alias, mb.relayToken, mb.privateKeyJwk);
        for (const it of items) {
          await get().ingestEmail(it.raw, mb.id);
          await ackItem(data.settings.relayUrl, mb.alias, mb.relayToken, it.id);
          total++;
        }
      }
      await get().update(healthCheck);
      get().toast(total ? `${total} new email${total > 1 ? 's' : ''} processed on this phone` : 'All mailboxes up to date');
    } catch (e: any) {
      get().toast(`Sync failed: ${e.message}`, 'err');
    } finally {
      set({ syncing: false });
    }
  },

  async refreshPrices() {
    const { data } = get();
    if (!data.settings.relayUrl) { get().toast('Prices refresh via the relay’s public NAV cache — add a relay URL in Settings', 'warn'); return; }
    try {
      const navs = await fetchNavs(data.settings.relayUrl);
      const r = revalue(data.holdings, navs);
      await get().update(d => { d.holdings = r.holdings; recordHistory(d); });
      get().toast(`${r.updated} holdings revalued with latest NAV`);
    } catch (e: any) {
      get().toast(e.message, 'err');
    }
  }
}));
