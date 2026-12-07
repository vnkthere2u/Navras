import { describe, it, expect } from 'vitest';
import { parseFlightBooking, bookingToTrip, mergeTrip, sameTrip } from '../src/lib/ingest/flights';
import type { Trip } from '../src/lib/types';

const BODY = `Trip.com
Your flight booking is confirmed
Booking No. 1600000000000001
Airline Booking Reference (PNR): 7QX2LM
Departure: Kolkata - Abu Dhabi | January 8, 2027
03:20 CCU Netaji Subhash Chandra Bose International Airport
Etihad Airways EY221 | Economy | Airbus A321neo | Meal
07:15 AUH Zayed International Airport A
Return: Abu Dhabi - Kolkata | January 22, 2027
14:00 AUH Zayed International Airport A
Etihad Airways EY222 | Economy | Airbus A321neo | Meal
19:55 CCU Netaji Subhash Chandra Bose International Airport
Passengers
ARJUN (First name) MEHTA (Last name)
Ticket number 607-1234567890
Booked on November 30, 2026 14:22`;

const ITIN = `E-itinerary
Booking No. 1600000000000001   Issued on Nov 30, 2026
Passenger: ARJUN MEHTA   E-ticket No. 607-1234567890
Airline Booking Reference (PNR) 7QX2LM
Departure 03:20, January 8, 2027, Netaji Subhash Chandra Bose International Airport
Arrival 07:15, January 8, 2027, Zayed International Airport A
Airline Etihad Airways EY221
Departure 14:00, January 22, 2027, Zayed International Airport A
Arrival 19:55, January 22, 2027, Netaji Subhash Chandra Bose International Airport
Airline Etihad Airways EY222
Baggage allowance
Carry-on baggage 1 piece, max weight per piece: 7 kg
Checked baggage 25 kg
Personal item No free baggage allowance`;

const RECEIPT = `E-receipt
Booking No. 1600000000000001
Payment date Nov 30, 2026
Fare INR 28,450.00
Taxes & fees INR 6,112.00
Total INR 34,562.00`;

describe('flight bookings', () => {
  it('reads a Trip.com booking (body + itinerary + receipt)', () => {
    const b = parseFlightBooking([BODY, ITIN, RECEIPT])!;
    expect(b.legs).toHaveLength(2);
    const [o, r] = b.legs;
    expect(o).toMatchObject({ from: 'CCU', to: 'AUH', depart: '2027-01-08T03:20', arrive: '2027-01-08T07:15', number: 'EY221', carrier: 'Etihad Airways', cabin: 'Economy', toTerminal: 'A' });
    expect(o.aircraft).toMatch(/A321neo/);
    expect(o.minutes).toBe(5 * 60 + 25);
    expect(r).toMatchObject({ from: 'AUH', to: 'CCU', depart: '2027-01-22T14:00', arrive: '2027-01-22T19:55', number: 'EY222' });
    expect(b.pnr).toBe('7QX2LM');
    expect(b.bookingNo).toBe('1600000000000001');
    expect(b.passengers[0]).toMatchObject({ name: 'Arjun Mehta', eticket: '607-1234567890' });
    expect(b.baggage).toEqual({ cabin: '1 piece · 7 kg each', checked: '25 kg', personal: 'Not included' });
    expect(b.amount).toBe(34562);
    expect(b.currency).toBe('INR');
    expect(b.status).toBe('confirmed');
    const t = bookingToTrip(b, 'Trip.com');
    expect(t.title).toBe('Kolkata → Abu Dhabi · return');
    expect(t.start).toBe('2027-01-08T03:20');
    expect(t.end).toBe('2027-01-22T19:55');
  });

  it('reads the itinerary PDF alone', () => {
    const b = parseFlightBooking([ITIN])!;
    expect(b.legs.map(l => `${l.number} ${l.from}-${l.to} ${l.depart}`)).toEqual(['EY221 CCU-AUH 2027-01-08T03:20', 'EY222 AUH-CCU 2027-01-22T14:00']);
  });

  it('reads airline-style e-tickets with overnight arrival', () => {
    const b = parseFlightBooking([`IndiGo e-ticket
PNR: Q7XK2M
Passenger name: MEHTA/ARJUN MR
6E 1403  Delhi (DEL) T1  Dep 23:45  12 Mar 2027
Dubai (DXB) T1  Arr 02:10
Seat 14C
Cabin baggage 7 kg, Check-in baggage 30 kg`])!;
    expect(b.legs[0]).toMatchObject({ from: 'DEL', to: 'DXB', number: '6E1403', depart: '2027-03-12T23:45', arrive: '2027-03-13T02:10', seat: '14C' });
    expect(b.legs[0].minutes).toBe(3 * 60 + 55);
    expect(b.pnr).toBe('Q7XK2M');
    expect(b.passengers[0].name).toBe('Arjun Mehta');
    expect(b.baggage).toMatchObject({ cabin: '7 kg', checked: '30 kg' });
  });

  it('applies a schedule change email to the existing trip', () => {
    const t0 = { id: 'x', source: {} as any, createdAt: '', ...bookingToTrip(parseFlightBooking([BODY, ITIN])!, 'Trip.com') } as Trip;
    const upd = parseFlightBooking([`Schedule change for your booking
Airline Booking Reference (PNR): 7QX2LM
Your flight has been rescheduled. New departure time:
Departure: Kolkata - Abu Dhabi | January 8, 2027
04:05 CCU Netaji Subhash Chandra Bose International Airport
Etihad Airways EY221 | Economy
08:00 AUH Zayed International Airport A`])!;
    const inc = bookingToTrip(upd, 'Trip.com');
    expect(sameTrip(t0, inc)).toBe(true);
    const notes = mergeTrip(t0, inc, '2026-12-05T10:00:00Z');
    expect(notes).toContain('EY221 departure 03:20 → 04:05');
    expect(t0.legs).toHaveLength(2);
    expect(t0.legs![0].depart).toBe('2027-01-08T04:05');
    expect(t0.legs![0].aircraft).toMatch(/A321/);
    expect(t0.status).toBe('changed');
    expect(t0.start).toBe('2027-01-08T04:05');
    expect(t0.passengers![0].eticket).toBe('607-1234567890');
  });
});

describe('flight booking email with PDF attachments (end to end)', () => {
  it('Trip.com email + column-layout itinerary PDF + receipt PDF → one trip', async () => {
    const { readFileSync } = await import('fs');
    const { setPdfLoader } = await import('../src/lib/ingest/pdf');
    const { ingestRawEmail } = await import('../src/lib/ingest/pipeline');
    setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any);
    const b64 = (f: string) => readFileSync(`tests/fixtures/${f}`).toString('base64').replace(/.{76}/g, '$&\r\n');
    const raw = [
      'From: Trip.com <en_flight@trip.com>', 'To: x@navras.org', 'Subject: Flight Booking Confirmed - Kolkata to Abu Dhabi', 'Message-ID: <tc1@t>', 'Date: Mon, 30 Nov 2026 14:30:00 +0530',
      'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="B"', '', '--B', 'Content-Type: text/plain; charset=utf-8', '', BODY, '',
      '--B', 'Content-Type: application/pdf; name="E-itinerary.pdf"', 'Content-Disposition: attachment; filename="E-itinerary.pdf"', 'Content-Transfer-Encoding: base64', '', b64('trip_itinerary.pdf'), '',
      '--B', 'Content-Type: application/pdf; name="E-receipt.pdf"', 'Content-Disposition: attachment; filename="E-receipt.pdf"', 'Content-Transfer-Encoding: base64', '', b64('trip_receipt.pdf'), '', '--B--', ''
    ].join('\r\n');
    let n = 0;
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set(), saveBlob: async () => `blob${++n}` });
    // A fully read booking goes straight to Travel — nothing waits in Review.
    expect(r.items).toHaveLength(0);
    expect(r.autoCommit).toHaveLength(1);
    expect(r.autoCommit[0].entity.data.files.map((f: any) => f.name)).toEqual(['E-itinerary.pdf', 'E-receipt.pdf']);
    const t = r.autoCommit[0].entity.data;
    expect(r.autoCommit[0].section).toBe('travel');
    expect(t.legs.map((l: any) => `${l.number} ${l.from}-${l.to} ${l.depart}→${l.arrive}`)).toEqual(['EY221 CCU-AUH 2027-01-08T03:20→2027-01-08T07:15', 'EY222 AUH-CCU 2027-01-22T14:00→2027-01-22T19:55']);
    expect(t).toMatchObject({ pnr: '7QX2LM', bookingNo: '1600000000000001', amount: 34562, currency: 'INR', provider: 'Trip.com' });
    expect(t.passengers[0]).toMatchObject({ name: 'Arjun Mehta', eticket: '607-1234567890' });
    expect(t.baggage).toEqual({ cabin: '1 piece · 7 kg each', checked: '25 kg', personal: 'Not included' });
  });

  it('reads the column-layout itinerary PDF on its own', async () => {
    const { readFileSync } = await import('fs');
    const { setPdfLoader, extractPdfText } = await import('../src/lib/ingest/pdf');
    setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any);
    const pdf = await extractPdfText(new Uint8Array(readFileSync('tests/fixtures/trip_itinerary.pdf')), {});
    const b = parseFlightBooking([pdf.text])!;
    expect(b.legs.map(l => `${l.number} ${l.from}-${l.to} ${l.depart}→${l.arrive} ${l.cabin}`)).toEqual(['EY221 CCU-AUH 2027-01-08T03:20→2027-01-08T07:15 Economy', 'EY222 AUH-CCU 2027-01-22T14:00→2027-01-22T19:55 Economy']);
    expect(b.legs[0].fromName).toMatch(/Netaji Subhash Chandra Bose International Airport/);
    expect(b.pnr).toBe('7QX2LM');
    expect(b.passengers).toEqual([{ name: 'Arjun Mehta', eticket: '607-1234567890' }]);
  });
});

describe('mixed-airline return with two PNRs', () => {
  const MAIL = `Airline Booking Reference (PNR): 1AB234, XYZQWE
Ticket Number: 607-1111111111
Departure: Abu Dhabi - Kolkata | December 3, 2026
* All departure/arrival times are in local time.
17:45 AUH Zayed International Airport A
Air Arabia Abu Dhabi 3L166 | Economy | Airbus A320 | No meals
23:45 CCU Netaji Subhash Chandra Bose International Airport
Return: Kolkata - Abu Dhabi | December 7, 2026
21:00 CCU Netaji Subhash Chandra Bose International Airport
Etihad Airways EY223 | Economy | Airbus A321neo | Meal
Dec 8
00:55 AUH Zayed International Airport A
TEST (First name) PERSON (Last name)`;
  it('gives each leg its own airline, flight number, PNR and meal', () => {
    const b = parseFlightBooking([MAIL])!;
    expect(b.legs.map(l => `${l.carrier}|${l.number}|${l.pnr}|${l.meal}|${l.aircraft}|${l.depart}→${l.arrive}`)).toEqual([
      'Air Arabia Abu Dhabi|3L166|1AB234|No meals|Airbus A320|2026-12-03T17:45→2026-12-03T23:45',
      'Etihad Airways|EY223|XYZQWE|Meal|Airbus A321neo|2026-12-07T21:00→2026-12-08T00:55'
    ]);
    expect(b.legs[0].fromName).toBe('Zayed International Airport');
    expect(b.pnr).toBe('1AB234, XYZQWE');
    const t = bookingToTrip(b, 'Trip.com');
    expect(t.title).toBe('Abu Dhabi → Kolkata · return');
    expect(sameTrip({ ...t, id: 'a', source: {} as any, createdAt: '' } as Trip, { pnr: 'XYZQWE' })).toBe(true);
  });
});
