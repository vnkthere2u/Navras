// Navras's engine on the phone: its answers are used only after they pass the proof and common-sense
// checks. The engine itself is mocked here (it runs on the relay); fictitious values throughout.
import { describe, it, expect } from 'vitest';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { checkResult, type EngineResult } from '../src/lib/engine';

const mail = (o: { from: string; subject: string; body: string; id?: string; attach?: { name: string; mime: string; b64: string } }) => [
  `From: ${o.from}`, 'To: me@example.com', `Subject: ${o.subject}`, `Message-ID: <${o.id ?? Math.random().toString(36).slice(2)}@example.com>`, 'Date: Wed, 02 Dec 2026 08:00:00 +0000', 'MIME-Version: 1.0',
  ...(o.attach ? ['Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain; charset=utf-8', '', o.body, '--b', `Content-Type: ${o.attach.mime}; name="${o.attach.name}"`, `Content-Disposition: attachment; filename="${o.attach.name}"`, 'Content-Transfer-Encoding: base64', '', o.attach.b64, '--b--']
    : ['Content-Type: text/plain; charset=utf-8', '', o.body]), ''
].join('\r\n');
const ctx = (answer: EngineResult | undefined, extra: Record<string, unknown> = {}) => ({ channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>(), read: async () => answer, saveBlob: async () => 'blob1', ...extra });

const STATEMENT = `Citibank UAE Credit Card Statement
Card Number 5412 XXXX XXXX 4417
Statement Date 30/11/2026      Payment Due Date 25/12/2026
Credit Limit AED 45,000.00     Available Credit Limit AED 38,212.40
Total Amount Due AED 6,787.60
Minimum Amount Due AED 339.38`;
const CITI: EngineResult = { kind: 'card_statement', confidence: 0.95, company: 'Citibank UAE', currency: 'AED', card_last4: '4417', total_due: 6787.6, minimum_due: 339.38, due_date: '2026-12-25', statement_date: '2026-11-30', credit_limit: 45000, available_limit: 38212.4 };

describe('a card statement from a bank never seen before', () => {
  it('is filed straight into Cards when every figure is found in the statement', async () => {
    const r = await ingestRawEmail(mail({ from: 'Citibank <estatements@citibank.ae>', subject: 'Your Citi Credit Card e-Statement', body: STATEMENT }), ctx(CITI));
    expect(r.items).toEqual([]);
    expect(r.autoCommit).toHaveLength(1);
    expect(r.autoCommit[0].entity).toMatchObject({ type: 'card', data: { institution: 'Citibank', last4: '4417', outstanding: 6787.6, minDue: 339.38, dueDate: '2026-12-25', statementDate: '2026-11-30', currency: 'AED', limit: 45000 } });
    expect(r.autoCommit[0].summary).toContain('••4417');
  });
  it('an invented figure is thrown out; the statement waits in Review with what was found and what is missing', async () => {
    const r = await ingestRawEmail(mail({ from: 'Citibank <estatements@citibank.ae>', subject: 'Your Citi Credit Card e-Statement', body: STATEMENT }), ctx({ ...CITI, total_due: 9999.99, due_date: '2026-12-28' }));
    expect(r.autoCommit).toEqual([]);
    expect(r.items).toHaveLength(1);
    const d = r.items[0];
    expect(d.entity.data.outstanding).toBeUndefined();
    expect(d.missing).toEqual(['outstanding', 'dueDate']);
    expect(d.note).toMatch(/Couldn’t find the amount due or the due date/);
  });
  it('figures that don’t make sense together: the doubtful one is left out', async () => {
    const r = await ingestRawEmail(mail({ from: 'Citibank <estatements@citibank.ae>', subject: 'Statement', body: STATEMENT }), ctx({ ...CITI, total_due: 339.38, minimum_due: 6787.6 }));
    expect(r.autoCommit).toEqual([]);
    expect(r.items[0].entity.data.outstanding).toBe(339.38);
    expect(r.items[0].entity.data.minDue).toBeUndefined();
    expect(r.items[0].note).toMatch(/minimum due is more than the total due/);
  });
});

describe('noise never reaches Review', () => {
  it('a bank promotion is filed away (restorable), not shown', async () => {
    const r = await ingestRawEmail(mail({ from: 'Emirates NBD <offers@emiratesnbd.com>', subject: '0% instalments this weekend only!', body: 'Enjoy 0% on purchases above AED 1,000. Offer valid till 15 Dec 2026. Unsubscribe.' }), ctx({ kind: 'promotion', confidence: 0.98, company: 'Emirates NBD' }));
    expect(r.items).toEqual([]);
    expect(r.autoCommit).toEqual([]);
    expect(r.ignored).toBe(1);
    expect(r.ignoredItems?.[0].summary).toMatch(/: 0% instalments this weekend only!$/);   // filed away (here without even asking the engine)
  });
  it('…even from a sender you track (their bills still come through)', async () => {
    const r = await ingestRawEmail(mail({ from: 'Shop <news@shop.example>', subject: 'Your weekly picks', body: 'New arrivals this week.' }), ctx({ kind: 'promotion', confidence: 0.9 }, { senders: [{ sender: 'shop.example', decision: 'track' }] }));
    expect(r.ignored).toBe(1);
    expect(r.items).toEqual([]);
  });
});

describe('personal documents', () => {
  it('files that are none of the known documents are kept as a note with them, without asking', async () => {
    const r = await ingestRawEmail(mail({ from: 'Test Person <test.person@gmail.com>', subject: 'docs', body: 'Passport and visa copies for records.', attach: { name: 'passport.jpg', mime: 'image/jpeg', b64: Buffer.from('fake-jpeg').toString('base64') } }), ctx({ kind: 'personal', confidence: 0.9, title: 'Passport and visa copies', summary: 'Passport and visa copies for records' }));
    expect(r.items).toEqual([]);
    expect(r.autoCommit[0].entity.type).toBe('note');
    expect(r.autoCommit[0].entity.data).toMatchObject({ title: 'docs', body: expect.stringContaining('Passport and visa copies for records.'), files: [{ blobId: 'blob1', name: 'passport.jpg' }] });
  });
});

describe('bills and subscriptions', () => {
  it('an Arabic/English utility bill is filed into Bills', async () => {
    const body = 'Dear customer, your bill for account 2003456789 for November 2026 is AED 845.20. Please pay by 20/12/2026. المبلغ المستحق ٨٤٥٫٢٠ درهم';
    const r = await ingestRawEmail(mail({ from: 'DEWA <noreply@dewa.gov.ae>', subject: 'Your DEWA bill', body }), ctx({ kind: 'bill', confidence: 0.95, company: 'DEWA', currency: 'AED', amount: 845.2, due_date: '2026-12-20', category: 'utility', reference: '2003456789' }));
    expect(r.autoCommit[0].entity).toMatchObject({ type: 'bill', data: { payee: 'DEWA', amount: 845.2, dueDate: '2026-12-20', category: 'utility', currency: 'AED', reference: '2003456789' } });
  });
  it('without the engine, the built-in readers work as before', async () => {
    const r = await ingestRawEmail(mail({ from: 'Citibank <estatements@citibank.ae>', subject: 'Your Citi Credit Card e-Statement', body: STATEMENT }), ctx(undefined));
    expect([...r.items, ...r.autoCommit][0].entity.type).toBe('card');
  });
});

describe('the proof check', () => {
  it('finds amounts written with commas, without, or in Arabic digits; and dates in any common form', () => {
    const t = 'Total AED 6,787.60 · min 339.38 · المبلغ ٨٤٥٫٢٠ · due 25 Dec 2026 · statement 30/11/2026';
    const c = checkResult({ kind: 'card_statement', confidence: 1, total_due: 6787.6, minimum_due: 339.38, amount: 845.2, due_date: '2026-12-25', statement_date: '2026-11-30' }, t, '2026-12-01');
    expect(c.dropped).toEqual([]);
    expect(checkResult({ kind: 'bill', confidence: 1, amount: 123.45, due_date: '2026-12-26' }, t, '2026-12-01').dropped).toEqual(['amount', 'due_date']);
  });
});

import { resortPending } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';

describe('clean-up of what is already waiting in Review', () => {
  it('promotions leave Review; a statement it can now read is filed; anything uncertain stays', async () => {
    const v = emptyVault();
    v.settings.relayUrl = 'https://relay.example';
    v.mailboxes.push({ id: 'mb', alias: 'abc@navras.org', relayToken: 't', address: 'me@example.com' } as any);
    const src = (subject: string, sender: string) => ({ channel: 'email' as const, mailboxId: 'mb', sender, subject, receivedAt: '2026-12-02T08:00:00Z' });
    v.pending.push(
      { id: 'p1', source: src('Mega sale!', 'Shop <deals@shop.example>'), section: 'notes', summary: 'Couldn’t tell what this is: Mega sale!', confidence: 0.2, entity: { type: 'note', data: { title: 'Mega sale!', body: '50% off everything' } } },
      { id: 'p2', source: src('Your Citi Credit Card e-Statement', 'Citibank <estatements@citibank.ae>'), section: 'money', summary: 'Citibank card statement', confidence: 0.55, missing: ['outstanding', 'dueDate'], docText: STATEMENT, entity: { type: 'card', data: { institution: 'Citibank', kind: 'credit_card' } } },
      { id: 'p3', source: src('Something', 'X <a@x.example>'), section: 'bills', summary: 'X', confidence: 0.5, missing: ['amount'], entity: { type: 'bill', data: { payee: 'X' } } }
    );
    const answers: Record<string, EngineResult> = {
      'Mega sale!': { kind: 'promotion', confidence: 0.97 },
      'Your Citi Credit Card e-Statement': CITI,
      Something: { kind: 'bill', confidence: 0.8, company: 'X', amount: 120.5 }    // 120.5 is not in the text: dropped
    };
    const get = () => ({ data: v, update: async (fn: (d: typeof v) => void) => fn(v) }) as any;
    await resortPending(get, () => async inp => answers[inp.subject!]);
    expect(v.pending.map(p => p.id)).toEqual(['p3']);
    expect(v.pending[0].checked).toBe(true);
    expect(v.ignored?.[0].summary).toBe('Promotion: Mega sale!');
    expect(v.cards[0]).toMatchObject({ institution: 'Citibank', last4: '4417', outstanding: 6787.6, dueDate: '2026-12-25' });
  });
});

import { commit } from '../src/lib/store';
import { normalise } from '../src/lib/vault';

describe('travel emails are only kept when they are useful', () => {
  const BP = { from: 'Air Arabia <webcheckin@airarabia.example>', subject: 'Air Arabia boarding pass confirmation',
    body: 'We are pleased to confirm your check-in for the following flight(s): Flight no: 3L167 Route: CCU to AUH. Departure 22/11/2026 03:20. Booking reference KR4MVT.',
    attach: { name: 'Boarding pass-CCU-AUH-KR4MVT.pdf', mime: 'application/pdf', b64: Buffer.from('%PDF-fake').toString('base64') } };
  const answer: EngineResult = { kind: 'travel', confidence: 0.95, company: 'Air Arabia', travel_type: 'boarding_pass', flight_number: '3L167', from_airport: 'CCU', to_airport: 'AUH', depart: '2026-11-22T03:20', pnr: 'KR4MVT' };
  it('a boarding pass for a past flight is attached to the trip you have, with the PDF; no new card', async () => {
    const r = await ingestRawEmail(mail(BP), ctx(answer));
    const v = emptyVault();
    v.trips.push({ id: 't1', createdAt: '', source: { channel: 'email' }, mode: 'flight', title: 'CCU → AUH', start: '2026-11-22T03:20', pnr: 'KR4MVT', legs: [{ from: 'CCU', to: 'AUH', depart: '2026-11-22T03:20', number: '3L167' }] } as any);
    for (const p of r.autoCommit) commit(v, p);
    expect(v.trips).toHaveLength(1);
    expect(v.trips[0].files?.map(f => f.name)).toEqual(['Boarding pass-CCU-AUH-KR4MVT.pdf']);
  });
  it('…and with no matching trip, it is not added at all', async () => {
    const r = await ingestRawEmail(mail(BP), ctx(answer));
    const v = emptyVault();
    for (const p of r.autoCommit) commit(v, p);
    expect(v.trips).toEqual([]);
  });
  it('an upcoming flight becomes a real trip card: route, flight, reference, boarding pass', async () => {
    const future = { ...BP, body: BP.body.replace('22/11/2026', '22/01/2027') };
    const r = await ingestRawEmail(mail(future), ctx({ ...answer, depart: '2027-01-22T03:20' }));
    const v = emptyVault();
    for (const p of r.autoCommit) commit(v, p);
    expect(v.trips[0]).toMatchObject({ title: 'CCU → AUH', number: '3L167', pnr: 'KR4MVT', legs: [{ from: 'CCU', to: 'AUH', depart: '2027-01-22T03:20' }], files: [{ name: 'Boarding pass-CCU-AUH-KR4MVT.pdf' }] });
  });
  it('a travel email with nothing in it (no route, flight or reference) is filed away', async () => {
    const r = await ingestRawEmail(mail({ from: 'Air Arabia <news@airarabia.example>', subject: 'Get ready for your trip', body: 'Add extra baggage and pick your seat now.' }), ctx({ kind: 'travel', confidence: 0.8, company: 'Air Arabia', travel_type: 'reminder' }));
    expect([...r.items, ...r.autoCommit]).toEqual([]);
    expect(r.ignored).toBe(1);
  });
  it('empty travel cards made by older versions are cleaned up; your own trips stay', () => {
    const v = emptyVault();
    v.trips.push({ id: 'e', createdAt: '', source: { channel: 'email' }, mode: 'flight', title: 'Air Arabia boarding pass confirmation', start: '2026-11-22' } as any, { id: 'm', createdAt: '', source: { channel: 'manual' }, mode: 'flight', title: 'Goa', start: '2027-02-01' } as any);
    expect(normalise(v).trips.map(t => t.id)).toEqual(['m']);
  });
});

import { dominantCurrency } from '../src/lib/money';

describe('tickets for movies and events', () => {
  const CINEMA = { from: 'ticket@starcinemas.example.ae', subject: 'Purchase Confirmation',
    body: 'Booking Id - 71DCDCTEST Yeh Prem Mol Liya November 28, 2026 19:45 PM AL WAHDA MALL, 3rd Floor - Abu Dhabi SCREEN 05 STAR PLUS - A6, A7 AMOUNT PAID - AED 52.50',
    attach: { name: 'qrcode.png', mime: 'image/png', b64: Buffer.from('fake-png').toString('base64') } };
  const ANSWER: EngineResult = { kind: 'event_ticket', confidence: 0.95, company: 'Star Cinemas', event_name: 'Yeh Prem Mol Liya', venue: 'Al Wahda Mall, Abu Dhabi, Screen 05', event_start: '2026-11-28T19:45', seats: 'A6, A7', quantity: 2, booking_ref: '71DCDCTEST', tickets_where: 'email', event_kind: 'movie', amount: 52.5, currency: 'AED' };
  it('a cinema booking becomes a ticket with the QR code, not a shopping order', async () => {
    const r = await ingestRawEmail(mail(CINEMA), ctx({ ...ANSWER, amount: 95 }));   // the engine's sum is wrong: the paid line wins
    expect(r.items).toEqual([]);
    expect(r.autoCommit[0].entity).toMatchObject({ type: 'ticket', data: { kind: 'movie', title: 'Yeh Prem Mol Liya', start: '2026-11-28T19:45', seats: 'A6, A7', ref: '71DCDCTEST', amount: 52.5, currency: 'AED', qr: { name: 'qrcode.png' } } });
  });
  it('a later email for the same booking fills in the same ticket', async () => {
    const v = emptyVault();
    commit(v, (await ingestRawEmail(mail(CINEMA), ctx({ ...ANSWER, seats: undefined }))).autoCommit[0]);
    commit(v, (await ingestRawEmail(mail({ ...CINEMA, subject: 'Your tickets' }), ctx(ANSWER))).autoCommit[0]);
    expect(v.tickets).toHaveLength(1);
    expect(v.tickets![0].seats).toBe('A6, A7');
  });
  it('event tickets that were filed as orders move to Tickets and are read again', () => {
    const v = emptyVault();
    v.orders = [
      { id: 'o1', createdAt: '', source: { channel: 'email', subject: 'Purchase Confirmation', messageId: 'm1' }, merchant: 'Star Cinemas', items: 'Yeh Prem Mol Liya, 2 tickets', orderId: '71DCDCTEST', status: 'ordered', statusAt: '', history: [] },
      { id: 'o2', createdAt: '', source: { channel: 'email', subject: 'Booking Confirmed: Get Ready for Sitar Night 2027 in Dubai! - Order 35195159', messageId: 'm2' }, merchant: 'Platinumlist', items: '2 x Silver L1 tickets, 1 x Refund protection', orderId: '35195159', status: 'ordered', statusAt: '', history: [] },
      { id: 'o3', createdAt: '', source: { channel: 'email' }, merchant: 'Amazon', items: 'USB cable', status: 'shipped', statusAt: '', history: [] }
    ] as any;
    v.seenMessageIds = ['m1', 'm2', 'm9'];
    const w = normalise(v);
    expect(w.orders!.map(o => o.id)).toEqual(['o3']);
    expect(w.tickets!.map(t => [t.title, t.kind, t.ref])).toEqual([['Yeh Prem Mol Liya', 'movie', '71DCDCTEST'], ['Sitar Night 2027', 'other', '35195159']]);
    expect(w.seenMessageIds).toEqual(['m9']);
  });
});

describe('currency', () => {
  it('bare numbers from a UAE sender are dirhams, not rupees', () => {
    expect(dominantCurrency('Total amount due 10,266.00 Minimum 1,968.00', 'Mawarid <estatements@mawarid.ae>')).toBe('AED');
    expect(dominantCurrency('Total amount due 10,266.00', 'HDFC <alerts@hdfcbank.net>')).toBe('INR');
  });
  it('cards saved in rupees from a UAE sender are corrected', () => {
    const v = emptyVault();
    v.cards.push({ id: 'c', createdAt: '', source: { channel: 'email', sender: 'Mawarid Card Statement <estatements@mawarid.ae>' }, institution: 'Mawarid', outstanding: 10266, currency: 'INR' } as any);
    expect(normalise(v).cards[0].currency).toBe('AED');
  });
});

describe('dates printed without a year', () => {
  it('an event on "Sat 30 Jan, 20:00" keeps its date; an invented one is dropped', () => {
    const t = 'Sitar Night Sat 30 Jan, 20:00 Coca-Cola Arena, Dubai Order number: 35195159';
    expect(checkResult({ kind: 'event_ticket', confidence: 1, event_start: '2027-01-30T20:00', booking_ref: '35195159' }, t).dropped).toEqual([]);
    expect(checkResult({ kind: 'event_ticket', confidence: 1, event_start: '2027-02-14T20:00' }, t).dropped).toEqual(['event_start']);
  });
});

describe('where the entry QR / ticket is in the mail', () => {
  const ans: EngineResult = { kind: 'event_ticket', confidence: 0.95, company: 'VOX Cinemas', event_name: 'The Forest Film', venue: 'Reem Mall - Abu Dhabi, Cinema 5', event_start: '2027-01-27T16:50', seats: 'D-7, D-6', quantity: 2, booking_ref: 'WM4TEST', event_kind: 'movie' };
  it('VOX: the inline image the body shows as "QR Code" (cid:barcode, no file name) is the QR', async () => {
    const gif = Buffer.from('GIF89a-fake').toString('base64');
    const raw = ['From: VOX Cinemas <tickets@vox.example>', 'To: me@example.com', 'Subject: Your Ticket To: The Forest Film', 'Message-ID: <v1@vox.example>', 'Date: Sun, 27 Dec 2026 11:28:38 +0000', 'MIME-Version: 1.0',
      'Content-Type: multipart/related; boundary="r"', '', '--r', 'Content-Type: text/html; charset=utf-8', '',
      '<p>Your Ticket</p><img src="cid:barcode" alt="QR Code" width="94"><p><b>WM4TEST</b></p><p>The Forest Film</p><p>When: 4:50pm Wednesday, 27 January 2027</p><p>Your seats: D-7, D-6</p><p>Order Total: 46.00 AED</p>',
      '--r', 'Content-Type: image/gif', 'Content-ID: <barcode>', 'Content-Disposition: inline', 'Content-Transfer-Encoding: base64', '', gif, '--r--', ''].join('\r\n');
    const r = await ingestRawEmail(raw, ctx(ans));
    expect(r.autoCommit[0].entity.data.qr).toMatchObject({ name: 'qr-code.png', mime: 'image/gif' });
    expect(r.autoCommit[0].entity.data.ticketsAt).toBe('email');
  });
  it('Platinumlist: ticket PDFs are the tickets, tax invoices are kept separately', async () => {
    const pdf = Buffer.from('%PDF-1.4 fake').toString('base64');
    const part = (name: string) => [`--b`, `Content-Type: application/octet-stream; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, 'Content-Transfer-Encoding: base64', '', pdf];
    const raw = ['From: Platinumlist <notifications@tickets.example>', 'To: me@example.com', 'Subject: Your electronic ticket and payment receipt 32670000 for Race Night, 7 Mar', 'Message-ID: <p1@pl.example>', 'Date: Thu, 05 Mar 2026 11:00:16 +0000', 'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="b"', '', '--b', 'Content-Type: text/plain; charset=utf-8', '', 'Thank you for your purchase. ORDER: 32670000. Race Night, 7 Mar 2026 19:00, Abu Dhabi Turf Club.',
      ...part('32670000-tax-invoice1.pdf'), ...part('Your electronic ticket 1/2.pdf'), ...part('Your electronic ticket 2/2.pdf'), '--b--', ''].join('\r\n');
    const r = await ingestRawEmail(raw, ctx({ kind: 'event_ticket', confidence: 0.95, company: 'Platinumlist', event_name: 'Race Night', venue: 'Abu Dhabi Turf Club', event_start: '2026-03-07T19:00', booking_ref: '32670000', tickets_where: 'app', event_kind: 'sports' }));
    const d = r.autoCommit[0].entity.data;
    expect(d.files.map((f: { name: string }) => f.name)).toEqual(['32670000-tax-invoice1.pdf', 'Your electronic ticket 1/2.pdf', 'Your electronic ticket 2/2.pdf']);
    expect(d.ticketsAt).toBe('attachment');
  });
});

import { extractGeneric } from '../src/lib/ingest/extract';

describe('movies and events are never trips', () => {
  it('without the engine, a cinema booking is read as a ticket, not a flight', () => {
    const g = extractGeneric('Star Cinemas <ticket@cinema.example>', 'Purchase Confirmation', 'Booking Id - 71DCTEST We look forward to seeing you at the movies! Yeh Prem Mol Liya November 28, 2026 19:45 PM SCREEN 05 seats A6, A7', '2026-11-28', 'travel')!;
    expect(g.entity.type).toBe('ticket');
    expect(g.entity.data).toMatchObject({ kind: 'movie', ref: '71DCTEST', start: '2026-11-28' });
  });
  it('a cinema booking saved earlier as a trip moves to Tickets', () => {
    const v = emptyVault();
    v.trips.push({ id: 't', createdAt: '', source: { channel: 'email', sender: 'ticket@starcinemas.example', messageId: 'mt' }, mode: 'flight', title: 'Yeh Prem Mol Liya', carrier: 'Star Cinemas', start: '2027-01-10', pnr: 'X1' } as any,
      { id: 'p', createdAt: '', source: { channel: 'email', sender: 'ticket@starcinemas.example', messageId: 'mp' }, mode: 'flight', title: 'Starcinemas', carrier: 'Starcinemas', start: '2026-12-15' } as any,
      { id: 'f', createdAt: '', source: { channel: 'email' }, mode: 'flight', title: 'CCU → AUH', start: '2027-01-12', pnr: 'AB12CD' } as any);
    v.seenMessageIds = ['mt', 'mp'];
    const w = normalise(v);
    expect(w.trips.map(t => t.id)).toEqual(['f']);
    // A named movie moves; a card named only after the cinema is dropped and its email read again.
    expect(w.tickets?.map(t => [t.title, t.kind])).toEqual([['Yeh Prem Mol Liya', 'movie']]);
    expect(w.seenMessageIds).toEqual(['mt']);
    expect(w.recollect).toBe(31);
  });
});

import { EngineBusy } from '../src/lib/engine';
describe('streamlined: nothing to sort by hand', () => {
  it('engine at capacity: the mail is not read the basic way — it waits (throws, so it is not removed from the relay)', async () => {
    const busy = { ...ctx(undefined), read: async () => { throw new EngineBusy(); } };
    await expect(ingestRawEmail(mail({ from: 'Test Telecom <billing@telecom.example>', subject: 'Your bill', body: 'Amount due AED 230.00 by 25 Dec 2026' }), busy)).rejects.toBeInstanceOf(EngineBusy);
  });
  it('mail the engine sees as not worth tracking is filed away, never left in Review', async () => {
    for (const kind of ['other', 'personal', 'newsletter', 'security_alert'] as const) {
      const r = await ingestRawEmail(mail({ from: 'Someone <a@b.example>', subject: 'Hello', body: 'Just checking in about the weekend.' }), ctx({ kind, confidence: 0.4 } as any));
      expect(r.items, kind).toEqual([]);
      expect(r.ignored, kind).toBe(1);
    }
  });
  it('an engine-read mail the basic reader could not place is filed away, not "Couldn’t tell what this is"', async () => {
    const r = await ingestRawEmail(mail({ from: 'Club <hello@club.example>', subject: 'Membership update', body: 'Our clubhouse opening hours change next week.' }), ctx({ kind: 'insurance', confidence: 0.5 } as any));
    expect(r.items).toEqual([]);
    expect(r.autoCommit).toEqual([]);          // the basic reader's guess ("Club subscription") is not trusted over the engine
    expect(r.ignored).toBe(1);
  });
});

describe('AI only when needed', () => {
  it('mail with no sign of anything to track never reaches the engine', async () => {
    let calls = 0;
    const r = await ingestRawEmail(mail({ from: 'Weekly Digest <hello@digest.example>', subject: 'Five reads for your weekend', body: 'Our favourite stories this week, picked for you. Enjoy!' }), ctx({ kind: 'newsletter', confidence: 0.9 }, { read: async () => { calls++; return { kind: 'newsletter', confidence: 0.9 }; } }));
    expect(calls).toBe(0);
    expect(r.items).toEqual([]);
    expect(r.ignored).toBe(1);
  });
  it('a bill does reach the engine', async () => {
    let calls = 0;
    await ingestRawEmail(mail({ from: 'Test Telecom <billing@telecom.example>', subject: 'Your bill is ready', body: 'Amount due AED 230.00 by 25 Dec 2026.' }), ctx(undefined, { read: async () => { calls++; return { kind: 'bill', confidence: 0.9, amount: 230, due_date: '2026-12-25' }; } }));
    expect(calls).toBe(1);
  });
});

describe('stricter filing (cases seen on a real phone)', () => {
  it('a receipt for a renewing AI/software plan is a subscription, not a bill with no due date', async () => {
    const r = await ingestRawEmail(mail({ from: 'Testai, PBC <invoice+statements@mail.testai.example>', subject: 'Your receipt from Testai, PBC #2640-6709', body: 'Receipt #2640-6709\nAmount paid AED 74.00\nDate paid December 10, 2026\nTestai Pro plan — monthly subscription\nDec 10, 2026 – Jan 10, 2027' }),
      ctx({ kind: 'bill', confidence: 0.9, company: 'Testai, PBC', amount: 74, currency: 'AED', cycle: 'monthly' } as any));
    expect(r.autoCommit[0]?.entity.type).toBe('subscription');
    expect(r.autoCommit[0].entity.data).toMatchObject({ merchant: 'Testai, PBC', amount: 74, cycle: 'monthly' });
  });
  it('a one-off paid receipt is never an open bill', async () => {
    const r = await ingestRawEmail(mail({ from: 'Shop <receipts@shop.example>', subject: 'Your receipt', body: 'Thank you for your payment. Amount paid AED 120.00 on 10 Dec 2026.' }),
      ctx({ kind: 'bill', confidence: 0.9, company: 'Shop', amount: 120 } as any));
    const all = [...r.autoCommit, ...r.items];
    expect(all.every(d => d.entity.type !== 'bill' || d.entity.data.paid)).toBe(true);
  });
  it('a webinar / event promotion is not a ticket', async () => {
    const r = await ingestRawEmail(mail({ from: 'TradeTest <support@mail.tradetest.example>', subject: 'Order Flow Trading Setup — live session', body: 'Join our live session on Zoom on 12 Dec 2026 at 11:00 AM. Register now, seats are limited!' }),
      ctx({ kind: 'event_ticket', confidence: 0.8, event_name: 'Order Flow Trading Setup', event_start: '2026-12-12T11:00', company: 'TradeTest', quantity: 1 } as any));
    expect(r.autoCommit).toEqual([]);
    expect(r.items).toEqual([]);
    expect(r.ignoredItems?.[0].summary).toMatch(/^Not a ticket/);
  });
  it('a real cinema booking (reference, seats) is still a ticket', async () => {
    const r = await ingestRawEmail(mail({ from: 'VOX <noreply@vox.example>', subject: 'Booking confirmed', body: 'Movie: Avatar\nShow time: 21 Dec 2026, 7:30 PM\nSeats: F11, F12\nBooking reference: WM4MCMW\nTotal paid AED 105.00' }),
      ctx({ kind: 'event_ticket', confidence: 0.95, event_name: 'Avatar', event_start: '2026-12-21T19:30', seats: 'F11, F12', booking_ref: 'WM4MCMW', amount: 105 } as any));
    expect(r.autoCommit[0]?.entity.type).toBe('ticket');
  });
  it('company mail (HR formalities, loyalty summaries) is never kept as a note, even with attachments', async () => {
    for (const from of ['Talent Team <hr@company.example>', 'Club <members@club.airline.example>']) {
      const r = await ingestRawEmail(mail({ from, subject: 'Pre-joining formalities', body: 'Please find the checklist attached.', attach: { name: 'checklist.pdf', mime: 'application/pdf', b64: Buffer.from('%PDF-1.4 fake').toString('base64') } }),
        ctx({ kind: 'personal_document', confidence: 0.8, title: 'Pre-joining formalities' } as any));
      expect(r.autoCommit.filter(d => d.entity.type === 'note'), from).toEqual([]);
    }
  });
});

describe('mail you forward to yourself', () => {
  it('a cinema ticket forwarded from your own Gmail is filed as a ticket with its QR', async () => {
    const body = '---------- Forwarded message ---------\nFrom: <ticket@cinema.example>\nSubject: Purchase Confirmation\n\nHi, your booking is confirmed.\nMovie: Test Movie\nScreen 4  Seats: G7, G8\nShow: 20 Dec 2026 9:30 PM\nBooking ID: 4X7KQ92\nTotal AED 52.50';
    const r = await ingestRawEmail(mail({ from: 'Me Test <me.test@gmail.com>', subject: 'Fwd: Purchase Confirmation', body, attach: { name: 'qrcode.png', mime: 'image/png', b64: Buffer.from('fake-png').toString('base64') } }),
      ctx({ kind: 'event_ticket', confidence: 0.92, company: 'Test Cinema', event_name: 'Test Movie', event_start: '2026-12-20T21:30', seats: 'G7, G8', booking_ref: '4X7KQ92', amount: 52.5 } as any));
    expect(r.autoCommit[0]?.entity.type).toBe('ticket');
    expect(r.autoCommit[0].entity.data).toMatchObject({ title: 'Test Movie', seats: 'G7, G8', ref: '4X7KQ92', ticketsAt: 'email' });
    expect(r.autoCommit[0].entity.data.qr).toBeTruthy();
  });
});
