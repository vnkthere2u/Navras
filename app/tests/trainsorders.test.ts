// IRCTC e-tickets and a Flipkart "order placed" email — layouts as they come out of the PDF /
// HTML readers. Names, numbers and addresses are fictitious.
import { describe, it, expect } from 'vitest';
import { parseTrainTicket, seatStatus } from '../src/lib/ingest/trains';
import { ingestDocumentText, ingestRawEmail } from '../src/lib/ingest/pipeline';
import { mergeTrip } from '../src/lib/ingest/flights';

const ERS = `Electronic Reservation Slip (ERS)-Normal User
Booked From   To
HOWRAH JN (HWH)   HOWRAH JN (HWH)   NEW DELHI (NDLS)
Start Date* 14-Jan-2027   Departure* 16:50 14-Jan-2027   Arrival* 10:05 15-Jan-2027
PNR   Train No./Name   Class
6100000001   12301 / RAJDHANI EXP   AC 3 TIER (3A)
Quota   Distance   Booking Date
TATKAL (TQ)   1447 KM   13-Jan-2027 10:01:12 HRS
Passenger Details
Catering
# Name   Age   Gender   Booking Status   Current Status
Service Option
1. RAHUL VERMA   34   M   VEG   CNF/B2/21/LOWER   CNF /B2/21/LOWER
2. PRIYA VERMA   31   F   VEG   TQWL/4   RAC /7
3. ARJUN VERMA   8   M   VEG   TQWL/5   TQWL /2
Transaction ID: 100000000000001
Payment Details
Ticket Fare   ₹ 9,870.00
IRCTC Convenience Fee (Incl. of GST)   ₹ 35.40
Total Fare (all inclusive)   ₹ 9,905.40`;

describe('IRCTC e-ticket', () => {
  it('reads train, class, quota, stations, times and every passenger', () => {
    const t = parseTrainTicket(ERS)!;
    expect(t).toMatchObject({ mode: 'train', pnr: '6100000001', number: '12301', carrier: 'Rajdhani Exp', title: 'Howrah Jn → New Delhi', bookingNo: '100000000000001', amount: 9905.4, currency: 'INR', provider: 'IRCTC' });
    expect(t.legs![0]).toMatchObject({ from: 'HWH', to: 'NDLS', depart: '2027-01-14T16:50', arrive: '2027-01-15T10:05', cabin: 'Third AC (3A)', quota: 'Tatkal', distanceKm: 1447, minutes: 1035, meal: 'Veg' });
    expect(t.passengers!.map(p => [p.name, p.age, p.gender, p.status, p.seat ?? null, p.bookedStatus ?? null])).toEqual([
      ['Rahul Verma', 34, 'M', 'Confirmed', 'B2 · 21 · Lower', null],
      ['Priya Verma', 31, 'F', 'RAC 7', null, 'Waitlist 4'],
      ['Arjun Verma', 8, 'M', 'Waitlist 2', null, 'Waitlist 5']
    ]);
  });
  it('a shared IRCTC PDF goes to Travel as a train trip, not a note', () => {
    const out: any[] = [];
    ingestDocumentText(ERS, 'HWH_TO_NDLS.pdf', 'HWH_TO_NDLS', (...a: any[]) => out.push(a));
    expect(out).toHaveLength(1);
    expect(out[0][0]).toBe('travel');
    expect(out[0][4]).toMatchObject({ mode: 'train', pnr: '6100000001' });
  });
  it('a later status update moves waitlisted passengers to confirmed', () => {
    const t: any = parseTrainTicket(ERS)!;
    const upd = parseTrainTicket(ERS.replace('TQWL/4   RAC /7', 'TQWL/4   CNF /B2/24/UPPER'))!;
    const notes = mergeTrip(t, upd, '2027-01-14');
    expect(t.passengers[1]).toMatchObject({ status: 'Confirmed', seat: 'B2 · 24 · Upper' });
    expect(notes).toContain('Priya Verma: RAC 7 → Confirmed B2 · 24 · Upper');
  });
  it('berth codes', () => {
    expect(seatStatus('CNF/S5/12/SU')).toEqual({ status: 'Confirmed', seat: 'S5 · 12 · Side Upper' });
    expect(seatStatus('GNWL/33')).toEqual({ status: 'Waitlist 33' });
  });
});

const FK_HTML = `<html><body><table><tr><td>Flipkart</td><td>Order Placed</td></tr>
<tr><td>Hi Customer,<br>Your order has been successfully placed.</td><td>Order placed on <b>Oct 08, 2023</b><br>Order ID <b>OD400000000000000100</b></td></tr>
<tr><td>Placed</td><td>Packed</td><td>Shipped</td><td>Delivered</td></tr>
<tr><td>Delivery</td><td>on Mon, Oct 09, 2023 by 11:00 PM</td><td>Delivery Address<br>Asha K<br>12 Park Street<br>Kolkata 700016</td></tr>
<tr><td>Amount Paid</td><td>Rs. 7797</td></tr>
<tr><td>You will receive the next update when the item in your order is packed/shipped by the seller.</td></tr>
<tr><td>Seagate One Touch with Password Protection for Windows &amp; Mac with 3 years Data Recovery Services - Portable 4 TB External Hard Disk Drive (HDD)</td><td>Rs. 7748.0</td></tr>
<tr><td>Delivery on Mon, Oct 09, 2023 by 11:00 PM<br>Seller: MPDSLERetail<br>Qty: 1</td></tr>
<tr><td>Item(s) total</td><td>Rs. 7797</td></tr><tr><td>Amount Paid</td><td>Rs. 7797</td></tr></table></body></html>`;

describe('Flipkart order placed', () => {
  it('is Ordered (not Shipped), with the full product name and delivery date', async () => {
    const raw = ['From: Flipkart.com <no-reply@nct.flipkart.com>', 'To: x@navras.org', 'Subject: Your Order for Seagate One Touch with... has been successfully placed', 'Message-ID: <fk1@t>', 'Date: Sun, 8 Oct 2023 20:10:00 +0530', 'Content-Type: text/html; charset=utf-8', '', FK_HTML, ''].join('\r\n');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    const o = [...r.items, ...r.autoCommit][0].entity.data;
    expect(o).toMatchObject({ merchant: 'Flipkart', orderId: 'OD400000000000000100', status: 'ordered', expected: '2023-10-09', amount: 7797 });
    expect(o.items).toMatch(/^Seagate One Touch with Password Protection .* \(HDD\)$/);
  });
});
