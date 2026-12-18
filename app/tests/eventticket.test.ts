// Event tickets read from the ticket itself (shared PDF, photo, ticket PDF on an email). Fixture: a
// fictitious ticket laid out like Platinumlist's (labelled boxes, QR, "COUNT 2 of 3").
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { setPdfLoader, extractPdfText } from '../src/lib/ingest/pdf';
import { parseEventTicket, looksLikeEventTicket, ticketLineOnPage } from '../src/lib/ingest/eventticket';
import { ingestFile } from '../src/lib/ingest/pipeline';
import { commit } from '../src/lib/store';
import { emptyVault, normalise } from '../src/lib/vault';

beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));
const PDF = () => new Uint8Array(readFileSync('tests/fixtures/event_ticket_platinum.pdf'));

describe('reading an event ticket', () => {
  it('a ticket PDF with labelled boxes: name, date and show time, venue, category, row and seat, order, price', async () => {
    const p = await extractPdfText(PDF(), {});
    expect(looksLikeEventTicket(p.text)).toBe(true);
    expect(parseEventTicket(p.text, p.cells)).toMatchObject({
      title: 'Desert Truck Show 2026', provider: 'Platinumlist', venue: 'Test Dune Liwa', start: '2026-12-26T20:30', doors: '19:30',
      category: 'Grandstand B - Section 2', seats: 'Row G · Seat 12', quantity: 3, ref: '40011223', amount: 80, currency: 'AED', holder: 'Test Person'
    });
    expect(ticketLineOnPage(p.cells, 2)).toBe('Ticket 3 of 3 · Row G · Seat 13');
  });
  it('the same from plain text (a photo read on the phone)', () => {
    const t = 'ORDER NUMBER\n77001122\nELECTRONIC TICKET   ADMITS ONE\nComedy Night Live | Dubai\nCATEGORY   DOORS OPEN   SHOW START\nGold   19:00 Fri 15 Jan 2027   20:00\nROW   C\nSEAT   7\nPRICE   150.00 AED Incl. of 5% VAT\nCOUNT   1 of 2';
    expect(parseEventTicket(t)).toMatchObject({ title: 'Comedy Night Live', venue: 'Dubai', start: '2027-01-15T20:00', category: 'Gold', seats: 'Row C · Seat 7', ref: '77001122', quantity: 2, amount: 150, currency: 'AED' });
  });
  it('a photo of the ticket, as the phone reads it (columns run together, OCR slips like "20f3")', () => {
    const ocr = 'PI ti li t ORDER NUMBER\natinumlis:\n40011223\nELECTRONIC TICKET ADMITS ONE\nDesert Truck Show 2026 | Liwa, Abu Dhabi\nCATEGORY DOORS OPEN SHOW START\nGrandstand B - Section 2 19:30 Sat 26 Dec 2026 20:30\nNAME Test Person TICKET # 40011223-99887766554433\nTYPE Grandstand B - Section 2 COUNT 20f3\nLOCATION Test Dune Liwa PURCHASED 21:10 Wed 16 Dec 2026\nPRICE 80.00 AED Incl. of 5% VAT ENTRANCE General Entrance\nAGE LIMIT none ROW G\nSEAT 12\nTerms and conditions hitps //pla.exampleficmitest';
    expect(looksLikeEventTicket(ocr)).toBe(true);
    expect(parseEventTicket(ocr)).toMatchObject({ title: 'Desert Truck Show 2026', venue: 'Test Dune Liwa', start: '2026-12-26T20:30', doors: '19:30', category: 'Grandstand B - Section 2', seats: 'Row G · Seat 12', quantity: 3, ref: '40011223', amount: 80, currency: 'AED', holder: 'Test Person' });
  });
  it('a phone screenshot of a ticket PDF: poster-art noise, garbled labels ("caTEGORY Doors PEN Stow TART")', () => {
    const ocr = ['— .', 'ORDER NUMBER', '£3 Platinumilst 55501234', 'ELECTRONIC TICKET ADMITS ONE', '=F', 'AS 74', 'BIG ah', 'Fie” _', '>= IN SOR “N [ ]', '582 em me ren re [=]',
      'Truck Rally 2027 | Liwa, Abu Dhabi', 'caTEGORY Doors PEN Stow TART', 'Grandstand C - Section 1 19:00 Sat 16 Jan 2027 20:00', 'NAME Test Person TICKET # 55501234-111222333444',
      'TYPE Grandstand C - Section 1 COUNT 40f5', 'LOCATION Test Dune PURCHASED 22:43 Thu 01 Jan 2027', 'PRICE 75.00 AED Incl. of 5% VAT ENTRANCE General Entrance', 'AGE LIMIT none ROW D', 'SEAT 41',
      'Terms and codons hitps pla Lcmixzqudk', 'Edit PDF Comment Highlight Draw Fill & Sign More tools'].join('\n');
    expect(parseEventTicket(ocr)).toMatchObject({ title: 'Truck Rally 2027', provider: 'Platinumlist', venue: 'Test Dune', start: '2027-01-16T20:00', doors: '19:00', category: 'Grandstand C - Section 1', seats: 'Row D · Seat 41', quantity: 5, ref: '55501234', amount: 75, currency: 'AED' });
  });
  it('"Label: value" tickets (cinema style)', () => {
    const t = 'Your e-ticket\nMovie: Test Film Returns\nCinema: Test Mall Cinemas, Screen 5\nDate: 20 Jan 2027\nShowtime: 7:30 PM\nSeats: H11, H12\nBooking ID: QW7TEST9\nAdmit 2';
    expect(parseEventTicket(t)).toMatchObject({ title: 'Test Film Returns', kind: 'movie', venue: 'Test Mall Cinemas, Screen 5', start: '2027-01-20T19:30', seats: 'Seat H11, H12', ref: 'QW7TEST9' });
  });
  it('a boarding pass or a card statement is not an event ticket', () => {
    expect(looksLikeEventTicket('BOARDING PASS\nFlight No 3L166\nSeat 12A\nGate 5\nPNR ABC123\nElectronic ticket 1234567890')).toBe(false);
    expect(looksLikeEventTicket('Credit card statement\nStatement date 15/12/2026\nMinimum amount due AED 100\nTotal amount due AED 2,000')).toBe(false);
  });
});

describe('sharing a ticket PDF to Navras', () => {
  it('becomes an event under Events with the PDF kept — not a bill, not Review', async () => {
    let n = 0;
    const r = await ingestFile({ name: 'Your electronic ticket 2/3.pdf', type: 'application/pdf', bytes: PDF() }, { channel: 'share', identity: {}, senders: [], seen: new Set(), saveBlob: async () => `blob${++n}` });
    expect(r.items).toEqual([]);
    expect(r.autoCommit).toHaveLength(1);
    expect(r.autoCommit[0].entity.type).toBe('ticket');
    expect(r.autoCommit[0].entity.data).toMatchObject({ title: 'Desert Truck Show 2026', start: '2026-12-26T20:30', ref: '40011223', seats: 'Row G · Seat 12', files: [{ name: 'Your electronic ticket 2/3.pdf', mime: 'application/pdf' }] });
  });
  it('a second ticket of the same order joins the first: one event, each ticket’s entry code kept', () => {
    const d = emptyVault();
    const src = { channel: 'share' as const, sender: 'x.pdf', subject: 'x', receivedAt: '2026-12-17T10:00:00Z' };
    const base = { kind: 'show', title: 'Desert Truck Show 2026', provider: 'Platinumlist', start: '2026-12-26T20:30', ref: '40011223', quantity: 3 };
    commit(d, { id: 'a', source: src, section: 'travel', summary: '', confidence: 1, entity: { type: 'ticket', data: { ...base, seats: 'Row G · Seat 12', codes: [{ blobId: 'q1', name: 'c.png', mime: 'image/png', label: 'Ticket 2 of 3 · Row G · Seat 12' }], qr: { blobId: 'q1', name: 'c.png', mime: 'image/png' } } } });
    commit(d, { id: 'b', source: src, section: 'travel', summary: '', confidence: 1, entity: { type: 'ticket', data: { ...base, seats: 'Row G · Seat 13', codes: [{ blobId: 'q2', name: 'c.png', mime: 'image/png', label: 'Ticket 3 of 3 · Row G · Seat 13' }] } } });
    expect(d.tickets).toHaveLength(1);
    expect(d.tickets![0].codes!.map(c => c.label)).toEqual(['Ticket 2 of 3 · Row G · Seat 12', 'Ticket 3 of 3 · Row G · Seat 13']);
    expect(d.tickets![0].seats).toBe('Row G · Seat 12; Row G · Seat 13');
    // The same ticket again as a screenshot (same code, no page label): not a third code.
    commit(d, { id: 'c', source: src, section: 'travel', summary: '', confidence: 1, entity: { type: 'ticket', data: { ...base, codes: [{ blobId: 'q3', name: 'c.png', mime: 'image/png', text: 'CODE-2' }] } } });
    commit(d, { id: 'd', source: src, section: 'travel', summary: '', confidence: 1, entity: { type: 'ticket', data: { ...base, codes: [{ blobId: 'q4', name: 'c.png', mime: 'image/png', text: 'CODE-2' }] } } });
    expect(d.tickets![0].codes).toHaveLength(3);
  });
  it('a photo of a bill shared the same way goes to Bills (never a note)', async () => {
    const r = await ingestFile({ name: 'IMG-20261217-WA0003.jpg', type: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) }, { channel: 'share', identity: {}, senders: [], seen: new Set(), ocr: async () => 'Test Power Company\nElectricity bill\nAccount 5550012\nAmount due AED 230.00\nDue date 25 Dec 2026' });
    expect(r.items).toEqual([]);
    expect(r.autoCommit.map(x => [x.entity.type, x.entity.data.amount, x.entity.data.dueDate])).toEqual([['bill', 230, '2026-12-25']]);
  });
});

describe('events added as trips before', () => {
  it('move to Events (no PNR box for an event)', () => {
    const v = emptyVault();
    v.trips.push({ id: 't1', createdAt: '', source: { channel: 'manual' }, mode: 'event', title: 'Test Concert', start: '2027-02-01T20:00:00', pnr: 'ORD123' } as any);
    v.trips.push({ id: 't2', createdAt: '', source: { channel: 'manual' }, mode: 'hotel', title: 'Test Hotel', start: '2027-02-01' } as any);
    v.migrations = [];
    const m = normalise(v);
    expect(m.trips.map(t => t.id)).toEqual(['t2']);
    expect(m.tickets).toEqual([expect.objectContaining({ id: 't1', title: 'Test Concert', start: '2027-02-01T20:00', ref: 'ORD123' })]);
  });
});
