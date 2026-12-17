// Worst cases for the data on the phone: two windows, a wiped device syncing, out-of-order fund mail,
// random edits with locks in between, repairs run twice. Fictitious data throughout.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import * as A from '../src/lib/vault';
import { useStore, commit } from '../src/lib/store';
import { syncOnce } from '../src/lib/sync';
import { demoVault } from '../src/lib/demo';

const note = (id: string) => ({ id, createdAt: '', title: id, body: '', source: { channel: 'manual' } }) as any;
const full = () => { const v = A.emptyVault(); for (let i = 0; i < 20; i++) v.notes.push(note(`n${i}`)); v.mailboxes.push({ id: 'mb', alias: 'x', address: 'x@navras.example', label: 'Gmail', provider: 'gmail', status: 'live', itemCount: 1, createdAt: '2026-12-01' } as any); return v; };

describe('two windows of Navras on one phone', () => {
  it('saves from both are merged, neither overwrites the other', async () => {
    await A.createVault('1234', full());
    const a = await A.unlockVault('1234');
    vi.resetModules();
    const B = await import('../src/lib/vault');          // a second window: its own memory, same storage
    const b = await B.unlockVault('1234');
    a.data.notes.push(note('fromA'));
    await A.saveVault(a.dek, a.data);
    b.data.notes.push(note('fromB'));
    b.data.notes = b.data.notes.filter(n => n.id !== 'n0');    // B deletes one it had
    const savedB = await B.saveVault(b.dek, b.data);
    expect(savedB.notes.map(n => n.id)).toEqual(expect.arrayContaining(['fromA', 'fromB']));
    const disk = (await A.unlockVault('1234')).data;
    expect(disk.notes.some(n => n.id === 'fromA')).toBe(true);
    expect(disk.notes.some(n => n.id === 'fromB')).toBe(true);
    expect(disk.notes.some(n => n.id === 'n0')).toBe(false);
    expect(disk.notes).toHaveLength(21);
  }, 30000);
});

describe('device linking never spreads a wipe', () => {
  it('an emptied device syncing gets the data back instead of deleting it everywhere', async () => {
    let stored: Uint8Array | undefined, rev = 0;
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit = {}) => {
      if (init.method === 'PUT') { stored = new Uint8Array(await new Response(init.body as any).arrayBuffer()); rev++; return new Response(JSON.stringify({ rev: String(rev) }), { status: 200 }); }
      if (String(_u).includes('/blobs')) return new Response(JSON.stringify({ ids: [] }), { status: 200 });
      if (!stored) return new Response(null, { status: 404 });
      return new Response(stored as any, { status: 200, headers: { 'x-rev': String(rev) } });
    });
    await A.createVault('1234', full());
    const { dek } = await A.unlockVault('1234');
    const sync = { id: 'space', token: 't', key: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
    const phone = { ...full(), sync } as any;
    await syncOnce('https://relay.example', dek, phone);           // the full copy is on the relay, base saved
    const wiped = { ...A.emptyVault(), sync } as any;              // same phone after a loss
    const r = await syncOnce('https://relay.example', dek, wiped);
    expect(r.data.notes).toHaveLength(20);
    expect(r.data.mailboxes).toHaveLength(1);
    vi.unstubAllGlobals();
  }, 30000);
});

describe('fund mail out of order', () => {
  const p = (data: any) => ({ id: Math.random().toString(36), createdAt: '', source: { channel: 'email' }, section: 'investments', summary: '', confidence: 1, entity: { type: 'holding', data } }) as any;
  it('a redemption read before its purchase is kept aside, then settles once the purchase arrives', () => {
    const v = A.emptyVault();
    commit(v, p({ assetClass: 'mutual_fund', name: 'Test Bluechip Fund - Direct Growth', units: -100, invested: -1500, txn: true, transactions: [{ date: '2026-11-10', amount: 1500, units: -100, kind: 'Redemption' }] }));
    expect(v.holdings).toHaveLength(0);
    expect(v.closedHoldings).toHaveLength(1);
    commit(v, p({ assetClass: 'mutual_fund', name: 'Test Bluechip Fund - Direct Growth', units: 300, invested: 3000, txn: true, transactions: [{ date: '2026-10-01', amount: -3000, units: 300, kind: 'Purchase' }] }));
    expect(v.closedHoldings).toHaveLength(0);
    expect(v.holdings).toHaveLength(1);
    expect(v.holdings[0].units).toBe(200);
    expect(v.holdings[0].transactions).toHaveLength(2);
  });
});

describe('random edits, locks and unlocks', () => {
  it('nothing added while unlocked is ever lost (300 random steps)', async () => {
    (globalThis as any).navigator ??= { onLine: false };
    await A.createVault('1234', full());
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const expected = new Set<string>(full().notes.map(n => n.id));
    let k = 0;
    { const { dek, data } = await A.unlockVault('1234'); useStore.setState({ dek, data, phase: 'ready' }); }
    for (let step = 0; step < 300; step++) {
      const x = rnd();
      if (useStore.getState().phase === 'ready' && x < 0.6) {
        const id = `r${k++}`; expected.add(id);
        await useStore.getState().update(d => { d.notes.push(note(id)); });
      } else if (useStore.getState().phase === 'ready' && x < 0.75) {
        await useStore.getState().update(d => { d.pending.push({ id: `p${k++}`, summary: 'late mail' } as any); });
        useStore.getState().lock();
        await useStore.getState().update(d => { d.notes.push(note('after-lock')); });   // must be dropped
      } else if (useStore.getState().phase === 'locked') {
        await new Promise(r => setTimeout(r, 5));
        const { dek, data } = await A.unlockVault('1234');
        useStore.setState({ dek, data, phase: 'ready' });
      } else {
        await new Promise(r => setTimeout(r, 300));       // let a waiting save happen
      }
    }
    useStore.getState().lock();
    await new Promise(r => setTimeout(r, 100));
    const disk = (await A.unlockVault('1234')).data;
    const ids = new Set(disk.notes.map(n => n.id));
    for (const id of expected) expect(ids.has(id), id).toBe(true);
    expect(ids.has('after-lock')).toBe(false);
    expect(disk.mailboxes).toHaveLength(1);
  }, 60000);
});

describe('one-time repairs', () => {
  it('running them twice changes nothing more, and never drops what you entered yourself', () => {
    const v = demoVault();
    v.migrations = [];
    const counts = (d: any) => ['notes', 'medicines', 'people', 'cards', 'bills', 'subscriptions', 'holdings', 'ids', 'policies'].map(k => (d[k] ?? []).length);
    const before = counts(v);
    const once = A.normalise(structuredClone(v));
    const twice = A.normalise(structuredClone(once));
    expect(JSON.stringify(twice)).toBe(JSON.stringify(once));
    expect(counts(once)).toEqual(before);
  });
});

import { merge3 } from '../src/lib/merge';

describe('review findings', () => {
  it('a merge keeps two look-alike purchases on the same date', () => {
    const t1 = { date: '2026-11-05', amount: -5000, units: 10, kind: 'Purchase' };
    const t2 = { date: '2026-11-05', amount: -5000, units: 10, kind: 'Purchase' };   // a second, identical SIP
    const base = { tx: [t1] }, mineV = { tx: [t1, t2] }, theirs = { tx: [t1], other: 1 };
    expect((merge3(base, mineV, theirs) as any).tx).toHaveLength(2);
  });
  it('a restore can never be written over with the old key', async () => {
    await A.createVault('1234', full());
    const a = await A.unlockVault('1234');
    const backup = await (await A.exportVaultFile()).text();
    await A.createVault('9999', A.emptyVault());           // a different vault/passcode is now stored…
    await A.importVaultFile(backup);                        // …and the backup restored over it
    await expect(A.saveVault(a.dek, A.emptyVault())).rejects.toThrow(/unlock again/);
    expect((await A.unlockVault('1234')).data.notes).toHaveLength(20);
  }, 30000);
  it('restore points: the fullest copy survives any number of restores', async () => {
    await A.createVault('1234', full());
    const { dek } = await A.unlockVault('1234');
    await A.saveVault(dek, A.emptyVault());                 // the loss: a drop point with 21 items
    for (let i = 0; i < 8; i++) { const pts = await A.listRestorePoints(); await A.useRestorePoint(pts[pts.length - 1].at); }
    expect((await A.listRestorePoints()).some(p => p.items >= 21)).toBe(true);
  }, 60000);
  it('a statement listing a sold-out fund at 0 units does not put it back on the list', () => {
    const v = A.emptyVault();
    v.closedHoldings = [{ id: 'c', createdAt: '', source: { channel: 'email' }, assetClass: 'mutual_fund', name: 'Test Fund - Direct Growth', units: 0, invested: 0, transactions: [{ date: '2026-01-01', amount: -100, units: 10 }, { date: '2026-06-01', amount: 120, units: -10 }] } as any];
    commit(v, { id: 's', createdAt: '', source: { channel: 'file' }, section: 'investments', summary: '', confidence: 1, entity: { type: 'holding', data: { assetClass: 'mutual_fund', name: 'Test Fund - Direct Growth', units: 0, invested: 0, asOf: '2026-11-30' } } } as any);
    expect(v.holdings).toHaveLength(0);
    expect(v.closedHoldings).toHaveLength(1);
  });
});

describe('one-time clean-up', () => {
  it('drops recovered fragments and basic-reader Review items (to be read again), keeps password-locked documents and your own items', () => {
    const v: any = A.emptyVault();
    v.migrations = ['bill-paid-2026-12', 'repeat-done-2026-12', 'event-trips-2026-12', 'empty-trips-2026-12', 'sender-currency-2026-12', 'tickets-from-orders-2026-12', 'plan-cycle-2026-12', 'reread-unknown-2026-12', 'ticket-placeholders-2026-12', 'holding-dupes-2026-12'];
    v.medicines.push({ id: 'm1', name: 'Recovered med', source: { channel: 'manual', sender: 'Recovered from your reminders' } }, { id: 'm2', name: 'Mine', source: { channel: 'manual' } });
    v.notes.push({ id: 'n1', title: 'Recovered document', source: { channel: 'share', sender: 'Recovered from this phone' } });
    v.pending.push({ id: 'p1', summary: 'Couldn’t tell what this is: x', source: { channel: 'email', messageId: 'mid1' }, entity: { type: 'note', data: {} } },
                   { id: 'p2', summary: 'Locked statement', locked: { blobId: 'b' }, source: { channel: 'email', messageId: 'mid2' }, entity: { type: 'locked', data: {} } });
    v.seenMessageIds = ['mid1', 'mid2', 'mid3'];
    v.trips.push({ id: 't', title: 'X', start: 20261220, legs: [null, { from: 'A', to: 'B', depart: 5 }], source: { channel: 'email' } });
    const n = A.normalise(v);
    expect(n.medicines.map((m: any) => m.id)).toEqual(['m2']);
    expect(n.notes).toHaveLength(0);
    expect(n.pending.map((p: any) => p.id)).toEqual(['p2']);
    expect(n.seenMessageIds).toEqual(['mid2', 'mid3']);
    expect(n.recollect).toBe(7);
    expect(n.trips[0].start).toBeUndefined();
    expect(n.trips[0].legs).toHaveLength(1);
    expect(n.trips[0].legs![0].depart).toBeUndefined();
  });
});

describe('clean-up of readings the stricter rules reject', () => {
  it('removes the webinar "ticket" and company notes, turns a renewing-plan receipt into a subscription', () => {
    const v: any = A.emptyVault();
    v.migrations = ['bill-paid-2026-12', 'repeat-done-2026-12', 'event-trips-2026-12', 'empty-trips-2026-12', 'sender-currency-2026-12', 'tickets-from-orders-2026-12', 'plan-cycle-2026-12', 'reread-unknown-2026-12', 'ticket-placeholders-2026-12', 'holding-dupes-2026-12', 'streamline-2026-12'];
    v.tickets = []; v.tickets.push({ id: 't1', title: 'Order Flow Trading Setup', kind: 'other', quantity: 1, source: { channel: 'email', sender: 'support@mail.tradetest.example' } },
                   { id: 't2', title: 'Avatar', kind: 'movie', ref: 'WM4MCMW', source: { channel: 'email', sender: 'noreply@vox.example' } });
    v.notes.push({ id: 'n1', title: 'Pre-joining formalities', body: '', source: { channel: 'email', sender: 'HR <hr@company.example>' } },
                 { id: 'n2', title: 'Passport copy', body: '', files: [{}], source: { channel: 'email', sender: 'Me <me.test@gmail.com>' } },
                 { id: 'n3', title: 'Buy milk', body: '', source: { channel: 'manual' } });
    v.bills.push({ id: 'b1', payee: 'Testai, PBC', amount: 74, currency: 'AED', recurring: 'monthly', category: 'other', source: { channel: 'email', subject: 'Your receipt from Testai, PBC #2640', receivedAt: '2026-12-10T08:00:00Z' } },
                 { id: 'b2', payee: 'Power Co', amount: 230, dueDate: '2026-12-25', category: 'utility', source: { channel: 'email', subject: 'Your bill' } });
    const n = A.normalise(v);
    expect((n.tickets ?? []).map((k: any) => k.id)).toEqual(['t2']);
    expect(n.notes.map((x: any) => x.id)).toEqual(['n2', 'n3']);
    expect(n.bills.map((b: any) => b.id)).toEqual(['b2']);
    expect(n.subscriptions[0]).toMatchObject({ merchant: 'Testai, PBC', amount: 74, cycle: 'monthly', lastCharged: '2026-12-10', validTill: '2027-01-10' });
  });
});
