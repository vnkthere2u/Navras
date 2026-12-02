import { it, expect, beforeAll, describe } from 'vitest';
import { readFileSync } from 'node:fs';
import { setPdfLoader } from '../src/lib/ingest/pdf';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { otpFirewall } from '../src/lib/ingest/firewall';

beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));
const identity = { fullName: 'Vinayak Chaudhary', dob: '1990-07-15' };
const ctx = () => ({ channel: 'email' as const, identity, senders: [], seen: new Set<string>() });

// The user's real Shiprocket email, forwarded from Gmail (text part, as Gmail sends it).
const shiprocketText = `---------- Forwarded message ---------
From: Shiprocket <info@net.shiprocket.in>
Date: Fri, 6 Nov 2026, 7:39 pm
Subject: Vinayaj C, your Kerrato Hair Fibers order has been delivered!
To: <someone@gmail.com>

Dear Vinayaj,
Your order has been delivered!
Your Kerrato Hair Fibers package has been delivered!
Thank you for shopping with Kerrato Hair Fibers.
Rate Your Delivery Experience
Order Details:Total 1 items
Hair Fibres - 50gm / Jet Black
Qty: 3 | Price : ₹3349.00
Discount : ₹334.90
Subtotal : ₹9042.30
Total Amount ₹9042.30
Shipping Details:
Order ID :#52041
Courier : BLUE DART
AWB No. :77277170666
Please contact Kerrato Hair Fibers at www.kerrato.com if you have any product-related query or need help with your order.
Note:Shiprocket never request to share phone number, bank account details, card number, CVV or OTP from its End Users.
Stay Alert: Do not share your mobile number on unknown websites or apps. Shiprocket will never ask for your OTP or password.`;

const mail = (subject: string, id: string, extra = '') =>
  `From: Vinayak <me@gmail.com>\r\nTo: x@navras.org\r\nSubject: ${subject}\r\nMessage-ID: <${id}@t>\r\nDate: Wed, 02 Dec 2026 18:43:00 +0530\r\nMIME-Version: 1.0\r\n${extra}`;

describe('user samples', () => {
  it('Shiprocket footer warning is not treated as an OTP email', () => {
    expect(otpFirewall({ subject: 'your order has been delivered!', text: shiprocketText }).blocked).toBe(false);
  });
  it('Shiprocket delivered email → Orders, with item, amount, courier, AWB', async () => {
    const raw = mail('Fwd: Vinayaj C, your Kerrato Hair Fibers order has been delivered!', 's1', `Content-Type: text/plain; charset=utf-8\r\n\r\n${shiprocketText}`);
    const r = await ingestRawEmail(raw, ctx());
    expect(r.blocked).toHaveLength(0);
    expect(r.items[0].section).toBe('orders');
    expect(r.items[0].source.sender).toContain('shiprocket');
    expect(r.items[0].entity.data).toMatchObject({ status: 'delivered', amount: 9042.3, courier: 'Blue Dart', trackingNo: '77277170666', orderId: '52041' });
    expect(r.items[0].entity.data.items).toMatch(/Kerrato Hair Fibers|Hair Fibres/);
  });
  it('Deem statement opens with the rule written in the email (first 4 letters + DDMMYY)', async () => {
    const pdf = readFileSync(new URL('./fixtures/deem_locked.pdf', import.meta.url)).toString('base64').replace(/(.{76})/g, '$1\r\n');
    const body = `---------- Forwarded message ---------\r\nFrom: <no-reply@deem.io>\r\nDate: Sat, 28 Nov 2026, 2:42 am\r\nSubject: Deem Credit Card e-Statement - Deem World Mastercard - November 2026\r\nTo: <vinayakachaudhary@gmail.com>\r\n\r\nDear Valued Customer,\r\nPlease find enclosed your monthly e-statement for Deem Credit Card ending xxxxxxxxxxxx8586.\r\nYour e-statement is secured with a password, which is a combination of the first four letters of your name (in uppercase) and your date of birth in the DDMMYY format.\r\nFor example:\r\nIf your name is AHMED and your date of birth is 12/01/2020, your password will be AHME120120\r\nIf your name is ALI AKBAR and your date of birth is 14/05/1999, your password will be ALIA140599\r\n`;
    const raw = mail('Fwd: Fwd: Deem Credit Card e-Statement - Deem World Mastercard - November 2026', 'deem1',
      `Content-Type: multipart/mixed; boundary="B"\r\n\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n--B\r\nContent-Type: application/pdf; name="CARD2026No0123576.pdf"\r\nContent-Disposition: attachment; filename="CARD2026No0123576.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${pdf}\r\n--B--\r\n`);
    const r = await ingestRawEmail(raw, ctx());
    expect(r.lockedPdf ?? []).toHaveLength(0);
    expect(r.items[0].entity.data).toMatchObject({ last4: '8586', outstanding: 4812.35, currency: 'AED', dueDate: '2026-12-23', minDue: 240.62 });
  });
});

import { readPasswordRule, ruleCandidates } from '../src/lib/ingest/pwrule';
describe('password rules written in emails', () => {
  it('Deem worked examples → exact rule', () => {
    const r = readPasswordRule('If your name is ALI AKBAR and your date of birth is 14/05/1999, your password will be ALIA140599');
    expect(r!.describe).toBe('first 4 letters of your name (capitals) + date of birth as DDMMYY');
    expect(ruleCandidates(r, { fullName: 'Vinayak Chaudhary', dob: '1990-07-15' })[0]).toBe('VINA150790');
  });
  it('wording only: name letters + DOB format', () => {
    const r = readPasswordRule('Your statement is password protected. The password is the first four letters of your name in uppercase followed by your date of birth in DDMM format.');
    expect(ruleCandidates(r, { fullName: 'Riya Shah', dob: '1994-05-14' })).toContain('RIYA1405');
  });
  it('wording only: PAN + DOB', () => {
    const r = readPasswordRule('To open, use your PAN in capital letters followed by date of birth in DDMMYYYY format as the password.');
    expect(ruleCandidates(r, { pan: 'abcpk1234f', dob: '1988-04-12' })).toContain('ABCPK1234F12041988');
  });
});
