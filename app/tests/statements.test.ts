import { it, expect, describe, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { extractGeneric } from '../src/lib/ingest/extract';
import { setPdfLoader, extractPdfText } from '../src/lib/ingest/pdf';

beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));

// Text exactly as the PDF reader lays it out (3+ spaces between boxes), including Arabic labels.
const MAWARID = [
  'CREDIT CARD STATEMENT ACCOUNT   كشف حساب البطاقة الائتمانية',
  'MR VINAYAK CHAUDHARY',
  'Card Account Number   رقم حساب البطاقة   Statement Date   تاريخ كشف الحساب',
  '00012209   15/11/2026',
  'Credit Limit   الحد الائتماني   Available Credit Limit   الحد الائتماني المتوفر',
  '60,000.00   49,734.49',
  'Cash Limit   الحد النقدي   Available Cash Limit   الحد النقدي المتوفر',
  '54,000.00   49,734.49',
  'Payment Due Date   تاريخ استحقاق السداد   Min. Monthly Payment   الحد الأدنى الشهري للسداد',
  '05/12/2026   1,968.13',
  'Transaction Date   Transaction Description   Debit in AED   Credit in AED',
  'Opening Balance   19,978.04',
  '26/10/2026   THANK YOU - RECD PAYMENT TOWARDS CC   19,978.50',
  '15/10/2026   ADNOC AL SALAM 915   ABUDHABI   UAE   206.98',
  'Previous Balance   الرصيد السابق   New Transactions   المعاملات الجديدة   Profit   الربح   New Payments / Credits   الدفعات الجديدة   Current Outstanding   الرصيد المستحق',
  '19,978.04   11,632.00   308.66   21,653.19   10,265.51'
].join('\n');

const DEEM = [
  'deem   Statement Period:   2026/10/28 TO 2026/11/27   CIF:   0451078',
  'VINAYAK CHAUDHARY RAVI CHAUDHARY',
  'Deem World Mastercard Credit Card',
  'Summary of Accounts',
  'Credit Limit   Available Credit Limit   Statement Date   Payment Due Date   Minimum Payment Due',
  'الحد الائتماني   الحد الائتماني المتاح   تاريخ كشف الحساب   تاريخ استحقاق الدفع   الحد الأدنى للدفع',
  'AED 10,000   AED 10,000.00   27-Nov-2026   18-Dec-2026   AED 0.00',
  'Previous Statement Payment Due   Purchases/Cash Advance   Interest/Charges   Payments/Credits   Total Payment Due',
  'المبلغ المستحق لكشف الحساب السابق   المشتريات/السلفة النقدية   الفوائد/ الرسوم   المدفوعات/ الائتمان   اجمالي الدفعة المستحقة',
  'AED 1,250.00   AED 3,812.35   AED 0.00   AED 250.00   AED 4,812.35'
].join('\n');

describe('card statements with label boxes above value boxes', () => {
  it('Mawarid (bilingual boxes, AED without currency symbols, summary row)', () => {
    const e = extractGeneric('Mawarid Finance <estatement@mawarid.ae>', 'Credit Card Statement - November 2026', MAWARID)!;
    expect(e.section).toBe('money');
    expect(e.entity.data).toMatchObject({ outstanding: 10265.51, minDue: 1968.13, dueDate: '2026-12-05', statementDate: '2026-11-15', limit: 60000, currency: 'AED' });
    expect(e.missing).toEqual([]);
  });
  it('Deem (label row, Arabic row, value row; Total Payment Due in a second table)', () => {
    const e = extractGeneric('<no-reply@deem.io>', 'Deem Credit Card e-Statement - Deem World Mastercard - November 2026', DEEM)!;
    expect(e.entity.data).toMatchObject({ outstanding: 4812.35, minDue: 0, dueDate: '2026-12-18', statementDate: '2026-11-27', limit: 10000, currency: 'AED' });
  });
  it('real PDF laid out like Mawarid reads the same way', async () => {
    const pdf = await extractPdfText(new Uint8Array(readFileSync(new URL('./fixtures/mawarid_like.pdf', import.meta.url))), {});
    const e = extractGeneric('Mawarid Finance <estatement@mawarid.ae>', 'Credit Card Statement', pdf.text)!;
    expect(e.entity.data).toMatchObject({ outstanding: 10265.51, minDue: 1968.13, dueDate: '2026-12-05', limit: 60000, currency: 'AED' });
  });
});
