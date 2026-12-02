import { describe, it, expect } from 'vitest';
import { parseDate, extractGeneric, labeled } from '../src/lib/ingest/extract';
import { parseMoney, fmtMoney, toINR, allMoney } from '../src/lib/money';
import { parseInvestmentStatement, parseInvestmentEmail } from '../src/lib/ingest/invest';
import { parseVcf } from '../src/lib/ingest/vcf';

describe('dates', () => {
  it('handles ordinals, weekdays and dots', () => {
    expect(parseDate('Pay by 15th December 2026')).toBe('2026-12-15');
    expect(parseDate('due on Tuesday, 5th of Jan 2027')).toBe('2027-01-05');
    expect(parseDate('December 3rd, 2026')).toBe('2026-12-03');
    expect(parseDate('15.12.2026')).toBe('2026-12-15');
    expect(parseDate('2026/12/15')).toBe('2026-12-15');
  });
});

describe('money', () => {
  it('detects currencies', () => {
    expect(parseMoney('Total: $12.99')).toEqual({ amount: 12.99, currency: 'USD' });
    expect(parseMoney('AED 1,250.50 due')).toEqual({ amount: 1250.5, currency: 'AED' });
    expect(parseMoney('Rs.1,234/-')).toEqual({ amount: 1234, currency: 'INR' });
    expect(parseMoney('49.00 EUR')).toEqual({ amount: 49, currency: 'EUR' });
    expect(parseMoney('₹ 2,49,999.00')).toEqual({ amount: 249999, currency: 'INR' });
  });
  it('formats in own currency and converts', () => {
    expect(fmtMoney(12.99, 'USD')).toBe('$12.99');
    expect(fmtMoney(1250, 'INR')).toBe('₹1,250');
    expect(toINR(10, 'USD', { inrPer: { USD: 90 }, at: '', source: 'live' })).toBe(900);
  });
  it('finds all amounts', () => expect(allMoney('Plan ₹199, tax ₹36, total ₹235').map(m => m.amount)).toEqual([199, 36, 235]));
});

describe('bills: due dates & amounts in different layouts', () => {
  it('table header row + values row', () => {
    const t = 'Bill Date   Due Date   Amount Payable\n01/12/2026   18/12/2026   2,148.00';
    expect(labeled.dueDate(t)).toBe('2026-12-18');
    expect(labeled.totalDue(t)?.amount).toBe(2148);
  });
  it('label on one line, value on the next', () => {
    const e = extractGeneric('BSES <bills@bsesdelhi.com>', 'Electricity bill for November', 'Amount Payable\nRs. 3,412.00\nDue Date\n20-Dec-2026\n');
    expect(e!.section).toBe('bills');
    expect(e!.entity.data).toMatchObject({ amount: 3412, dueDate: '2026-12-20', currency: 'INR' });
    expect(e!.missing).toEqual([]);
  });
  it('“on or before” phrasing and ordinal date', () => {
    const e = extractGeneric('ICICI Lombard <care@icicilombard.com>', 'Premium due reminder', 'Your policy premium of ₹18,450 is due. Please pay on or before 15th January 2027 to keep the cover active.');
    expect(e!.entity.data).toMatchObject({ amount: 18450, dueDate: '2027-01-15', category: 'insurance' });
  });
  it('foreign currency bill', () => {
    const e = extractGeneric('DEWA <billing@dewa.gov.ae>', 'Your DEWA bill', 'Total amount due: AED 612.40\nDue date: 28/12/2026');
    expect(e!.entity.data).toMatchObject({ amount: 612.4, currency: 'AED', dueDate: '2026-12-28' });
  });
  it('flags missing due date instead of guessing', () => {
    const e = extractGeneric('X <a@x.com>', 'Your invoice', 'Invoice total ₹999');
    expect(e!.missing).toContain('dueDate');
  });
});

describe('subscriptions: validity', () => {
  it('Netflix next billing date', () => {
    const e = extractGeneric('Netflix <info@account.netflix.com>', 'Your Netflix membership', 'Thanks for being a member. Plan: Premium ₹649/month. Your next billing date is 2 January 2027.', '2026-12-02T10:00:00Z');
    expect(e!.section).toBe('subscriptions');
    expect(e!.entity.data).toMatchObject({ amount: 649, validTill: '2027-01-02', cycle: 'monthly', validEstimated: false });
  });
  it('Google Play renewal in USD', () => {
    const e = extractGeneric('Google Play <googleplay-noreply@google.com>', 'Your Google Play Order Receipt', "You've subscribed to ChatHelper Pro.\nTotal: $19.99/month\nAuto-renews on Jan 15, 2027. Cancel anytime.", '2026-12-15T10:00:00Z');
    expect(e!.entity.data).toMatchObject({ store: 'google_play', amount: 19.99, currency: 'USD', validTill: '2027-01-15' });
  });
  it('billing period range uses the end date', () => {
    const e = extractGeneric('Adobe <mail@adobe.com>', 'Your subscription renewal', 'Subscription period: 01 Dec 2026 - 30 Nov 2027\nAmount charged: US$ 239.88 per year');
    expect(e!.entity.data).toMatchObject({ validTill: '2027-11-30', currency: 'USD', amount: 239.88, cycle: 'yearly' });
  });
  it('estimates validity from last charge + cycle when not stated', () => {
    const e = extractGeneric('Spotify <no-reply@spotify.com>', 'Your Spotify receipt', 'Premium Individual ₹119 / month. Thanks for your payment.', '2026-12-05T10:00:00Z');
    expect(e!.entity.data).toMatchObject({ validTill: '2027-01-05', validEstimated: true });
  });
});

describe('investments', () => {
  it('CAMS detailed CAS segments with transactions', () => {
    const text = [
      'Consolidated Account Statement',
      'Statement for the period from 01-Jan-2020 to 30-Nov-2026',
      'Folio No: 9103456789 / 0   PAN: ABCPK1234F   KYC: OK',
      'P8027-Parag Parikh Flexi Cap Fund - Direct Plan Growth - ISIN: INF879O01027(Advisor: DIRECT) Registrar : CAMS',
      'Opening Unit Balance: 0.000',
      '05-Jan-2024 Purchase - SIP 10,000.00 152.340 65.6430 152.340',
      '05-Feb-2024 Purchase - SIP 10,000.00 148.120 67.5130 300.460',
      '10-Mar-2025 Redemption (5,000.00) (60.100) 83.1950 240.360',
      'Closing Unit Balance: 240.360   NAV on 30-Nov-2026: INR 97.4443   Total Cost Value: 15,000.00   Market Value on 30-Nov-2026: INR 23,421.71',
      'Folio No: 1234567 / 89   PAN: ABCPK1234F',
      'B205RGDG-Axis Bluechip Fund - Direct Growth (Non-Demat) - ISIN: INF846K01DP8(Advisor: DIRECT) Registrar : KFINTECH',
      'Closing Unit Balance: 1,234.567   NAV on 30-Nov-2026: INR 55.1234   Total Cost Value: 50,000.00   Market Value on 30-Nov-2026: INR 68,053.28'
    ].join('\n');
    const s = parseInvestmentStatement(text);
    expect(s.kind).toBe('cas');
    expect(s.asOf).toBe('2026-11-30');
    const ppfas = s.holdings.find(h => h.isin === 'INF879O01027')!;
    expect(ppfas).toMatchObject({ units: 240.36, nav: 97.4443, invested: 15000, value: 23421.71, assetClass: 'mutual_fund' });
    expect(ppfas.name).toMatch(/Parag Parikh Flexi Cap Fund/);
    expect(ppfas.transactions).toHaveLength(3);
    expect(ppfas.transactions[2]).toMatchObject({ amount: 5000, units: -60.1 });
    expect(s.holdings.find(h => h.isin === 'INF846K01DP8')!.units).toBe(1234.567);
  });
  it('NSDL / CDSL equity rows via units × price = value', () => {
    const text = [
      'NSDL Consolidated Account Statement   as on 30-Nov-2026',
      'ISIN   Security   Current Bal.   Free Bal.   Market Price   Value in ₹',
      'INE002A01018   RELIANCE INDUSTRIES LIMITED   40.000   40.000   2,864.40   1,14,576.00',
      'INE009A01021   INFOSYS LIMITED   55   55   1,792.30   98,576.50',
      'IN0020230184   SGB 2023-24 SERIES III   10   10   7,712.00   77,120.00'
    ].join('\n');
    const s = parseInvestmentStatement(text);
    expect(s.holdings).toHaveLength(3);
    expect(s.holdings.find(h => h.isin === 'INE002A01018')).toMatchObject({ units: 40, nav: 2864.4, value: 114576, assetClass: 'equity' });
    expect(s.holdings.find(h => h.isin === 'IN0020230184')!.assetClass).toBe('gold');
  });
  it('NSDL mutual fund folio table', () => {
    const text = 'Mutual Fund Folios\nISIN   ISIN Description   Folio No.   No. of Units   Average Cost Per Units   Total Cost   Current NAV per unit   Current Value\nINF200K01RJ1   SBI Small Cap Fund - Direct Growth   12345678   512.881   97.4900   50,000.00   181.2311   92,950.20';
    const h = parseInvestmentStatement(text).holdings[0];
    expect(h).toMatchObject({ isin: 'INF200K01RJ1', units: 512.881, nav: 181.2311 });
    expect(h.value).toBeCloseTo(92950.2, 0);
  });
  it('AMC confirmation email → transaction', () => {
    const h = parseInvestmentEmail('SIP Purchase Confirmation', 'Dear Investor,\nScheme: HDFC Mid-Cap Opportunities Fund - Direct Growth\nFolio No: 1928374/65\nTransaction Date: 05-Dec-2026\nAmount: Rs. 5,000.00\nNAV: 198.7100\nUnits allotted: 25.162');
    expect(h).toMatchObject({ units: 25.162, invested: 5000, nav: 198.71 });
    expect(h!.transactions[0]).toMatchObject({ date: '2026-12-05', amount: -5000 });
  });
  it('investment email without data produces nothing (no zero holdings)', () => {
    expect(parseInvestmentEmail('Your CAS is ready', 'Please find attached your consolidated account statement.')).toBeUndefined();
  });
});

describe('vcf', () => {
  it('reads Google, Apple and Samsung style birthdays/anniversaries', () => {
    const vcf = [
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:Riya Kapoor', 'TEL;TYPE=CELL:+91 98100 12345', 'BDAY:1994-05-14', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:Maa', 'BDAY;VALUE=date:--0405', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:Neha', 'item1.X-ABDATE:2016-12-11', 'item1.X-ABLabel:_$!<Anniversary>!$_', 'END:VCARD',
      'BEGIN:VCARD', 'VERSION:3.0', 'FN:No Dates', 'TEL:123', 'END:VCARD'
    ].join('\r\n');
    const c = parseVcf(vcf);
    expect(c).toHaveLength(3);
    expect(c[0]).toMatchObject({ name: 'Riya Kapoor', birthday: '1994-05-14', phone: '+919810012345' });
    expect(c[1].birthday).toBe('--04-05');
    expect(c[2].anniversary).toBe('2016-12-11');
  });
});

describe('distributor transaction statement (NAV / Purchase Outstanding / Market Value)', () => {
  it('units from the running balance, cost from purchase outstanding', () => {
    const text = [
      'Transaction Statement',
      'Date Transaction Nature Amount Price Units Balance Units Stamp Duty TDS STT Total Amount',
      'Sample Small Cap Fund Reg (G) INF194KB1AJ8 [12345678/90]',
      '02/12/2025 Opening Cost and Unit Balance   0.00   0.0000',
      '15/09/2026 Purchase   99,994.99   51.0070   1,960.4170   1,960.4170   5.00   0.00   0.00   99,999.99',
      '28/09/2026 Purchase   49,997.49   51.2950   974.7050   2,935.1220   2.50   0.00   0.00   49,999.99',
      'SOME BANK - ****1234 - CITY',
      'NAV : 51.5290 as on 01/12/2026   Purchase Outstanding : 1,49,999.98   Market Value : 1,51,243.90'
    ].join('\n');
    const h = parseInvestmentStatement(text).holdings[0];
    expect(h).toMatchObject({ isin: 'INF194KB1AJ8', folio: '12345678/90', units: 2935.122, nav: 51.529, invested: 149999.98, value: 151243.9 });
    expect(h.transactions.map(t => t.units)).toEqual([1960.417, 974.705]);
  });
});

import { readXlsx, readCsv, holdingsFromSheets, asOfFromSheets } from '../src/lib/ingest/sheet';
import { readFileSync } from 'node:fs';
describe('spreadsheet holdings', () => {
  it('broker .xlsx (Zerodha-style, multi-sheet, logo rows)', () => {
    const sheets = readXlsx(new Uint8Array(readFileSync(new URL('./fixtures/broker_holdings.xlsx', import.meta.url))));
    const hs = holdingsFromSheets(sheets);
    expect(hs).toHaveLength(2); // Combined sheet doesn't duplicate
    expect(hs[0]).toMatchObject({ name: 'INFY', isin: 'INE009A01021', units: 55, nav: 1792.3, invested: 82500, assetClass: 'equity' });
    expect(hs[1].assetClass).toBe('mutual_fund'); // ISIN INF… (ETF on an MF ISIN)
    expect(asOfFromSheets(sheets)).toBe('2026-11-30');
  });
  it('CSV from another platform (different headers)', () => {
    const csv = 'Instrument,Qty.,Avg. cost,LTP,Cur. val,P&L\n"RELIANCE",40,2450.00,2864.40,"1,14,576.00",16576\nTotal,,,,1,14,576.00,\n';
    const hs = holdingsFromSheets(readCsv(csv));
    expect(hs).toHaveLength(1);
    expect(hs[0]).toMatchObject({ name: 'RELIANCE', units: 40, nav: 2864.4, invested: 98000, value: 114576 });
  });
  it('mutual fund CSV with units and NAV', () => {
    const csv = 'Scheme Name,ISIN,Folio,Units,Current NAV,Invested Amount,Current Value\nParag Parikh Flexi Cap Fund - Direct Growth,INF879O01027,12345,1842.512,97.4443,120000,179539.29\n';
    expect(holdingsFromSheets(readCsv(csv))[0]).toMatchObject({ isin: 'INF879O01027', units: 1842.512, invested: 120000, assetClass: 'mutual_fund' });
  });
});
