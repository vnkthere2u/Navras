// The phone reads Gmail itself: new mail is read once, the start date moves on, and when the engine
// is at capacity the mail is left in Gmail (not marked read) to be read on a later check.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { createVault, unlockVault, emptyVault } from '../src/lib/vault';
import { useStore } from '../src/lib/store';

const BILL = 'From: Test Telecom <billing@telecom.example>\r\nTo: me@gmail.example\r\nSubject: Your bill\r\nMessage-ID: <bill1@telecom.example>\r\nDate: Tue, 15 Dec 2026 08:00:00 +0000\r\nContent-Type: text/plain\r\n\r\nYour bill is AED 230.00, due 25 Dec 2026.';
const b64u = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_');

function google(engine: 'ok' | 'busy') {
  vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url.includes('/v1/google/token/')) return new Response(JSON.stringify({ access_token: 'at', expires_at: Date.now() + 3600e3, email: 'me@gmail.example', calendar: false }));
    if (url.includes('/v1/read/')) return engine === 'busy' ? new Response(JSON.stringify({ error: 'engine_busy' }), { status: 503 })
      : new Response(JSON.stringify({ result: { kind: 'bill', confidence: 0.95, company: 'Test Telecom', amount: 230, currency: 'AED', due_date: '2026-12-25' } }));
    if (url.includes('/v1/inbox/')) return new Response(JSON.stringify({ items: [] }));
    if (/gmail\.googleapis\.com.*messages\?/.test(url)) return new Response(JSON.stringify(decodeURIComponent(url).includes('filename:pdf') ? {} : { messages: [{ id: 'g1' }] }));
    if (url.includes('format=minimal')) return new Response(JSON.stringify({ sizeEstimate: 500 }));
    if (url.includes('format=raw')) return new Response(JSON.stringify({ raw: b64u(BILL) }));
    void init;
    return new Response('{}', { status: 404 });
  });
}

async function setup() {
  const v = emptyVault();
  v.settings.relayUrl = 'https://relay.example';
  v.mailboxes.push({ id: 'mb', alias: 'testalias@navras.org', address: 'me@gmail.example', label: 'Gmail', provider: 'gmail', status: 'live', itemCount: 0, createdAt: '2026-12-01', relayToken: 'tok', privateKeyJwk: {} as any, connected: { via: 'google', forwarding: 'accepted', filter: true, at: '', account: 'me@gmail.example' } } as any);
  await createVault('1234', v);
  const { dek, data } = await unlockVault('1234');
  useStore.setState({ dek, data, phase: 'ready', syncing: false });
}

describe('Gmail read on the phone', () => {
  it('reads new mail once, files it, and moves the start date on', async () => {
    (globalThis as any).navigator ??= { onLine: true };
    await setup(); google('ok');
    await useStore.getState().syncAll(true);
    let d = useStore.getState().data;
    expect(d.bills.map(b => [b.payee, b.amount])).toEqual([['Test Telecom', 230]]);
    expect(d.mailboxes[0].gmail?.done).toEqual(['g1']);
    expect(d.mailboxes[0].gmail!.since).toBeGreaterThan(Date.now() / 1000 - 3600);
    await useStore.getState().syncAll(true);                 // the same mail is not read again
    d = useStore.getState().data;
    expect(d.bills).toHaveLength(1);
    vi.unstubAllGlobals();
  });
  it('engine at capacity: nothing read the basic way, nothing in Review, the mail waits in Gmail', async () => {
    await setup(); google('busy');
    await useStore.getState().syncAll(true);
    const d = useStore.getState().data;
    expect(d.bills).toHaveLength(0);
    expect(d.pending).toHaveLength(0);
    expect(d.mailboxes[0].gmail?.done ?? []).toEqual([]);
    expect(useStore.getState().mailWaiting).toBe(1);
    vi.unstubAllGlobals();
  });
});
