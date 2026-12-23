// A travel-insurance purchase (fictitious, laid out like a real broker's mails): proposal saved, payment
// received, KYC submitted, then one "policy issued" mail per traveller with that traveller's schedule PDF.
// Result wanted: three policies in Insurance (premium in ₹, cover in US$, PDF attached, marked paid), no bills.
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { commit } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';
import { readPolicy } from '../src/lib/ingest/policy';
import { extractPdfText } from '../src/lib/ingest/pdf';
import type { EngineResult } from '../src/lib/engine';

const pdf = (i: number) => readFileSync(`tests/fixtures/policy_travel_${i}.pdf`).toString('base64');
const mail = (o: { subject: string; body: string; id: string; attach?: { name: string; b64: string }[] }) => [
  'From: Test Broker <noreply@broker.example>', 'To: me@example.com', `Subject: ${o.subject}`, `Message-ID: <${o.id}@broker.example>`, 'Date: Mon, 21 Dec 2026 09:00:00 +0000', 'MIME-Version: 1.0',
  ...(o.attach?.length ? ['Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain; charset=utf-8', '', o.body,
    ...o.attach.flatMap(a => ['--b', `Content-Type: application/pdf; name="${a.name}"`, `Content-Disposition: attachment; filename="${a.name}"`, 'Content-Transfer-Encoding: base64', '', a.b64]), '--b--']
    : ['Content-Type: text/plain; charset=utf-8', '', o.body]), ''
].join('\r\n');
let n = 0;
const ctx = (answer: EngineResult) => ({ channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>(), saveBlob: async () => `blob${++n}`, read: async () => answer, readFile: async () => undefined });
const WORDING = Buffer.from('%PDF-1.4 not a real pdf').toString('base64');

const PAYMENT = 'Hi Test Person One (62 Yrs), Test Person Two (57 Yrs), Test Person Three (25 Yrs), Payment for your TEST ERGO Travel Insurance has been received successfully\nPlan Name: TEST ERGO Travel Explorer Gold\nTransaction Id: 1100000001\nTotal Premium: ₹2456\nSum Insured: $50000\nTravel Duration: 15 Days (08 Jan 2027 - 22 Jan 2027)';

describe('a travel-insurance purchase', () => {
  it('reads each schedule: premium in ₹ (printed with a "`" rupee sign), cover in US$, number, period', async () => {
    const p = readPolicy((await extractPdfText(new Uint8Array(readFileSync('tests/fixtures/policy_travel_2.pdf')), {})).text);
    expect(p).toMatchObject({ kind: 'travel', insurer: 'TEST ERGO', policyNo: '5501 2093 2222 0900 000', premium: 729, currency: 'INR', sumInsured: 50000, sumInsuredCurrency: 'USD', start: '2027-01-08', renewal: '2027-01-22', frequency: 'single' });
  });

  it('ends as three policies in Insurance (each checked in Review, then saved), each paid, with its PDF — and no bills', async () => {
    const d = emptyVault();
    const file = async (raw: string, answer: EngineResult) => {
      const r = await ingestRawEmail(raw, ctx(answer));
      // Policy schedules wait for a look; here the person saves each one as suggested.
      for (const p of [...r.autoCommit, ...r.items.filter(i => i.entity.type === 'policy')]) commit(d, p);
      return r;
    };
    const proposal = await file(mail({ id: 'p1', subject: 'Travel Insurance Proposal Form', body: 'Your Travel Insurance proposal form has been saved successfully\nPlan Name: TEST ERGO Travel Explorer Gold\nTransaction Id: 1100000001\nSum Insured: $50000\nTotal Premium: ₹2456' }), { kind: 'insurance', confidence: 0.8, company: 'Test Broker' });
    expect(proposal.autoCommit).toEqual([]);                                     // a proposal is not a policy
    await file(mail({ id: 'pay1', subject: 'Travel - Payment Success Confirmation', body: PAYMENT }), { kind: 'payment_receipt', confidence: 0.9, company: 'Test Broker', amount: 2456, currency: 'INR' });
    await file(mail({ id: 'kyc1', subject: 'KYC information for your Travel policy submitted to the insurer', body: 'The KYC information for your Travel policy application has been submitted to TEST ERGO' }), { kind: 'insurance', confidence: 0.8 });
    for (const i of [1, 2, 3]) await file(mail({ id: `iss${i}`, subject: `Congratulations! Your Travel Insurance policy has been issued (Ref. ID- 110000000${i})`, body: 'Your Travel Insurance policy copy from TEST ERGO is attached\nPlan Name: TEST ERGO Travel Explorer\nSum Insured: $50000',
      attach: [{ name: `PolicySoftCopy_110000000${i}.pdf`, b64: pdf(i) }, { name: 'PolicyWording.pdf', b64: WORDING }] }), { kind: 'insurance', confidence: 0.9, company: 'Test Broker' });
    expect(d.bills).toEqual([]);
    expect((d.policies ?? []).map(p => [p.policyNo, p.premium, p.currency, p.sumInsured, p.sumInsuredCurrency, p.renewal, !!p.paidOn, !!p.file]).sort()).toEqual([
      ['5501 2093 1111 0900 000', 1184, 'INR', 50000, 'USD', '2027-01-22', true, true],
      ['5501 2093 2222 0900 000', 729, 'INR', 50000, 'USD', '2027-01-22', true, true],
      ['5501 2093 3333 0900 000', 543, 'INR', 50000, 'USD', '2027-01-22', true, true]
    ]);
  });

  it('a premium-due notice (to pay, future date) is still a bill', async () => {
    const r = await ingestRawEmail(mail({ id: 'due1', subject: 'Your health insurance premium is due', body: 'Premium of ₹18,450 for policy 12345678 is due on 15 Jan 2027. Pay now to keep your cover.' }),
      ctx({ kind: 'bill', confidence: 0.9, company: 'Test Health', amount: 18450, currency: 'INR', due_date: '2027-01-15', category: 'insurance' }));
    expect([...r.autoCommit, ...r.items].map(x => x.entity.type)).toEqual(['bill']);
  });
});

describe('repairing insurance mail filed as bills by the older version', () => {
  it('those bills go, their mails are read again (once), other bills stay', async () => {
    const { normalise } = await import('../src/lib/vault');
    const v = emptyVault();
    const src = (id: string, subject: string) => ({ channel: 'email' as const, sender: 'Broker <noreply@broker.example>', subject, messageId: id });
    v.bills.push({ id: 'a', createdAt: '', source: src('<pay1@x>', 'Travel - Payment Success Confirmation'), payee: 'Do Not Reply-Broker', category: 'insurance', amount: 2456, currency: 'INR', paid: true } as any);
    v.bills.push({ id: 'b', createdAt: '', source: src('<iss1@x>', 'Your Travel Insurance policy has been issued'), payee: 'Do Not Reply-Broker', category: 'insurance', amount: 1183.54, currency: 'USD', paid: true } as any);
    v.bills.push({ id: 'c', createdAt: '', source: src('<elec@x>', 'Electricity bill'), payee: 'Test Power', category: 'utility', amount: 230, currency: 'AED', dueDate: '2027-01-05' } as any);
    v.seenMessageIds = ['<pay1@x>', '<iss1@x>', '<elec@x>'];
    v.migrations = [];
    const m = normalise(v);
    expect(m.bills.map(b => b.id)).toEqual(['c']);
    expect(m.seenMessageIds).toEqual(['<elec@x>']);
    expect(m.recheck?.[0].days).toBe(45);
    expect(normalise(m).recheck).toHaveLength(1);           // added once
  });
});
