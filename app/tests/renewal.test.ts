// A renewal receipt for a subscription you already track updates it by itself: new amount (what you
// actually paid, tax included), the new period, and the old period kept in history. Fictitious values.
import { describe, it, expect, beforeAll } from 'vitest';
import { setPdfLoader } from '../src/lib/ingest/pdf';
beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { emptyVault } from '../src/lib/vault';
import { knownItem, settleKnownPending, commit } from '../src/lib/store';
import type { PendingItem, Subscription } from '../src/lib/types';

async function invoicePdf(lines: string[]): Promise<string> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((l, i) => page.drawText(l, { x: 40, y: 760 - i * 18, size: 10, font }));
  return Buffer.from(await doc.save()).toString('base64');
}

const BODY = `Receipt from Anthropic, PBC
AED74.00
Paid on December 10, 2026
Receipt #3901-5521-0042
Dec 10, 2026–Jan 10, 2027
Claude Pro
Qty 1
AED70.48
Subtotal AED70.48
Total excluding tax AED70.48
VAT - United Arab Emirates (5%) AED3.52
Total AED74.00
Amount paid AED74.00
Questions? Visit our support site.`;

const AS_BILL = ['Invoice', 'Invoice number QWERTY12-0004', 'Anthropic, PBC', 'Description Qty Unit price Tax Amount', 'Claude Pro 1 AED70.48 5% AED70.48', 'Price AED70.48'];
const AS_SUB = ['Invoice', 'Receipt from Anthropic, PBC', 'Your Claude Pro subscription renews monthly', 'Description Qty Unit price Tax Amount', 'Claude Pro 1 AED70.48 5% AED70.48', 'Price AED70.48'];
async function mail(lines = AS_BILL, more?: string[]) {
  const pdf = await invoicePdf(lines);
  const pdf2 = more ? await invoicePdf(more) : '';
  return [
    'From: "Anthropic, PBC" <invoice+statements@mail.anthropic.com>',
    'To: someone@example.com',
    'Subject: Your receipt from Anthropic, PBC #3901-5521-0042',
    'Date: Thu, 10 Dec 2026 06:00:00 +0000',
    'Message-ID: <r-3901@mail.anthropic.com>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="B"',
    '', '--B', 'Content-Type: text/plain; charset=utf-8', '', BODY,
    '--B', 'Content-Type: application/pdf; name="Invoice-QWERTY12-0004.pdf"', 'Content-Disposition: attachment; filename="Invoice-QWERTY12-0004.pdf"', 'Content-Transfer-Encoding: base64', '', pdf,
    ...(pdf2 ? ['--B', 'Content-Type: application/pdf; name="Receipt-3901-5521-0042.pdf"', 'Content-Disposition: attachment; filename="Receipt-3901-5521-0042.pdf"', 'Content-Transfer-Encoding: base64', '', pdf2] : []),
    '--B--', ''
  ].join('\r\n');
}
const ctx = () => ({ channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>(), mailboxId: 'm1' });
const tracked = (): Subscription => ({ id: 's1', createdAt: '', source: { channel: 'email' }, merchant: 'Anthropic, PBC', plan: 'Claude Pro', amount: 74, currency: 'AED', cycle: 'monthly', lastCharged: '2026-11-10', validTill: '2026-12-10', renewsOn: '2026-12-10', active: true } as Subscription);

describe('renewal receipt with an invoice PDF', () => {
  it('reads the paid total and the new period from the email, not the pre-tax line in the PDF', async () => {
    const r = await ingestRawEmail(await mail(), ctx());
    const sub = [...r.items, ...r.autoCommit].find(p => p.entity.type === 'subscription')!;
    expect(sub.entity.data).toMatchObject({ merchant: 'Anthropic, PBC', amount: 74, currency: 'AED', cycle: 'monthly', validTill: '2027-01-10' });
    expect(sub.missing).toEqual([]);
  });
  it('when the PDF reads as a subscription at the pre-tax AED 70.48, the paid total from the email wins', async () => {
    const r = await ingestRawEmail(await mail(AS_SUB), ctx());
    const sub = [...r.items, ...r.autoCommit].find(p => p.entity.type === 'subscription')!;
    expect(sub.entity.data).toMatchObject({ amount: 74, currency: 'AED', validTill: '2027-01-10', validEstimated: false });
  });
  it('invoice PDF (reads as a bill) + receipt PDF (amount without currency): one subscription, AED 74, with end date', async () => {
    const receiptNoCur = ['Receipt', 'Receipt from Anthropic, PBC', 'Your Claude Pro subscription renews monthly', 'Claude Pro 1 70.48', 'Amount paid 74.00'];
    const r = await ingestRawEmail(await mail(AS_BILL, receiptNoCur), ctx());
    const all = [...r.items, ...r.autoCommit];
    expect(all.map(p => p.entity.type)).toEqual(['subscription']);
    expect(all[0].entity.data).toMatchObject({ amount: 74, currency: 'AED', validTill: '2027-01-10', cycle: 'monthly' });
  });
  it('is applied without asking when the subscription is already tracked; the old period is kept', async () => {
    const v = emptyVault(); v.subscriptions.push(tracked());
    const r = await ingestRawEmail(await mail(), ctx());
    const p = [...r.items, ...r.autoCommit].find(x => x.entity.type === 'subscription')!;
    expect(knownItem(v, p)).toBe(true);
    const c = commit(v, p)!;
    expect(v.subscriptions).toHaveLength(1);
    expect(v.subscriptions[0]).toMatchObject({ merchant: 'Anthropic, PBC', amount: 74, validTill: '2027-01-10', renewsOn: '2027-01-10' });
    expect(v.subscriptions[0].history?.[0]).toMatchObject({ from: '2026-11-10', to: '2026-12-10', amount: 74 });
    expect(c.title).toBe('Anthropic, PBC renewed');
    expect(c.detail).toContain('previous period ended');
  });
  it('on a phone that has never seen it (e.g. a family member’s), Anthropic is filed as a subscription without Review', async () => {
    const r = await ingestRawEmail(await mail(), ctx());
    expect(r.items).toEqual([]);
    expect(r.autoCommit.map(x => [x.section, x.entity.type])).toEqual([['subscriptions', 'subscription']]);
    expect(r.autoCommit[0].entity.data).toMatchObject({ amount: 74, currency: 'AED', validTill: '2027-01-10' });
  });
});

describe('a renewal already waiting in Review (from before this fix)', () => {
  it('is settled on unlock: pre-tax amount corrected from the document, end date from the cycle', () => {
    const v = emptyVault(); v.subscriptions.push(tracked());
    const stuck: PendingItem = { id: 'p1', source: { channel: 'email', receivedAt: '2026-12-10T06:00:00Z' }, section: 'subscriptions', summary: 'Anthropic, PBC subscription', confidence: 0.6,
      entity: { type: 'subscription', data: { merchant: 'Anthropic, PBC', amount: 70.48, currency: 'AED', cycle: 'unknown', active: true } }, missing: ['validTill'],
      docText: 'Claude Pro 1 AED70.48 5% AED70.48\nTotal AED74.00\nAmount due AED74.00' };
    v.pending.push(stuck);
    expect(settleKnownPending(v)).toBe(1);
    expect(v.pending).toHaveLength(0);
    expect(v.subscriptions[0]).toMatchObject({ amount: 74, validTill: '2027-01-10', validEstimated: true });
    expect(v.updates?.[0].title).toBe('Anthropic, PBC renewed');
  });
  it('“Anthropic” and “Anthropic, PBC” are the same service', () => {
    const v = emptyVault(); v.subscriptions.push({ ...tracked(), merchant: 'Anthropic' });
    const p: PendingItem = { id: 'p2', source: { channel: 'email', receivedAt: '2026-12-10T06:00:00Z' }, section: 'subscriptions', summary: '', confidence: 0.85,
      entity: { type: 'subscription', data: { merchant: 'Anthropic, PBC', amount: 74, currency: 'AED', cycle: 'monthly', validTill: '2027-01-10' } } };
    expect(knownItem(v, p)).toBe(true);
  });
});

describe('moving a Review item to Subscriptions reads the receipt again', () => {
  it('a receipt read as a bill (no date) becomes a subscription with currency, period and amount paid', async () => {
    const { rereadAs } = await import('../src/lib/convert');
    const p: PendingItem = { id: 'p3', source: { channel: 'email', sender: 'Anthropic, PBC <invoice+statements@mail.anthropic.com>', subject: 'Your receipt from Anthropic, PBC #3901-5521-0042', receivedAt: '2026-12-10T06:00:00Z' }, section: 'bills', summary: 'Anthropic, PBC', confidence: 0.6,
      entity: { type: 'bill', data: { payee: 'Anthropic, PBC', amount: 70.48, currency: 'INR', category: 'tax' } }, missing: ['dueDate'], docText: BODY };
    expect(rereadAs(p, 'subscriptions')).toMatchObject({ type: 'subscription', data: { merchant: 'Anthropic, PBC', amount: 74, currency: 'AED', validTill: '2027-01-10', cycle: 'monthly' } });
  });
});
