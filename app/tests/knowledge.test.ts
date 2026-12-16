// Navras Knowledge: a company's format is learned from one engine read (labels only, never values)
// and reads the next mail from that company with no AI. Fictitious senders and figures.
import { describe, it, expect } from 'vitest';
import { learnFrom, absorb, readWithKnowledge, merged, type DomainKnowledge } from '../src/lib/knowledge';
import type { EngineResult } from '../src/lib/engine';

const NOV = `Testbank UAE Credit Card Statement
Card Number 5412 XXXX XXXX 4417
Statement Date 30/11/2026      Payment Due Date 25/12/2026
Credit Limit AED 45,000.00     Available Credit Limit AED 38,212.40
Total Amount Due AED 6,787.60
Minimum Amount Due AED 339.38
Dear Asha Testperson, thank you for banking with us.`;
const DEC = NOV.replace('30/11/2026', '31/12/2026').replace('25/12/2026', '25/01/2027').replace('6,787.60', '1,204.15').replace('339.38', '60.21');
const READ: EngineResult = { kind: 'card_statement', confidence: 0.95, company: 'Testbank UAE', currency: 'AED', card_last4: '4417', total_due: 6787.6, minimum_due: 339.38, due_date: '2026-12-25', statement_date: '2026-11-30', credit_limit: 45000, available_limit: 38212.4 };
const FROM = 'Testbank <estatements@testbank.example>';

describe('learning a format', () => {
  const l = learnFrom(READ, NOV, FROM)!;
  it('keeps labels only — no amounts, dates, card digits or names', () => {
    expect(l).toMatchObject({ domain: 'testbank.example', sender: 'estatements@testbank.example', kind: 'card_statement', company: 'Testbank UAE' });
    expect(l.anchors).toEqual({ total_due: 'total amount due', minimum_due: 'minimum amount due', credit_limit: 'credit limit', available_limit: 'available credit limit', due_date: 'payment due date', statement_date: 'statement date' });
    const s = JSON.stringify(l);
    for (const secret of ['6787', '6,787', '4417', '2026', 'Asha', '339']) expect(s).not.toContain(secret);
  });
  it('never learns from personal senders or personal mail', () => {
    expect(learnFrom(READ, NOV, 'Asha <asha.test@gmail.com>')).toBeUndefined();
    expect(learnFrom({ kind: 'personal', confidence: 0.9 }, 'hi', FROM)).toBeUndefined();
  });
  it('reads the next month’s statement with no AI, every value taken from the mail', () => {
    const k: Record<string, DomainKnowledge> = {};
    absorb(k, l);
    const r = readWithKnowledge(k['testbank.example'], { from: FROM, subject: 'Your statement', text: DEC })!;
    expect(r).toMatchObject({ kind: 'card_statement', company: 'Testbank UAE', total_due: 1204.15, minimum_due: 60.21, due_date: '2027-01-25', statement_date: '2026-12-31', credit_limit: 45000, currency: 'AED', card_last4: '4417' });
  });
  it('when a needed value is missing, it is left to the engine', () => {
    const k: Record<string, DomainKnowledge> = {}; absorb(k, l);
    expect(readWithKnowledge(k['testbank.example'], { from: FROM, subject: 'Statement', text: DEC.replace(/Total Amount Due.*\n/, '') })).toBeUndefined();
  });
  it('a sender that only ever sends promotions is filed away without AI — unless the subject is a bill', () => {
    const k: Record<string, DomainKnowledge> = {};
    for (let i = 0; i < 3; i++) absorb(k, { v: 1, domain: 'testbank.example', sender: 'offers@testbank.example', kind: 'promotion' });
    const d = k['testbank.example'];
    expect(readWithKnowledge(d, { from: 'Offers <offers@testbank.example>', subject: '0% instalments this weekend', text: 'Enjoy offers' })?.kind).toBe('promotion');
    expect(readWithKnowledge(d, { from: 'Offers <offers@testbank.example>', subject: 'Your statement is ready', text: 'x' })).toBeUndefined();
    expect(readWithKnowledge(d, { from: 'Other <news@testbank.example>', subject: 'Hello', text: 'x' })).toBeUndefined();
  });
  it('shared and own knowledge combine', () => {
    const own: Record<string, DomainKnowledge> = {}; absorb(own, l);
    const shared: DomainKnowledge = { senders: { 'offers@testbank.example': { promotion: 5 } }, tpl: { bill: { company: 'Testbank', anchors: { amount: 'amount due', due_date: 'due date' } } } };
    const m = merged(shared, own['testbank.example'])!;
    expect(Object.keys(m.tpl!).sort()).toEqual(['bill', 'card_statement']);
    expect(m.senders!['offers@testbank.example'].promotion).toBe(5);
  });
});

describe('bills with the label on the line above', () => {
  it('learns and reads it', () => {
    const t1 = 'Test Telecom\nAccount 55512\nAmount due\nAED 230.00\nDue date\n25 Dec 2026\nThank you.';
    const l = learnFrom({ kind: 'bill', confidence: 0.9, company: 'Test Telecom', amount: 230, due_date: '2026-12-25' }, t1, 'Test Telecom <billing@telecom.example>')!;
    expect(l.anchors).toEqual({ amount: 'amount due', due_date: 'due date' });
    const k: Record<string, DomainKnowledge> = {}; absorb(k, l);
    const r = readWithKnowledge(k['telecom.example'], { from: 'billing@telecom.example', subject: 'Your bill', text: t1.replace('230.00', '245.50').replace('25 Dec 2026', '25 Jan 2027') })!;
    expect(r).toMatchObject({ kind: 'bill', amount: 245.5, due_date: '2027-01-25', company: 'Test Telecom' });
  });
});

import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { EngineBusy } from '../src/lib/engine';
const raw = (body: string, id: string) => ['From: Testbank <estatements@testbank.example>', 'To: me@example.com', 'Subject: Your credit card statement', `Message-ID: <${id}@testbank.example>`, 'Date: Wed, 02 Dec 2026 08:00:00 +0000', 'Content-Type: text/plain; charset=utf-8', '', body, ''].join('\r\n');

describe('end to end', () => {
  it('month 1 is read by the engine and its format learned; month 2 is filed with the engine down', async () => {
    const own: Record<string, DomainKnowledge> = {};
    const base = { channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>(), saveBlob: async () => 'b',
      knowledge: async (m: { from?: string; subject?: string; text: string }) => readWithKnowledge(own['testbank.example'], m),
      learn: (l: any) => absorb(own, l) };
    const r1 = await ingestRawEmail(raw(NOV, 'nov'), { ...base, read: async () => READ });
    expect(r1.autoCommit[0].entity.data.outstanding).toBe(6787.6);
    expect(own['testbank.example'].tpl?.card_statement.anchors.total_due).toBe('total amount due');
    const r2 = await ingestRawEmail(raw(DEC, 'dec'), { ...base, read: async () => { throw new EngineBusy(); } });
    expect(r2.items).toEqual([]);
    expect(r2.autoCommit[0].entity).toMatchObject({ type: 'card', data: { outstanding: 1204.15, minDue: 60.21, dueDate: '2027-01-25', last4: '4417', currency: 'AED' } });
  });
});
