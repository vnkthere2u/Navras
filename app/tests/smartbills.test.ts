import { describe, it, expect } from 'vitest';
import { extractGeneric, scoredDue } from '../src/lib/ingest/extract';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';

// Utility bill in a box layout (labels and values in separate cells/lines), like TAQA.
const TAQA_LINES = `Residential
ACCOUNT NUMBER 1234567890
BILL NUMBER 987654321012
PROPERTY TYPE
TEST PERSON
YOUR HOME BILL
01/December/2026
TOTAL TO PAY BY
15/December/2026
AED 373.05
AT A GLANCE
Charges include VAT. View your bill for the VAT breakdown
Balance from previous bill
0
Electricity
Expat Tariff
23.35
Water
Expat Tariff
24.7
Authority Fees
325
TOTAL TO PAY INCL VAT
AED 373.05
MAKE A PAYMENT VIEW MY BILL`;

const TAQA_HTML = `<html><body><table><tr><td><img alt="TAQA"></td><td>Residential<br>ACCOUNT NUMBER 1234567890<br>BILL NUMBER 987654321012</td></tr>
<tr><td>YOUR HOME BILL<br>01/December/2026</td></tr>
<tr><td>TOTAL TO PAY BY<br>15/December/2026</td><td><span>AED</span> <b>373.05</b></td></tr>
<tr><td>Balance from previous bill</td><td>0</td></tr>
<tr><td>Electricity<br><small>Expat Tariff</small></td><td>23.35</td></tr>
<tr><td>Water<br><small>Expat Tariff</small></td><td>24.7</td></tr>
<tr><td>Authority Fees</td><td>325</td></tr>
<tr><td>TOTAL TO PAY <small>INCL VAT</small></td><td>AED 373.05</td></tr></table></body></html>`;

describe('bills read from any layout', () => {
  it('box layout: total to pay + due date on separate lines', () => {
    const g = extractGeneric('TAQA Distribution <noreply@taqadistribution.com>', 'YOUR HOME BILL', TAQA_LINES, '2026-12-02T10:00:00Z')!;
    expect(g.section).toBe('bills');
    expect(g.entity.data).toMatchObject({ amount: 373.05, currency: 'AED', dueDate: '2026-12-15', category: 'utility' });
    expect(g.missing).toEqual([]);
  });
  it('HTML-only email with a stub text part, forwarded', async () => {
    const raw = [
      'From: Someone <me@example.com>', 'To: x@navras.org', 'Subject: Fwd: YOUR HOME BILL', 'Message-ID: <taqa1@t>', 'Date: Wed, 02 Dec 2026 21:09:00 +0400',
      'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="A"', '',
      '--A', 'Content-Type: text/plain; charset=utf-8', '', '---------- Forwarded message ---------', 'From: TAQA Distribution <noreply@taqadistribution.com>', 'Date: Wed, 2 Dec 2026 at 1:09 pm', 'Subject: YOUR HOME BILL', '', 'YOUR HOME BILL', '',
      '--A', 'Content-Type: text/html; charset=utf-8', '', `<div>---------- Forwarded message ---------<br>From: TAQA Distribution &lt;noreply@taqadistribution.com&gt;<br>Date: Wed, 2 Dec 2026 at 1:09 pm<br>Subject: YOUR HOME BILL<br><br></div>${TAQA_HTML}`, '--A--', ''
    ].join('\r\n');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    expect(r.items[0].entity.data).toMatchObject({ payee: 'TAQA Distribution', amount: 373.05, currency: 'AED', dueDate: '2026-12-15' });
  });
  it('other wordings', () => {
    expect(scoredDue('Bill Date 01 Nov 2026\nAmount Payable\nRs. 1,240.00\nPay before 20 Nov 2026', 'INR', '2026-11-02')).toEqual({ amount: { amount: 1240, currency: 'INR' }, dueDate: '2026-11-20' });
    expect(scoredDue('Your bill of ₹ 899 is generated on 03-11-2026. Please pay by 18-11-2026 to avoid late fee of ₹ 100.', 'INR', '2026-11-03')).toEqual({ amount: { amount: 899, currency: 'INR' }, dueDate: '2026-11-18' });
    expect(scoredDue('Previous balance AED 120.00\nPayment received AED 120.00\nCurrent charges AED 245.50\nDue date: 28/12/2026', 'AED', '2026-12-01')).toEqual({ amount: { amount: 245.5, currency: 'AED' }, dueDate: '2026-12-28' });
  });
});
