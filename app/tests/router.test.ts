// One way in for every shared or uploaded document: read, reviewed by the engine, filed on its card.
// Fictitious documents; the engine is mocked with the answers it gives, including wrong ones.
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { ingestFile } from '../src/lib/ingest/pipeline';
import { commit } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';
import { timePrinted, type FileResult } from '../src/lib/ingest/router';

const photo = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/codes/${n}.jpg`));
let blobs = 0;
const ctx = (ocrText: string, engine?: FileResult | ((name: string, text: string) => FileResult | undefined)) => ({
  channel: 'share' as const, identity: {}, senders: [], seen: new Set<string>(), saveBlob: async () => `b${++blobs}`,
  ocr: async () => ocrText, readFile: engine ? async (n: string, t: string) => (typeof engine === 'function' ? engine(n, t) : engine) : undefined
});
const share = (name: string, bytes: Uint8Array, c: ReturnType<typeof ctx>) => ingestFile({ name, type: name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg', bytes }, c);

const EVENT_TEXT = 'TEST ARENA\nYour e-ticket\nEvent: Laser Show Night\nVenue: Test Arena, Dubai\nDate: 10 Jan 2027\nTime: 8:00 PM\nRow: K\nSeat: 14\nBooking ID: LSN55501\nAmount paid AED 120.00';

describe('a ticket photo shared from WhatsApp', () => {
  it('goes to Events with its real entry code (decoded, drawn again), not to Notes', async () => {
    const r = await share('IMG-20261218-WA0001.jpg', photo('qr_small'), ctx(EVENT_TEXT));
    expect(r.items).toEqual([]);
    const t = r.autoCommit[0];
    expect(t.entity.type).toBe('ticket');
    expect(t.entity.data).toMatchObject({ title: 'Laser Show Night', start: '2027-01-10T20:00', seats: 'Row K · Seat 14', ref: 'LSN55501' });
    expect(t.entity.data.codes.map((c: any) => [c.format, c.text, c.mime])).toEqual([['QRCode', 'EVT-TEST-0001-SEAT-F97', 'image/svg+xml']]);
  });
  it('an "open our app" QR beside the entry QR is left out', async () => {
    const r = await share('ticket.jpg', photo('qr_with_app_qr'), ctx(EVENT_TEXT));
    expect(r.autoCommit[0].entity.data.codes.map((c: any) => c.text)).toEqual(['EVT-TEST-0001-SEAT-F97']);
  });
  it('a layout the built-in readers don\'t know: the engine\'s reading, checked against the text, files it', async () => {
    const text = 'GALAXY HALL ENTRY PASS\nMidnight Orchestra Live\nSat, 16 Jan 2027 · 21:00\nGalaxy Hall, Abu Dhabi\nBlock C · R7 · 22\nRef GHX-77812';
    const r = await share('pass.jpg', photo('aztec_ticket'), ctx(text, { kind: 'event_ticket', confidence: 0.9, company: 'Galaxy Hall', event_name: 'Midnight Orchestra Live', venue: 'Galaxy Hall, Abu Dhabi', event_start: '2027-01-16T21:00', booking_ref: 'GHX-77812' } as FileResult));
    expect(r.autoCommit[0].entity.type).toBe('ticket');
    expect(r.autoCommit[0].entity.data).toMatchObject({ title: 'Midnight Orchestra Live', start: '2027-01-16T21:00', ref: 'GHX-77812' });
    expect(r.autoCommit[0].entity.data.codes[0].format).toBe('Aztec');
  });
  it('a date the engine made up is dropped: the ticket waits in Review instead of being filed wrong', async () => {
    const text = 'GALAXY HALL ENTRY PASS\nMidnight Orchestra Live\nGalaxy Hall, Abu Dhabi\nRef GHX-77812';
    const r = await share('pass.jpg', photo('no_code'), ctx(text, { kind: 'event_ticket', confidence: 0.9, event_name: 'Midnight Orchestra Live', event_start: '2027-01-16T21:00', booking_ref: 'GHX-77812' } as FileResult));
    expect(r.autoCommit).toEqual([]);
    expect(r.items[0].entity.type).toBe('ticket');
    expect(r.items[0].entity.data.start).toBeUndefined();
    expect(r.items[0].missing).toContain('start');
  });
});

describe('trips from a shared ticket, boarding pass or hotel booking', () => {
  it('a boarding pass photo: flight legs from the engine (each checked) and the PDF417 pass code', async () => {
    const text = 'BOARDING PASS\nTEST/PASSENGER\nFrom DXB Dubai To LHR London\nFlight EK0001\nDate 27 Oct 2026 Departure 07:45\nSeat 32C\nBooking reference TEST12';
    const r = await share('boarding.jpg', photo('pdf417_ticket'), ctx(text, { kind: 'travel', confidence: 0.95, company: 'Emirates', travel_mode: 'flight', travel_type: 'boarding_pass', pnr: 'TEST12',
      legs: [{ flight_number: 'EK0001', from_airport: 'DXB', to_airport: 'LHR', depart: '2026-10-27T07:45', seat: '32C' }, { flight_number: 'EK0002', from_airport: 'LHR', to_airport: 'JFK', depart: '2026-10-28T10:00' }] } as FileResult));
    const t = r.autoCommit[0];
    expect(t.entity.type).toBe('trip');
    // The second leg is not in the document: dropped.
    expect(t.entity.data.legs).toEqual([expect.objectContaining({ from: 'DXB', to: 'LHR', depart: '2026-10-27T07:45', number: 'EK1', seat: '32C', pnr: 'TEST12' })]);
    expect(t.entity.data.codes[0]).toMatchObject({ format: 'PDF417' });
  });
  it('a hotel booking: hotel, place, check-in and check-out, confirmation — no flight fields', async () => {
    const text = 'Booking confirmation\nTest Palm Resort\nPalm Jumeirah, Dubai\nCheck-in: Fri 12 Feb 2027 from 15:00\nCheck-out: Sun 14 Feb 2027 until 12:00\nConfirmation number: 7781-2290\nTotal AED 1,840.00';
    const r = await share('booking.pdf.jpg', photo('no_code'), ctx(text, { kind: 'travel', confidence: 0.92, company: 'Test Palm Resort', travel_mode: 'hotel', hotel_name: 'Test Palm Resort', address: 'Palm Jumeirah, Dubai', check_in: '2027-02-12T15:00', check_out: '2027-02-14T12:00', pnr: '7781-2290', amount: 1840, currency: 'AED' } as FileResult));
    expect(r.autoCommit[0].entity).toMatchObject({ type: 'trip', data: { mode: 'hotel', title: 'Test Palm Resort', to: 'Palm Jumeirah, Dubai', start: '2027-02-12T15:00', end: '2027-02-14T12:00', pnr: '7781-2290' } });
    expect(r.autoCommit[0].entity.data.codes).toBeUndefined();
  });
});

describe('the engine as reviewer', () => {
  it('the built-in readers and the engine disagree: the reading the document fully supports wins, with a note', async () => {
    // A general reader sees "Amount paid AED 120.00 … 10 Jan 2027" and guesses a bill.
    const text = 'Amount paid AED 120.00\nThank you for booking\nLaser Show Night\nTest Arena, Dubai\n10 Jan 2027 20:00\nBooking LSN55501';
    const r = await share('confirmation.jpg', photo('no_code'), ctx(text, { kind: 'event_ticket', confidence: 0.9, event_name: 'Laser Show Night', venue: 'Test Arena, Dubai', event_start: '2027-01-10T20:00', booking_ref: 'LSN55501', amount: 120, currency: 'AED' } as FileResult));
    const all = [...r.autoCommit, ...r.items];
    expect(all).toHaveLength(1);
    expect(all[0].entity.type).toBe('ticket');
  });
  it('no engine (offline / busy): a complete built-in reading is filed on its own', async () => {
    const r = await share('ticket.jpg', photo('qr_small'), ctx(EVENT_TEXT));
    expect(r.autoCommit[0].entity.type).toBe('ticket');
  });
  it('nothing readable: kept in Review with the file to choose where it goes — never filed as a note', async () => {
    const r = await share('scan.jpg', photo('no_code'), ctx('~~ ## ..', { kind: 'other', confidence: 0.3 } as FileResult));
    expect(r.autoCommit).toEqual([]);
    expect(r.items[0].summary).toMatch(/Couldn’t tell what this is/);
    expect(r.items[0].entity.data.files).toHaveLength(1);
  });
});

describe('policies and IDs shared or uploaded anywhere', () => {
  it('an insurance policy waits in Review, pre-filled, for Insurance (checked before it is saved)', async () => {
    const text = 'TEST GENERAL INSURANCE\nMotor Insurance Policy Schedule\nPolicy Number: TGI/MOT/5550012\nInsured: Test Person\nPeriod of insurance: 01/03/2027 to 28/02/2028\nTotal premium AED 1,450.00\nSum insured AED 60,000';
    const r = await share('policy.pdf.jpg', photo('no_code'), ctx(text, { kind: 'insurance', confidence: 0.9, insurer: 'Test General Insurance', policy_kind: 'motor', policy_no: 'TGI/MOT/5550012', insured: 'Test Person', premium: 1450, sum_insured: 60000, start: '2027-03-01', renewal: '2028-02-28', currency: 'AED' } as FileResult));
    expect(r.autoCommit).toEqual([]);
    expect(r.items[0].section).toBe('notes');
    expect(r.items[0].entity).toMatchObject({ type: 'policy', data: { policyNo: 'TGI/MOT/5550012', premium: 1450, renewal: '2028-02-28' } });
    expect(r.items[0].entity.data.file).toBeTruthy();
    expect(r.items[0].note).toMatch(/check each detail/i);
  });
  it('an ID waits in Review, pre-filled, for IDs', async () => {
    const text = 'PASSPORT\nType P  Code TST\nSurname TESTER  Given names SAMPLE\nPassport No. Z1234567\nDate of issue 01 MAR 2020\nDate of expiry 28 FEB 2030';
    const r = await share('passport.jpg', photo('no_code'), ctx(text, { kind: 'id_document', confidence: 0.95, id_type: 'Passport', id_number: 'Z1234567', holder_name: 'Sample Tester', valid_from: '2020-03-01', valid_to: '2030-02-28' } as FileResult));
    expect(r.items[0].entity).toMatchObject({ type: 'iddoc', data: { type: 'Passport', number: 'Z1234567', validTo: '2030-02-28' } });
  });
  it('the same policy shared again updates it instead of adding a second one', () => {
    const d = emptyVault();
    const src = { channel: 'share' as const, sender: 'Shared to Navras' };
    commit(d, { id: 'a', source: src, section: 'notes', summary: '', confidence: 1, entity: { type: 'policy', data: { insurer: 'Test General', policyNo: 'TGI/MOT/5550012', renewal: '2027-02-28' } } });
    commit(d, { id: 'b', source: src, section: 'notes', summary: '', confidence: 1, entity: { type: 'policy', data: { insurer: 'Test General', policyNo: 'tgi-mot-5550012', renewal: '2028-02-28' } } });
    expect(d.policies).toHaveLength(1);
    expect(d.policies![0].renewal).toBe('2028-02-28');
  });
});

describe('files from apps that hide what they are', () => {
  it('a PDF shared with no extension and a generic type is still read as a PDF', async () => {
    const pdf = new Uint8Array(readFileSync('tests/fixtures/event_ticket_platinum.pdf'));
    const r = await ingestFile({ name: 'DOC-20261218-WA0007', type: 'application/octet-stream', bytes: pdf }, ctx(''));
    expect(r.autoCommit[0]?.entity).toMatchObject({ type: 'ticket', data: { title: 'Desert Truck Show 2026' } });
  });
});

describe('every value checked against the document', () => {
  it('a time is only kept when it is printed', () => {
    const t = 'Departure 18:30 · Arrival in CCU 00:30 · Show 6:30 PM · Gate 1830 hrs';
    expect(timePrinted(t, '18:30')).toBe(true);
    expect(timePrinted(t, '00:30')).toBe(true);
    expect(timePrinted('Show 6:30 PM', '18:30')).toBe(true);
    expect(timePrinted(t, '21:00')).toBe(false);
    expect(timePrinted('Seat 12A', '12:00')).toBe(false);
  });
  it('an arrival time the engine made up is never used (here the built-in reader has the real one: 00:30 next day)', async () => {
    const text = 'BOARDING PASS\nAUH Abu Dhabi  3L166  CCU Kolkata\nDate 2026-12-03 Departure 18:30 Seat 12A\n00:30 Arrival in CCU\nReservation number 1NB090';
    const r = await share('pass.jpg', photo('no_code'), ctx(text, { kind: 'travel', confidence: 0.95, travel_mode: 'flight', pnr: '1NB090', legs: [{ flight_number: '3L166', from_airport: 'AUH', to_airport: 'CCU', depart: '2026-12-03T18:30', arrive: '2026-12-03T21:00', seat: '12A' }] } as FileResult));
    const leg = r.autoCommit[0].entity.data.legs[0];
    expect(leg.depart).toBe('2026-12-03T18:30');
    expect(leg.arrive).toBe('2026-12-04T00:30');
  });
  it('a venue cut at a line break is completed from the engine; a ticket count is not a seat; icon marks are dropped', async () => {
    const text = 'Booking ID TXTEST9\n® Test Film Returns\n(2D) (Hindi)\nDate Sun, 22 Mar, 2027  Time 06:30 PM\nVenue(s) Seats\nTEST: Forum Mall, Elgin DC-N17, N18\nRoad(Screen 4)\nTXTEST9\nbookmyshow M-Ticket';
    const r = await share('m-ticket.jpg', photo('qr_small'), ctx(text, { kind: 'event_ticket', confidence: 0.9, event_name: 'Test Film Returns', venue: 'TEST: Forum Mall, Elgin Road(Screen 4)', event_start: '2027-03-22T18:30', seats: 'DC-N17, N18', booking_ref: 'TXTEST9' } as FileResult));
    const d = r.autoCommit[0].entity.data;
    expect(d.title).toBe('Test Film Returns');
    expect(d.start).toBe('2027-03-22T18:30');
    expect(d.seats).toBe('DC-N17, N18');
  });
});

describe('a hotel the engine reads, with a check-out time that is not printed', () => {
  it('check-out time not in the document: left out rather than guessed', async () => {
    const text = 'Reservation\nTest Bay Hotel\nCorniche, Abu Dhabi\nCheck-in 12 Feb 2027 15:00\nCheck-out 14 Feb 2027\nConfirmation 55-1209';
    const r = await share('hotel.jpg', photo('no_code'), ctx(text, { kind: 'travel', confidence: 0.9, travel_mode: 'hotel', hotel_name: 'Test Bay Hotel', address: 'Corniche, Abu Dhabi', check_in: '2027-02-12T15:00', check_out: '2027-02-14T11:00', pnr: '55-1209' } as FileResult));
    expect(r.autoCommit[0].entity.data).toMatchObject({ start: '2027-02-12T15:00', pnr: '55-1209' });
    expect(r.autoCommit[0].entity.data.end).toBeUndefined();
  });
});

describe('any airline\'s boarding pass, read from its standard barcode (no engine needed)', () => {
  it('route, flight, day, seat and PNR come from the code; the departure time from the pass', async () => {
    const text = 'Boarding pass\nDeparture 18:30\nPlease be at the gate 40 minutes before';
    const r = await share('pass.jpg', photo('aztec_ticket'), ctx(text));
    const t = r.autoCommit[0];
    expect(t.entity.type).toBe('trip');
    expect(t.entity.data).toMatchObject({ mode: 'flight', title: 'AUH → CCU', pnr: 'TEST12', legs: [{ from: 'AUH', to: 'CCU', number: '3L166', seat: '12A', pnr: 'TEST12' }] });
    expect(t.entity.data.legs[0].depart).toMatch(/^\d{4}-12-03T18:30$/);
    expect(t.entity.data.codes[0].format).toBe('Aztec');
  });
  it('a PDF417 pass with no time printed: the day is kept, no time is invented', async () => {
    const r = await share('pass.jpg', photo('pdf417_ticket'), ctx('BOARDING PASS'));
    const leg = r.autoCommit[0].entity.data.legs[0];
    expect(leg).toMatchObject({ from: 'DXB', to: 'LHR', number: 'EK1', seat: '32C' });
    expect(leg.depart).toMatch(/^\d{4}-10-27$/);
  });
});
