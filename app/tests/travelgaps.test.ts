// Travel ingestion gaps: OTA itineraries with look-alike glyphs, table-style airline references,
// two-airline round trips (one PNR per one-way journey), WhatsApp-shared PDFs, and forwards from
// personal mailboxes / previously ignored senders. All names and numbers are fictitious.
import { describe, it, expect } from 'vitest';
import { parseFlightBooking, journeysOf } from '../src/lib/ingest/flights';
import { ingestDocumentText, ingestRawEmail, meaningfulName, bookedVia } from '../src/lib/ingest/pipeline';
import { senderDomain, findPnr } from '../src/lib/ingest/extract';

// Layout as an OTA PDF comes out of the text extractor: ratio sign "∶" in times, the
// "Airline Booking Reference" header wrapped over three lines, a route heading per direction.
const OTA = `Itinerary
Booking Information
Booking No. 1700000000000002
Kolkata - Abu Dhabi
Name   Class   E-ticket No.   Airline
Booking
Reference
ANITA RAO (First   Economy   607-1111111111   9K7Q2Z
name) DESAI (Last
name)
Abu Dhabi - Kolkata
Name   Class   E-ticket No.   Airline
Booking
Reference
ANITA RAO (First   Economy   607-1111111111   9K7Q2Z
name) DESAI (Last
name)
Flight Information
Kolkata - Abu Dhabi
Departure   03∶20, January 8, 2027, Netaji Subhash Chandra Bose International Airport
Arrival   07∶15, January 8, 2027, Zayed International Airport A
Airline   Etihad Airways EY221
Abu Dhabi - Kolkata
Departure   14∶00, January 22, 2027, Zayed International Airport A
Arrival   19∶55, January 22, 2027, Netaji Subhash Chandra Bose International Airport
Airline   Etihad Airways EY222
Baggage Allowance
Kolkata - Abu Dhabi
ANITA RAO DESAI (Adults)
Carry-on baggage   1 piece per person, 7 kg each
Checked baggage   25 kg per person
Trip.com bears no responsibility if passengers are unable to board.`;

// Outbound and return on different airlines, each with its own PNR and e-ticket.
const SPLIT = `Your trip: Delhi to Dubai
Outbound: Delhi - Dubai
Airline PNR: QW4E7R
E-ticket No. 098-2222222222
Departure 21:45, March 3, 2027, Indira Gandhi International Airport T3
Arrival 00:15 +1, Dubai International Airport T1
IndiGo 6E1461
Return: Dubai - Delhi
Airline PNR: ZX8C5V
E-ticket No. 176-3333333333
Departure 10:20, March 10, 2027, Dubai International Airport T3
Arrival 15:05, March 10, 2027, Indira Gandhi International Airport T3
Emirates EK510
Passenger: Mr Kabir Sen
Booked on MakeMyTrip`;

describe('OTA itinerary PDF (look-alike glyphs, table references)', () => {
  it('reads both flights, the airline reference and the traveller', () => {
    const b = parseFlightBooking([OTA])!;
    expect(b.legs.map(l => `${l.number} ${l.from}-${l.to} ${l.depart}→${l.arrive}`)).toEqual(['EY221 CCU-AUH 2027-01-08T03:20→2027-01-08T07:15', 'EY222 AUH-CCU 2027-01-22T14:00→2027-01-22T19:55']);
    expect(b.pnr).toBe('9K7Q2Z');
    expect(b.bookingNo).toBe('1700000000000002');
    expect(b.passengers[0]).toMatchObject({ name: 'Anita Rao Desai', eticket: '607-1111111111' });
  });

  it('a WhatsApp-shared copy (meaningless file name) becomes a full trip, never "PNR ERENCE"', () => {
    const out: any[] = [];
    ingestDocumentText(OTA, 'DOC-20261006-WA0009.pdf', meaningfulName('DOC-20261006-WA0009.pdf'), (...a: any[]) => out.push(a));
    expect(out).toHaveLength(1);
    const [section, summary, , type, t] = out[0];
    expect([section, type]).toEqual(['travel', 'trip']);
    expect(summary).not.toMatch(/ERENCE|WA0009/);
    expect(t).toMatchObject({ pnr: '9K7Q2Z', provider: 'Trip.com', carrier: 'Etihad Airways' });
    expect(t.legs).toHaveLength(2);
  });

  it('generic PNR reader never takes the tail of a wrapped label', () => {
    expect(findPnr('Airline\nBooking\nReference\nANITA 607-1111111111 9K7Q2Z')).toBeUndefined();
    expect(findPnr('Booking reference: 9K7Q2Z')).toBe('9K7Q2Z');
  });
});

describe('round trip on two airlines', () => {
  it('keeps a PNR and e-ticket per one-way journey', () => {
    const b = parseFlightBooking([SPLIT])!;
    expect(b.legs.map(l => `${l.number} ${l.from}-${l.to} ${l.pnr}`)).toEqual(['6E1461 DEL-DXB QW4E7R', 'EK510 DXB-DEL ZX8C5V']);
    expect(b.legs[0].etickets).toEqual(['098-2222222222']);
    expect(b.legs[1].etickets).toEqual(['176-3333333333']);
    expect(b.pnr).toBe('QW4E7R, ZX8C5V');
    expect(b.legs[0].arrive).toBe('2027-03-04T00:15');
    expect(journeysOf(b.legs)).toHaveLength(2);
    expect(b.passengers[0].etickets).toEqual(['098-2222222222', '176-3333333333']);
    expect(bookedVia(SPLIT)).toBe('MakeMyTrip');
  });
});

describe('file names and senders', () => {
  it('phone file names carry no meaning', () => {
    for (const f of ['DOC-20261006-WA0009.pdf', 'IMG-20261006-WA0001.jpg', 'Scan_0012.pdf', 'document (3).pdf', '1234567.pdf']) expect(meaningfulName(f)).toBe('');
    expect(meaningfulName('Goa trip tickets.pdf')).toBe('Goa trip tickets');
  });
  it('personal mailboxes are one address, companies are a domain', () => {
    expect(senderDomain('Asha <asha.k@gmail.com>')).toBe('asha.k@gmail.com');
    expect(senderDomain('Trip.com <en_flight@trip.com>')).toBe('trip.com');
  });
});

const mail = (from: string, subject: string, body: string) => ['From: ' + from, 'To: x@navras.org', 'Subject: ' + subject, `Message-ID: <${Math.random()}@t>`, 'Date: Mon, 7 Dec 2026 17:14:00 +0530', 'Content-Type: text/plain; charset=utf-8', '', body, ''].join('\r\n');

describe('bookings are never parked in Ignored', () => {
  it('a booking from a travel site you once ignored still lands in Travel', async () => {
    const r = await ingestRawEmail(mail('Trip.com <en_flight@trip.com>', 'Your itinerary', OTA), { channel: 'email', identity: {}, senders: [{ sender: 'trip.com', decision: 'ignore' }], seen: new Set() });
    expect(r.ignored).toBe(0);
    expect(r.autoCommit.map(x => x.section)).toEqual(['travel']);
  });
  it('your own forward from Gmail is read on its content, whatever was decided for gmail.com before', async () => {
    const senders = [{ sender: 'gmail.com', decision: 'ignore' as const }, { sender: 'me.myself@gmail.com', decision: 'track' as const, section: 'bills' as const }];
    const r = await ingestRawEmail(mail('Me <me.myself@gmail.com>', 'Emailing DOC-20261006-WA0009.pdf', SPLIT), { channel: 'email', identity: {}, senders, seen: new Set() });
    expect(r.ignored).toBe(0);
    expect(r.autoCommit).toHaveLength(1);
    expect(r.autoCommit[0].entity.data).toMatchObject({ provider: 'MakeMyTrip', pnr: 'QW4E7R, ZX8C5V' });
  });
  it('ordinary promos from an ignored company are still parked', async () => {
    const r = await ingestRawEmail(mail('Trip.com <deals@trip.com>', 'Flash sale: 20% off hotels', 'Book now and save on hotels this weekend.'), { channel: 'email', identity: {}, senders: [{ sender: 'trip.com', decision: 'ignore' }], seen: new Set() });
    expect(r.ignored).toBe(1);
  });
});

// Outbound and return on different airlines with different allowances (purchased extra bag out,
// standard allowance back) and an e-ticket number only on the return.
const MIXED = `Itinerary
Booking No. 1700000000000003
Abu Dhabi - Kolkata
Name   Class   E-ticket No.   Airline
Booking
Reference
NEHA (First   Economy   --   2AB345
name) VERMA (Last
name)
Kolkata - Abu Dhabi
Name   Class   E-ticket No.   Airline
Booking
Reference
NEHA (First   Economy   607-4444444444   QWERTY
name) VERMA (Last
name)
Flight Information
Abu Dhabi - Kolkata
Departure   17∶45, December 3, 2026, Zayed International Airport A
Arrival   23∶45, December 3, 2026, Netaji Subhash Chandra Bose International Airport
Airline   Air Arabia Abu Dhabi 3L166
Kolkata - Abu Dhabi
Departure   21∶00, December 7, 2026, Netaji Subhash Chandra Bose International Airport
Arrival   00∶55, December 8, 2026, Zayed International Airport A
Airline   Etihad Airways EY223
Baggage Allowance
Abu Dhabi - Kolkata
NEHA VERMA (Adults)
Personal item   1 piece per person, 3 kg each
Carry-on baggage   1 piece per person, 7 kg each
Checked baggage   No free baggage allowance
Additional Baggage Allowance (Purchased)
NEHA VERMA   Checked Baggage: 1 piece, 30 kg total   Successful
Kolkata - Abu Dhabi
NEHA VERMA (Adults)
Personal item   No free baggage allowance
Carry-on baggage   1 piece per person, 7 kg each
Checked baggage   1 piece per person, 25 kg each
Trip.com`;

describe('each journey keeps its own PNR, e-ticket and baggage', () => {
  it('reads them per flight', () => {
    const b = parseFlightBooking([MIXED])!;
    expect(b.legs.map(l => `${l.number} ${l.pnr}`)).toEqual(['3L166 2AB345', 'EY223 QWERTY']);
    expect(b.pnr).toBe('2AB345, QWERTY');
    expect(b.legs[0].baggage).toEqual({ cabin: '1 piece · 7 kg each', checked: '1 piece · 30 kg total (purchased)', personal: '1 piece · 3 kg each' });
    expect(b.legs[1].baggage).toEqual({ cabin: '1 piece · 7 kg each', checked: '1 piece · 25 kg each', personal: 'Not included' });
    expect(b.baggage).toBeUndefined();
    expect(b.legs[0].etickets).toBeUndefined();
    expect(b.legs[1].etickets).toEqual(['607-4444444444']);
    expect(b.legs[1].arrive).toBe('2026-12-08T00:55');
  });
  it('a later full itinerary replaces an older single PNR on merge', async () => {
    const { mergeTrip, bookingToTrip } = await import('../src/lib/ingest/flights');
    const b = parseFlightBooking([MIXED])!;
    const old: any = { id: 'x', title: 't', start: '2026-12-03T17:45', pnr: '2AB345', legs: b.legs.map(l => ({ ...l, pnr: '2AB345', baggage: undefined })), baggage: { checked: '30 kg' } };
    mergeTrip(old, bookingToTrip(b, 'Trip.com') as any, '2026-12-07');
    expect(old.pnr).toBe('2AB345, QWERTY');
    expect(old.legs.map((l: any) => l.pnr)).toEqual(['2AB345', 'QWERTY']);
    expect(old.legs[1].baggage.checked).toBe('1 piece · 25 kg each');
  });
});
