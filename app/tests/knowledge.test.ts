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
    for (let i = 0; i < 3; i++) absorb(k, { v: 2, domain: 'testbank.example', sender: 'offers@testbank.example', kind: 'promotion' });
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
    expect(own['testbank.example'].tpl?.card_statement.anchors.total_due).toEqual(['total amount due']);
    const r2 = await ingestRawEmail(raw(DEC, 'dec'), { ...base, read: async () => { throw new EngineBusy(); } });
    expect(r2.items).toEqual([]);
    expect(r2.autoCommit[0].entity).toMatchObject({ type: 'card', data: { outstanding: 1204.15, minDue: 60.21, dueDate: '2027-01-25', last4: '4417', currency: 'AED' } });
  });
});

describe('learning v2: tickets, fund transactions, the cross-check', () => {
  const VOX1 = `Booking Confirmed
Movie: Avatar Fire and Ash
Cinema: VOX Cinemas Mall of the Emirates
Show time: 21 Dec 2026, 7:30 PM
Screen 7   Seats: F11, F12
Booking reference: WM4MCMW
Total paid AED 105.00`;
  const VOX2 = VOX1.replace('Avatar Fire and Ash', 'The Testing Game').replace('21 Dec 2026, 7:30 PM', '04 Jan 2027, 9:45 PM').replace('F11, F12', 'H3').replace('WM4MCMW', 'QX7PL2A').replace('105.00', '52.50');
  const AI: EngineResult = { kind: 'event_ticket', confidence: 0.95, company: 'VOX Cinemas', event_name: 'Avatar Fire and Ash', venue: 'VOX Cinemas Mall of the Emirates', event_start: '2026-12-21T19:30', seats: 'F11, F12', booking_ref: 'WM4MCMW', amount: 105 };
  it('a cinema booking learned once is read with no AI next time (name, venue, time, seats, reference, amount)', () => {
    const l = learnFrom(AI, VOX1, 'VOX Cinemas <noreply@voxcinemas.example>', 'Your booking is confirmed')!;
    expect(l.anchors).toMatchObject({ event_name: 'movie', venue: 'cinema', event_start: 'show time', seats: 'seats', booking_ref: 'booking reference', amount: 'total paid' });
    for (const secret of ['Avatar', 'WM4MCMW', 'F11', '105', '2026']) expect(JSON.stringify(l)).not.toContain(secret);
    const k: Record<string, DomainKnowledge> = {}; absorb(k, l);
    expect(readWithKnowledge(k['voxcinemas.example'], { from: 'noreply@voxcinemas.example', subject: 'Your booking is confirmed', text: VOX2 })).toMatchObject({
      kind: 'event_ticket', event_name: 'The Testing Game', venue: 'VOX Cinemas Mall of the Emirates', event_start: '2027-01-04T21:45', seats: 'H3', booking_ref: 'QX7PL2A', amount: 52.5, event_kind: 'movie' });
  });
  it('the cross-check: a value the AI got wrong is not learned (only labels that re-read the mail to the same value)', () => {
    const wrong = { ...AI, booking_ref: 'ZZZ999', amount: 999 };
    const l = learnFrom(wrong, VOX1, 'VOX <noreply@voxcinemas.example>')!;
    expect(l.anchors?.booking_ref).toBeUndefined();
    expect(l.anchors?.amount).toBeUndefined();
    expect(l.anchors?.event_name).toBe('movie');
  });
  it('a fund transaction learned once is read with no AI next time', () => {
    const T1 = `Transaction Confirmation
Scheme Name: Test Bluechip Fund - Direct Growth
Folio No: 1234567/89
Amount: Rs. 5,000.00
NAV: 45.6789
Units allotted: 109.461
Transaction date: 10-Dec-2026`;
    const T2 = T1.replace('5,000.00', '10,000.00').replace('45.6789', '46.0100').replace('109.461', '217.344').replace('10-Dec-2026', '10-Jan-2027');
    const l = learnFrom({ kind: 'investment', confidence: 0.9, fund_scheme: 'Test Bluechip Fund - Direct Growth', folio: '1234567/89', amount: 5000, nav: 45.6789, units: 109.461, txn_date: '2026-12-10' }, T1, 'Test AMC <service@testamc.example>')!;
    expect(l.anchors).toMatchObject({ fund_scheme: 'scheme name', units: 'units allotted', nav: 'nav', txn_date: 'transaction date' });
    const k: Record<string, DomainKnowledge> = {}; absorb(k, l);
    expect(readWithKnowledge(k['testamc.example'], { from: 'service@testamc.example', subject: 'Transaction', text: T2 })).toMatchObject({ kind: 'investment', fund_scheme: 'Test Bluechip Fund - Direct Growth', units: 217.344, nav: 46.01, amount: 10000, txn_date: '2027-01-10' });
  });
});
