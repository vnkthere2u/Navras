// Regressions from real mail (fictitious values): a ticket forwarded to yourself before the "mail to
// yourself" search existed was never looked for again; a UAE card statement whose PDF prints bare
// figures in boxes was saved in rupees although it says "Debit in AED" and the engine read AED.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { listNew, BACKFILL_DAYS } from '../src/lib/googlemail';
import { ingestDocumentText, ingestRawEmail } from '../src/lib/ingest/pipeline';
import { readLayout } from '../src/lib/ingest/layout';
import type { PdfCell } from '../src/lib/ingest/pdf';
import { createVault, unlockVault, emptyVault } from '../src/lib/vault';
import { useStore } from '../src/lib/store';

describe('mail you send yourself is never skipped', () => {
  it('the to-yourself search always covers the whole start window, even after the look-back moved on', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { urls.push(decodeURIComponent(String(u).replace(/\+/g, " "))); return new Response(JSON.stringify({})); });
    const recent = Math.floor(Date.now() / 1000) - 600;
    await listNew('at', recent, new Set());
    vi.unstubAllGlobals();
    const self = urls.find(u => u.includes('from:me to:me'))!;
    const after = Number(self.match(/after:(\d+)/)![1]);
    expect(after).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) - BACKFILL_DAYS * 86400);
    const other = urls.find(u => !u.includes('from:me to:me'))!;
    expect(Number(other.match(/after:(\d+)/)![1])).toBe(recent - 3600);   // other searches stay incremental
  });

  it('after the searches change, the phone looks back over the start window once (read mail is skipped)', async () => {
    (globalThis as any).navigator ??= { onLine: true };
    const v = emptyVault();
    v.settings.relayUrl = 'https://relay.example';
    const recent = Math.floor(Date.now() / 1000) - 600;
    v.mailboxes.push({ id: 'mb', alias: 'testalias@navras.org', address: 'me@gmail.example', label: 'Gmail', provider: 'gmail', status: 'live', itemCount: 0, createdAt: '2026-12-01', relayToken: 'tok', privateKeyJwk: {} as any,
      connected: { via: 'google', forwarding: 'accepted', filter: true, at: '', account: 'me@gmail.example' }, gmail: { since: recent, done: ['old1'] } } as any);
    await createVault('1234', v);
    const { dek, data } = await unlockVault('1234');
    useStore.setState({ dek, data, phase: 'ready', syncing: false });
    const afters: number[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      const url = decodeURIComponent(String(u).replace(/\+/g, " "));
      if (url.includes('/v1/google/token/')) return new Response(JSON.stringify({ access_token: 'at', expires_at: Date.now() + 3600e3, email: 'me@gmail.example', calendar: false }));
      if (url.includes('/v1/inbox/')) return new Response(JSON.stringify({ items: [] }));
      if (/gmail\.googleapis\.com.*messages\?/.test(url)) { afters.push(Number(url.match(/after:(\d+)/)![1])); return new Response(JSON.stringify({})); }
      return new Response('{}', { status: 404 });
    });
    await useStore.getState().syncAll(true);
    const week = Math.floor(Date.now() / 1000) - BACKFILL_DAYS * 86400;
    expect(afters.length).toBeGreaterThan(0);
    expect(Math.max(...afters)).toBeLessThanOrEqual(week);                    // every search looked back a week
    expect(useStore.getState().data.mailboxes[0].gmail?.qv).toBe(2);
    afters.length = 0;
    await useStore.getState().syncAll(true);
    expect(afters.length).toBeGreaterThan(0);
    expect(Math.max(...afters)).toBeGreaterThan(week);                        // only once
    vi.unstubAllGlobals();
  });
});

describe('a UAE card statement with bare figures in boxes', () => {
  const cell = (s: string, x0: number, y: number): PdfCell => ({ page: 1, x0, x1: x0 + s.length * 6, y, h: 10, s });
  const cells = [cell('Current Outstanding', 400, 700), cell('20,111.40', 400, 685), cell('Min. Monthly Payment', 560, 700), cell('3,111.26', 560, 685),
    cell('Payment Due Date', 400, 650), cell('05/01/2027', 400, 635), cell('Statement Date', 560, 650), cell('15/12/2026', 560, 635)];
  const text = 'CREDIT CARD STATEMENT\nCard Account Number 00099999\nStatement Date 15/12/2026\nCurrent Outstanding 20,111.40\nMin. Monthly Payment 3,111.26\nPayment Due Date 05/01/2027\nTransaction Date Transaction Description Debit in AED Credit in AED\n02/12/2026 GROCERY ABU DHABI 120.50\n';
  it('a bare figure in a box carries no currency of its own', () => {
    expect(readLayout(cells).totalDue).toEqual({ amount: 20111.4, currency: '' });
  });
  it('is saved in dirhams, from the bank’s statement (not rupees)', () => {
    const out: any[] = [];
    ingestDocumentText(text, 'Card Statement <estatements@finance.example.ae>', 'Card Statement for Dec 2026', (section, _s, _c, type, data) => out.push({ section, type, data }), '2026-12-16T10:00:00Z', undefined, cells);
    expect(out[0].type).toBe('card');
    expect(out[0].data).toMatchObject({ currency: 'AED', outstanding: 20111.4 });
  });
  it('a sender with no country still gets the currency the statement prints ("Debit in AED")', () => {
    const out: any[] = [];
    ingestDocumentText(text, 'Cards <statements@cards.example.com>', 'Card Statement', (section, _s, _c, type, data) => out.push({ section, type, data }), '2026-12-16T10:00:00Z', undefined, cells);
    expect(out[0].data.currency).toBe('AED');
  });
});

describe('a cinema ticket forwarded twice to yourself (HTML, inline QR, show already past)', () => {
  it('is filed as a ticket with its QR', async () => {
    const inner = 'Hi Test, We looking forward to seeing you at the movies !!!<br>Booking Id - BTEST7Q1X<br>2 Tickets<br><table><tr><td>Test Film</td><td><img height="100" src="cid:qrcode"><span>STAR - B4, B5</span></td></tr></table>June 06, 2026 14:10 PM<br>TEST MALL, Abu Dhabi SCREEN 03<br>AMOUNT PAID - AED 52.50';
    const html = `<div>---------- Forwarded message ---------<br>From: Me Test &lt;me.test@gmail.com&gt;<br>Subject: Fwd: Purchase Confirmation<br><br>---------- Forwarded message ---------<br>From: &lt;ticket@cinema.example.ae&gt;<br>Date: Sat, 6 Jun 2026, 12:40 pm<br>Subject: Purchase Confirmation<br><br>${inner}</div>`;
    const raw = ['From: Me Test <me.test@gmail.com>', 'To: Me Test <me.test@gmail.com>', 'Subject: Fwd: Fwd: Purchase Confirmation', 'Message-ID: <fwd2@mail.example>', 'Date: Thu, 17 Dec 2026 08:57:19 +0000', 'MIME-Version: 1.0',
      'Content-Type: multipart/related; boundary="R"', '', '--R', 'Content-Type: text/html; charset=UTF-8', '', html, '--R', 'Content-Type: image/png; name="qrcode.png"', 'Content-Disposition: inline; filename="qrcode.png"', 'Content-ID: <qrcode>', 'Content-Transfer-Encoding: base64', '', Buffer.from('fake-png').toString('base64'), '--R--', ''].join('\r\n');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set(), saveBlob: async () => 'blob1',
      read: async () => ({ kind: 'event_ticket', confidence: 0.95, company: 'Test Cinemas', event_name: 'Test Film', venue: 'TEST MALL, Abu Dhabi, SCREEN 03', event_start: '2026-06-06T14:10', seats: 'B4, B5', quantity: 2, booking_ref: 'BTEST7Q1X', amount: 52.5, currency: 'AED' }) } as any);
    expect(r.autoCommit[0]?.entity.type).toBe('ticket');
    expect(r.autoCommit[0].entity.data).toMatchObject({ title: 'Test Film', ref: 'BTEST7Q1X', currency: 'AED', ticketsAt: 'email' });
    expect(r.autoCommit[0].entity.data.qr).toBeTruthy();
  });
});
