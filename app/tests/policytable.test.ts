// Policy schedules read like a person reads them: the insurer that issued the document (not one named
// in a previous-policy table), the cover from the Sum Insured column (not a benefit's limit, the
// deductible or the accidental-death sum). Names and numbers here are made up.
import { describe, it, expect } from 'vitest';
import { issuerOf, sumFromTable, deductibleFromTable, readPolicyChecked, printedAsFigure } from '../src/lib/ingest/policy';
import { combinePolicy } from '../src/lib/ingest/insurance';
import type { PdfCell } from '../src/lib/ingest/pdf';

const cell = (x0: number, x1: number, y: number, s: string, page = 1): PdfCell => ({ page, x0, x1, y, h: 8, s });

const FOOTER = 'TATA AIG General Insurance Company Limited\nRegistered office: Sample Park, Mumbai\nEmail: customersupport@tataaig.com Website: www.tataaig.com';
const SCHEDULE = [
  'Policy Number             : 7000999999-00',
  'Product Name              : Tata AIG Medicare Premier',
  'Policy holder’s name      : SAMPLE PERSON',
  'Policy period             : From 03/09/2026 00:00 hrs TO 02/09/2027 23:59 hrs',
  'Insured Persons Details:',
  'Previous Policy Details:',
  'HDFC ERGO           280500000000000          03/09/2025          02/09/2026',
  'Health Check-up        Upto 1% of previous sum insured ; max. upto Rs.10,000 per policy',
  'Gross Premium:                  (Rs)              19054.00',
  FOOTER, FOOTER
].join('\n');

// Floater table: Sum Insured column, then Cumulative Bonus, then Accidental Death Sum Insured.
const FLOATER: PdfCell[] = [
  cell(15, 151, 742, 'Insured Persons Details:'),
  cell(422, 443, 723, 'Sum'), cell(462, 575, 723, 'Cumulative Accidental'),
  cell(414, 450, 713, 'Insured'), cell(474, 503, 713, 'Bonus'), cell(523, 576, 713, 'Death Sum'),
  cell(418, 447, 702, '(Rs.)#'), cell(479, 501, 702, '(Rs.)'), cell(532, 568, 702, 'Insured'),
  cell(87, 122, 657, 'SAMPLE'), cell(139, 189, 652, '03/09/2026'), cell(527, 572, 652, '7,50,000'),
  cell(372, 388, 640, '100'), cell(410, 455, 640, '10,00,000'), cell(480, 499, 640, '0.00')
];
// Top-up table: Sum Insured and Deductible figures printed in one run of text.
const TOPUP: PdfCell[] = [
  cell(30, 128, 505, 'Insured Persons Details:'),
  cell(425, 442, 489, 'Sum'), cell(466, 510, 484, 'Deductible'), cell(520, 567, 484, 'Cumulative'),
  cell(425, 456, 478, 'Insured'), cell(466, 483, 472, '(Rs.)'), cell(520, 565, 472, 'Bonus (Rs.)'), cell(425, 442, 466, '(Rs.)'),
  cell(36, 65, 453, 'Sample'), cell(285, 328, 453, '30/03/1990'), cell(520, 536, 453, '0.00'),
  cell(427, 501, 434, '2500000 1000000'),
  cell(30, 571, 400, '* For Family Floater policy, Sum Insured and cumulative bonus floats among the insured persons')
];

describe('reading a policy schedule', () => {
  it('the insurer is the one that issued it, not the previous insurer in the portability table', () => {
    expect(issuerOf(SCHEDULE)).toEqual({ insurer: 'Tata AIG', sure: true });
  });
  it('the cover comes from the Sum Insured column, not the accidental-death column', () => {
    expect(sumFromTable(FLOATER)).toEqual({ amount: 1000000, currency: 'INR' });
  });
  it('a top-up: cover and deductible told apart even when printed together', () => {
    expect(sumFromTable(TOPUP)?.amount).toBe(2500000);
    expect(deductibleFromTable(TOPUP)?.amount).toBe(1000000);
    const { policy } = readPolicyChecked(SCHEDULE, TOPUP);
    expect(policy.extra).toEqual(expect.arrayContaining([{ label: 'Deductible', value: '₹10,00,000' }, { label: 'Plan', value: 'Tata AIG Medicare Premier' }]));
  });
  it('a benefit\'s limit is never taken for the cover', () => {
    const { policy, sure } = readPolicyChecked(SCHEDULE);
    expect(policy.sumInsured).toBeUndefined();
    expect(sure).not.toContain('sumInsured');
    expect(readPolicyChecked('Policy No: ABC123456\nSum Insured: Rs. 5,00,000\n' + FOOTER).policy.sumInsured).toBe(500000);
  });
  it('the policyholder by label; a table heading is not a name', () => {
    const { policy } = readPolicyChecked(SCHEDULE, FLOATER);
    expect(policy).toMatchObject({ insurer: 'Tata AIG', insured: 'SAMPLE PERSON', sumInsured: 1000000, premium: 19054, policyNo: '7000999999-00', start: '2026-09-03', renewal: '2027-09-02' });
  });
  it('values read from the document\'s structure win over the engine\'s', () => {
    const { policy, sure } = readPolicyChecked(SCHEDULE, FLOATER);
    const out = combinePolicy(policy, { insurer: 'HDFC ERGO', sumInsured: 10000, nominee: 'SAMPLE NOMINEE' }, sure);
    expect(out).toMatchObject({ insurer: 'Tata AIG', sumInsured: 1000000, nominee: 'SAMPLE NOMINEE' });
  });
  it('a travel schedule: the passport number under "…Details & Sum Insured" is never the cover', () => {
    const TRAVEL: PdfCell[] = [
      cell(199, 344, 581, "Insured Person's Details & Sum Insured"),
      cell(30, 80, 570, 'Insured’s Name'), cell(260, 330, 570, 'Passport No. Relationship With'), cell(388, 403, 570, 'Sum'), cell(374, 420, 562, 'Insured(USD)'),
      cell(9, 90, 549, 'Sample Traveller'), cell(265, 305, 549, 'Z1234567'), cell(333, 350, 549, 'Self'), cell(386, 410, 549, '50000')
    ];
    expect(sumFromTable(TRAVEL)).toEqual({ amount: 50000, currency: 'USD' });
  });
  it('a figure that only exists inside a code (a passport number) is recognised as not printed', () => {
    const text = 'Passport No. Z1234567\nSum Insured (USD) 50000\nPremium ₹ 1,184.00';
    expect(printedAsFigure(text, 1234567)).toBe(false);
    expect(printedAsFigure(text, 50000)).toBe(true);
    expect(printedAsFigure(text, 1184)).toBe(true);
  });
});
