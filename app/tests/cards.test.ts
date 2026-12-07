// RBL and YES Bank card statement emails and PDFs (layouts as read from the files; names,
// addresses and numbers fictitious).
import { describe, it, expect } from 'vitest';
import { ingestRawEmail, ingestDocumentText } from '../src/lib/ingest/pipeline';
import { readPasswordRule, ruleCandidates } from '../src/lib/ingest/pwrule';
import { commit } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';
const RBL_MAIL = `HI ASHA KAPOOR,
Thank you for using RBL Bank Credit Card. You can now access the password protected e-statement for your RBL Bank Card number XXXX98.
Total Amount Due   Minimum Amount Due   Payment Due Date
₹0   ₹0   07 FEB 2026
How to view your statement:
Open Attachment
Your Password
First 4 letters of your name as mentioned on your Card in CAPITAL LETTERS & your date of birth in DDMMYY format.
For eg. Anshil born on 14 Sept 1987 Password is ANSH140987
Enter Password
Choose any of the following to pay your bill:
NEFT   Net Banking   Debit Card
Cash/Cheque   UPI   NACH/SI
Note: For every cash payment, a deposit charge of Rs. 100/- is applicable.`;
const YES_MAIL = `Dear ASHA KAPOOR,
Thank you for banking with YES BANK.
Your YES BANK Credit Card statement is now available. Please find the e-statement attached for your reference.
Summary of your Account Statement: -
Statement Period   15/07/2026 To 14/08/2026
Total Amount Due   Rs.50,194.96
Minimum Amount Due   Rs.1,577.59
Payment Due Date   03/09/2026
We encourage you to make your payment on or before the due date to ensure uninterrupted card privileges and to avoid interest or late payment charges.
Important: The password required to open your statement has been updated to improve your experience. Please read the password instructions provided in this email carefully before opening the statement.
How to open your e-statement:
The password is your Date of Birth in DDMMYYYY format.
For example:
Date of Birth   Password << DDMMYYYY >>
01-Aug-1984   01081984
12-March-1982   12031982
Click here to conveniently pay your credit card outstanding`;
const RBL_PDF = `Hello, ASHA KAPOOR   Your monthly Credit Card Statement   RBLBANK
12 PARK STREET   apno ka bank
KOLKATA
WB- 700016   Your kind attention! Account Overdue! Please clear dues immediately.
C-KYC ID: 20000000000000   THE MONTH GONE BY!
ACCOUNT SUMMARY (IN INR)   All figures in INR
Card Number   XXXXXXXXXXXXXX98   Date   Description   Amount ₹
Total Amount Due   0.00   12 Jan 2026   Credit Balance Adjustment   134.91
Min. Amt. Due   0.00   18 Jan 2026   Goods & Service Tax   0.00
Payment Due Date   Not Applicable
Last Bill Amount   -134.91
- Payments & Credits   0.00
+ New Purchases   134.91
- Transferred to EMI   0.00
+ Monthly EMI Debits   0.00
+ Fees & Charges   0.00
+ Goods & Services Tax   0.00
Statement Period   19-06-2023 to 18-01-2026
Statement Date   18-01-2026
Total Credit Limit   34,000.00
Available Credit Limit   34,000.00
Available Cash Limit   9,520.00
EASY WAYS TO PAY YOUR CREDIT CARD BILLS.
REWARD SUMMARY
Opening Balance   0
Earned   0
Redeemed   0
Available Reward Points   0
Points to Expire On 31-01-2026   0
Pay via NEFT
Payee Name: ( Name on your RBL Bank Credit Card)
Bank Name : RBL Bank   IFSC code : RATN0CRCARD`;
const YES_PDF = `Credit Card Statement
YES BANK Uni
Your Name & Address   Click here to update your address.
ASHA KAPOOR   Registered Mobile Number
12 PARK STREET   +9190XXXXXX11
KOLKATA 700016   Registered Email Id
Overview   Statement Summary
Statement for YES BANK Card Number 5471XXXXXXXX1234
Statement Period:   Credit Limit:   Previous Balance :
15/07/2026 To 14/08/2026   Rs. 4,00,000.00   Rs. 0.00
Statement Date : 14/08/2026   Available Credit Limit:   Current Purchases / Cash Advance
Rs. 3,49,805.04   & Other Charges :
Total Amount Due:   Cash Limit:   Rs. 50,194.96 Dr
Rs. 50,194.96   Rs. 1,20,000.00
Minimum Amount Due:   Available Cash Limit:   Payment & Credits Received :
Rs. 1,577.59   Rs. 1,20,000.00   Rs. 0.00
Payment Due Date: 03/09/2026
Statement Details
Date   Transaction Details   Merchant Category   Amount (Rs.)
03/08/2026   SBB CFF FFS Mobile Tic Bern CHE - Ref No: MT262160478000010000046   Transportation Services   13,974.76 Dr
03/08/26 118.00 CHF - Ref No: MT262160478000010000046   Transportation Services
03/08/2026   SBB WEBSHOP Bern CHE - Ref No: MT262160478000010000047   Transportation Services   35,634.80 Dr
03/08/26 300.00 CHF - Ref No: MT262160478000010000047   Transportation Services
05/08/2026   TRANSPORTATION TRANSACTION FEE - Ref No: 0999999980805010178294   356.35 Dr
05/08/2026   TRANSPORTATION TRANSACTION FEE - Ref No: 0999999980805010217837   139.75 Dr
14/08/2026   GOODS & SERVICES TAX - GST @ 18%   89.30 Dr
------------------End of the Statement------------------`;

// Exact line order pdf.js produces from the real YES PDF (labels and values interleaved).
const YES_PDF_REAL = `Credit Card Statement
YES BANK Uni
Your Name & Address   Click here to update your address. To update your email
ASHA KAPOOR   Registered Mobile Number
12 PARK STREET   +9190XXXXXX11
KOLKATA 700016
Overview   Statement Summary
Statement for YES BANK Card Number 5471XXXXXXXX5678
Previous Balance :
Rs. 0.00
Statement Period:   Credit Limit:
15/07/2026 To 14/08/2026   Rs. 4,00,000.00
Current Purchases / Cash Advance
Available Credit Limit:   & Other Charges :
Statement Date : 14/08/2026
Rs. 3,49,805.04   Rs. 50,194.96 Dr
Total Amount Due:   Cash Limit:
Payment & Credits Received :
Rs. 50,194.96   Rs. 1,20,000.00
Rs. 0.00
Minimum Amount Due:   Available Cash Limit:
Rs. 1,577.59   Rs. 1,20,000.00
Payment Due Date: 03/09/2026   YES ONLINE   Other Mode
(NetBanking)
Statement Details
Date   Transaction Details   Merchant Category   Amount (Rs.)
03/08/2026 SBB CFF FFS Mobile Tic Bern CHE - Ref No: MT262160478000010000046   Transportation Services   13,974.76 Dr
Page 1 of 5`;

const mail = (from: string, subject: string, date: string, body: string) => ['From: ' + from, 'To: x@navras.org', 'Subject: ' + subject, `Message-ID: <${Math.random()}@t>`, 'Date: ' + date, 'Content-Type: text/plain; charset=utf-8', '', body, ''].join('\r\n');
const doc = (t: string, from: string) => { const a: any[] = []; ingestDocumentText(t, from, 'Credit Card Statement', (...x: any[]) => a.push(x), '2026-08-15T10:00:00Z'); return a[0]; };
const id = { fullName: 'Asha Kapoor', dob: '1990-03-21' };

describe('RBL Bank', () => {
  it('reads the password rule from the email', () => {
    expect(ruleCandidates(readPasswordRule(RBL_MAIL), id)[0]).toBe('ASHA210390');
  });
  it('statement with nothing due: 0.00, no due date asked, card ••98, limit', () => {
    const [section, summary, , type, data, extra] = doc(RBL_PDF, 'RBL Bank <statements@rblbank.com>');
    expect([section, type]).toEqual(['money', 'card']);
    expect(summary).toBe('RBL Bank card ••98 statement · nothing due');
    expect(data).toMatchObject({ institution: 'RBL Bank', last4: '98', outstanding: 0, minDue: 0, statementDate: '2026-01-18', limit: 34000 });
    expect(data.dueDate).toBeUndefined();
    expect(extra.missing).toEqual([]);
  });
});

describe('YES Bank', () => {
  it('email: bank name from the domain, statement date = end of period', async () => {
    const r = await ingestRawEmail(mail('estatement <estatement@yes.bank.in>', 'Your YES BANK Credit Card E-Statement', 'Sat, 15 Aug 2026 10:00:00 +0530', YES_MAIL), { channel: 'email', identity: id, senders: [], seen: new Set() });
    expect([...r.items, ...r.autoCommit][0].entity.data).toMatchObject({ institution: 'YES Bank', outstanding: 50194.96, minDue: 1577.59, dueDate: '2026-09-03', statementDate: '2026-08-14' });
    expect(ruleCandidates(readPasswordRule(YES_MAIL), id)).toEqual(['21031990']);
  });
  it('statement PDF', () => {
    expect(doc(YES_PDF, 'estatement <estatement@yes.bank.in>')[4]).toMatchObject({ institution: 'YES Bank', last4: '1234', outstanding: 50194.96, minDue: 1577.59, dueDate: '2026-09-03', statementDate: '2026-08-14', limit: 400000 });
  });
  it('real YES PDF line order (labels and values interleaved) reads the same', () => {
    expect(doc(YES_PDF_REAL, 'estatement <estatement@yes.bank.in>')[4]).toMatchObject({ institution: 'YES Bank', last4: '5678', outstanding: 50194.96, minDue: 1577.59, dueDate: '2026-09-03', statementDate: '2026-08-14', limit: 400000 });
  });
  it('mail without a card number and the PDF land on the same card (no duplicates)', () => {
    const v = emptyVault();
    const src = { channel: 'email' as const };
    commit(v, { id: '1', source: src, section: 'money', summary: '', confidence: 1, entity: { type: 'card', data: { institution: 'YES Bank', last4: '1234', outstanding: 100, dueDate: '2026-08-03' } } });
    commit(v, { id: '2', source: src, section: 'money', summary: '', confidence: 1, entity: { type: 'card', data: { institution: 'YES Bank', outstanding: 50194.96, dueDate: '2026-09-03' } } });
    commit(v, { id: '3', source: src, section: 'money', summary: '', confidence: 1, entity: { type: 'card', data: { institution: 'YES Bank', last4: '34', outstanding: 50194.96, dueDate: '2026-09-03' } } });
    expect(v.cards).toHaveLength(1);
    expect(v.cards[0]).toMatchObject({ last4: '1234', outstanding: 50194.96, dueDate: '2026-09-03' });
  });
});
