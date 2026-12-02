import { describe, it, expect } from 'vitest';
import { otpFirewall } from '../src/lib/ingest/firewall';
import { parseDate, parseAmount, extractGeneric, classify, findLast4, findPnr } from '../src/lib/ingest/extract';
import { extractJsonLd, ldToTrip } from '../src/lib/ingest/jsonld';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { sampleEmails } from '../src/lib/demo';
import { gmailFilterXml, gmailQuery, guessProvider } from '../src/lib/filters';
import { xirr, parseAmfi, revalue } from '../src/lib/market';
import { passwordCandidates } from '../src/lib/ingest/passwords';
import { generateMailboxKeypair, sealToPublicKey, openSealed } from '../src/lib/crypto';
import { parseIcs, birthdayName } from '../src/lib/ingest/ics';
import { parseCas } from '../src/lib/ingest/pdf';
import type { Holding } from '../src/lib/types';

const ctx = () => ({ channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>(), mailboxId: 'm1' });

describe('OTP firewall', () => {
  const blocked = [
    { subject: 'Your OTP for login', text: '482913 is your OTP' },
    { subject: 'Verification code', text: 'Use 1234 to verify' },
    { subject: 'Sign in to your account', text: 'Your login code is 774411. Do not share this code.' },
    { subject: 'Reset your password', text: 'Click here' },
    { subject: 'Alert', text: '123456 is your one-time password for txn' },
    { subject: 'ओटीपी', text: 'आपका ओटीपी 1234 है' }
  ];
  it.each(blocked)('blocks %#', m => expect(otpFirewall(m).blocked).toBe(true));
  it('passes statements that mention OTP only in the footer', () => {
    const text = 'Total Amount Due: Rs 1,000\n'.repeat(80) + 'Never share your OTP with anyone.';
    expect(otpFirewall({ subject: 'Your credit card statement', text }).blocked).toBe(false);
  });
  it('passes ordinary receipts', () => expect(otpFirewall({ subject: 'Your Netflix receipt', text: 'Amount: ₹649' }).blocked).toBe(false));
  it('whitelists Gmail forwarding confirmation', () =>
    expect(otpFirewall({ from: 'forwarding-noreply@google.com', subject: '(#1234) Gmail Forwarding Confirmation', text: 'Confirmation code: 123456789' }).blocked).toBe(false));
});

describe('generic extraction', () => {
  it('parses Indian date formats', () => {
    expect(parseDate('15-Jan-2027')).toBe('2027-01-15');
    expect(parseDate('15/01/2027')).toBe('2027-01-15');
    expect(parseDate('January 15, 2027')).toBe('2027-01-15');
    expect(parseDate('15 Jan 27')).toBe('2027-01-15');
    expect(parseDate('2027-01-15')).toBe('2027-01-15');
    expect(parseDate('31/02/2027')).toBeUndefined();
  });
  it('parses rupee amounts', () => {
    expect(parseAmount('Rs. 1,23,456.78')).toBe(123456.78);
    expect(parseAmount('₹649')).toBe(649);
    expect(parseAmount('INR 2,000')).toBe(2000);
  });
  it('extracts a card statement from an unknown bank', () => {
    const e = extractGeneric('Foo Bank <cards@foobank.in>', 'Your Credit Card Statement', 'Card XXXX 1234\nTotal Amount Due: Rs. 12,345.00\nMinimum Amount Due: Rs. 620.00\nPayment Due Date: 05/02/2027\nCredit Limit: Rs. 1,00,000');
    expect(e!.section).toBe('money');
    expect(e!.entity.data).toMatchObject({ last4: '1234', outstanding: 12345, minDue: 620, dueDate: '2027-02-05', limit: 100000 });
  });
  it('classifies broadly', () => {
    expect(classify('Your e-ticket', 'PNR: ABC123 Flight 6E 211').section).toBe('travel');
    expect(classify('Consolidated Account Statement', 'Folio No ISIN NAV').section).toBe('investments');
    expect(classify('Subscription renewed', 'Your plan auto-renews').section).toBe('subscriptions');
    expect(classify('Electricity bill', 'Bill amount due').section).toBe('bills');
  });
  it('finds card last4 and PNR', () => {
    expect(findLast4('card ending in 9921')).toBe('9921');
    expect(findPnr('PNR: QX7LMP')).toBe('QX7LMP');
  });
});

describe('schema.org', () => {
  it('reads FlightReservation JSON-LD', () => {
    const html = `<script type="application/ld+json">{"@type":"FlightReservation","reservationNumber":"AB12CD","reservationFor":{"flightNumber":"211","airline":{"iataCode":"6E","name":"IndiGo"},"departureAirport":{"iataCode":"BLR"},"arrivalAirport":{"iataCode":"DEL"},"departureTime":"2027-01-01T06:00:00+05:30"}}</script>`;
    const trip = ldToTrip(extractJsonLd(html)[0]);
    expect(trip).toMatchObject({ mode: 'flight', from: 'BLR', to: 'DEL', number: '6E211', pnr: 'AB12CD', carrier: 'IndiGo' });
  });
});

describe('pipeline end-to-end (sample emails)', () => {
  const samples = Object.fromEntries(sampleEmails().map(s => [s.label, s.raw]));
  it('card statement → money draft', async () => {
    const r = await ingestRawEmail(samples['Card statement (unknown bank)'], ctx());
    expect(r.items[0].entity.type).toBe('card');
    expect(r.items[0].entity.data.outstanding).toBe(31450);
  });
  it('flight → trip via JSON-LD', async () => {
    const r = await ingestRawEmail(samples['Flight e-ticket (schema.org)'], ctx());
    expect(r.items[0]).toMatchObject({ section: 'travel', confidence: 0.95 });
    expect(r.items[0].entity.data.pnr).toBe('VX92PL');
  });
  it('Google Play receipt → subscription', async () => {
    const r = await ingestRawEmail(samples['Subscription receipt (Google Play)'], ctx());
    expect(r.items[0].entity.type).toBe('subscription');
    expect(r.items[0].entity.data).toMatchObject({ store: 'google_play', cycle: 'monthly', amount: 399 });
  });
  it('manual Yahoo forward is unwrapped to the real sender', async () => {
    const r = await ingestRawEmail(samples['Yahoo manual forward (electricity)'], ctx());
    expect(r.items[0].source.sender).toContain('tatapower.com');
    expect(r.items[0].entity.data.amount).toBe(2148);
  });
  it('OTP email is destroyed', async () => {
    const r = await ingestRawEmail(samples['OTP email (must be destroyed)'], ctx());
    expect(r.blocked).toHaveLength(1);
    expect(r.items).toHaveLength(0);
  });
  it('captures Gmail forwarding confirmation code', async () => {
    const r = await ingestRawEmail(samples['Gmail forwarding confirmation'], ctx());
    expect(r.verification?.code).toBe('518230947');
  });
  it('dedups the same message arriving from two mailboxes', async () => {
    const c = ctx();
    await ingestRawEmail(samples['Card statement (unknown bank)'], c);
    const r2 = await ingestRawEmail(samples['Card statement (unknown bank)'], { ...c, mailboxId: 'm2' });
    expect(r2.duplicates).toBe(1);
  });
  it('tracked senders auto-commit; ignored senders drop', async () => {
    const tracked = await ingestRawEmail(samples['Card statement (unknown bank)'], { ...ctx(), senders: [{ sender: 'kotak.com', decision: 'track' }] });
    expect(tracked.autoCommit).toHaveLength(1);
    const ignored = await ingestRawEmail(samples['Card statement (unknown bank)'], { ...ctx(), senders: [{ sender: 'kotak.com', decision: 'ignore' }] });
    expect(ignored.ignored).toBe(1);
  });
});

describe('filters', () => {
  it('builds sender-agnostic Gmail query with OTP exclusions', () => {
    const q = gmailQuery(['spam.com']);
    expect(q).toContain('statement');
    expect(q).toContain('-subject:(OTP');
    expect(q).toContain('-from:(spam.com)');
  });
  it('produces importable XML with forwardTo', () => {
    const x = gmailFilterXml('abc@in.navras.app');
    expect(x).toContain("name='forwardTo' value='abc@in.navras.app'");
    expect(x.match(/<entry>/g)).toHaveLength(3);
  });
  it('guesses providers', () => {
    expect(guessProvider('a@ymail.com')).toBe('yahoo');
    expect(guessProvider('a@hotmail.com')).toBe('outlook');
  });
});

describe('market', () => {
  it('computes XIRR ≈ 10% for a 1-year doubling-free case', () => {
    const r = xirr([{ date: '2025-01-01', amount: -100000 }, { date: '2026-01-01', amount: 110000 }])!;
    expect(r).toBeCloseTo(0.1, 3);
  });
  it('parses AMFI and revalues by ISIN', () => {
    const navs = parseAmfi('Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date\n\n122639;INF879O01027;-;Parag Parikh Flexi Cap Fund - Direct Plan - Growth;91.2345;01-Dec-2026\n');
    const h = [{ isin: 'INF879O01027', units: 10, invested: 500 } as Holding];
    const r = revalue(h, navs);
    expect(r.updated).toBe(1);
    expect(r.holdings[0].price).toBe(91.2345);
  });
  it('parses the 8-column AMFI layout (Plan / Option)', () => {
    const navs = parseAmfi('Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date\n122639;INF879O01027;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;97.4443;01-Dec-2026\n');
    expect(navs.get('INF879O01027')).toMatchObject({ nav: 97.4443, date: '01-Dec-2026', name: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth' });
  });
  it('parses a CAS text block', () => {
    const text = `Consolidated Account Statement\nFolio No: 1234567 / 89  PAN: XXXX\nPPFAS Mutual Fund\nPP001 - Parag Parikh Flexi Cap Fund - Direct Growth\nISIN: INF879O01027\nOpening Unit Balance: 100.000\nClosing Unit Balance: 1,842.512  NAV on 30-Nov-2026: INR 89.4200  Total Cost Value: 1,20,000.00  Market Value on 30-Nov-2026: INR 1,64,757.42`;
    const h = parseCas(text);
    expect(h[0]).toMatchObject({ isin: 'INF879O01027', units: 1842.512, invested: 120000, nav: 89.42 });
  });
});

describe('passwords', () => {
  it('derives common statement password patterns', () => {
    const c = passwordCandidates({ fullName: 'Aarav Kapoor', pan: 'abcpk1234f', dob: '1988-04-12', cardLast4s: ['4417'] }).map(x => x.value);
    expect(c).toContain('ABCPK1234F');
    expect(c).toContain('AARA1204');
    expect(c).toContain('12041988');
    expect(c).toContain('ABCPK1234F12041988');
  });
});

describe('relay crypto', () => {
  it('ECIES round-trip; wrong key fails', async () => {
    const a = await generateMailboxKeypair();
    const b = await generateMailboxKeypair();
    const msg = new TextEncoder().encode('Subject: hi\r\n\r\nstatement');
    const sealed = await sealToPublicKey(a.publicJwk, msg);
    expect(new TextDecoder().decode(await openSealed(a.privateJwk, sealed))).toContain('statement');
    await expect(openSealed(b.privateJwk, sealed)).rejects.toBeTruthy();
  });
});

describe('ics', () => {
  it('reads birthdays', () => {
    const ev = parseIcs('BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Riya\'s Birthday\nDTSTART;VALUE=DATE:19940514\nRRULE:FREQ=YEARLY\nEND:VEVENT\nEND:VCALENDAR');
    expect(ev[0]).toMatchObject({ start: '1994-05-14', yearly: true });
    expect(birthdayName(ev[0].summary)).toBe('Riya');
  });
});
