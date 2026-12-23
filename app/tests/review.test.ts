// Every shared document is checked before it is saved: the engine reviews new formats (corrections
// only when the document shows them), the format is learned (labels only), and the next document like
// it is read on the phone without the engine. Names and numbers are made up.
import { describe, it, expect, vi } from 'vitest';
import { applyReview, learnFormat, readByFormat, reviewReading, issuerDomain, insurerName, type ReviewResult } from '../src/lib/ingest/review';
import { absorb, type DomainKnowledge } from '../src/lib/knowledge';

const DOC = [
  'Policy Schedule',
  'Policy Number             : 7000111111-02',
  'Policy holder’s name      : SAMPLE PERSON',
  'Policy period             : From 03/09/2026 00:00 hrs TO 02/09/2027 23:59 hrs',
  'Previous insurer: HDFC ERGO General Insurance',
  'Health Check-up   Upto 1% of sum insured; max. upto Rs.10,000 per policy',
  'Sum Insured (Rs.)         : 10,00,000',
  'Gross Premium (Rs.)       : 52,328.00',
  'TATA AIG General Insurance Company Limited · www.tataaig.com · customersupport@tataaig.com'
].join('\n');
const WRONG = { insurer: 'HDFC ERGO', policyNo: '7000111111-02', insured: 's Details', sumInsured: 10000, premium: 52328, currency: 'INR', start: '2026-09-03', renewal: '2027-09-02' };
const REVIEW: ReviewResult = { ok: false, fields: {
  insurer: { value: 'Tata AIG', label: 'company', evidence: 'TATA AIG General Insurance Company Limited' },
  insured: { value: 'SAMPLE PERSON', label: 'Policy holder’s name', evidence: 'Policy holder’s name      : SAMPLE PERSON' },
  sumInsured: { value: '1000000', label: 'Sum Insured (Rs.)', evidence: 'Sum Insured (Rs.)         : 10,00,000' },
  premium: { value: '52328', label: 'Gross Premium (Rs.)', evidence: 'Gross Premium (Rs.)       : 52,328.00' },
  policyNo: { value: '7000111111-02', label: 'Policy Number', evidence: 'Policy Number             : 7000111111-02' }
} };

describe('the review before saving', () => {
  it('corrections the document supports are taken; a sentence fragment is never a name', () => {
    const { data, changed } = applyReview('policy', WRONG, REVIEW, DOC);
    expect(data).toMatchObject({ insurer: 'Tata AIG', insured: 'SAMPLE PERSON', sumInsured: 1000000, premium: 52328 });
    expect(changed).toEqual(expect.arrayContaining(['insurer', 'insured', 'sumInsured']));
  });
  it('a correction the document doesn\'t show — or without the words it came from — is refused', () => {
    const bad: ReviewResult = { ok: false, fields: { sumInsured: { value: '2500000', evidence: 'Sum Insured 25,00,000' }, insurer: { value: 'Tata AIG' }, currency: { value: 'USD' } } };
    const { data } = applyReview('policy', { ...WRONG, insurer: 'Tata AIG', insured: 'SAMPLE PERSON', sumInsured: 1000000 }, bad, DOC);
    expect(data).toMatchObject({ sumInsured: 1000000, currency: 'INR' });
  });
  it('a UAE document in dirhams: the currency is corrected to AED', () => {
    const uae = 'ORIENT INSURANCE P J S C\nMotor Policy P/01/3700/2026/4006\nTotal Premium AED 1,015.00\nInsured Value AED 52,780\nwww.orientinsurance.ae';
    const { data } = applyReview('policy', { insurer: 'ORIENT INSURANCE P J S C', currency: 'INR', premium: 1015 }, { ok: false, fields: { currency: { value: 'AED' }, insurer: { value: 'ORIENT INSURANCE P J S C', evidence: 'ORIENT INSURANCE P J S C' } } }, uae);
    expect(data.currency).toBe('AED');
    expect(insurerName('ORIENT INSURANCE P J S C')).toBe('Orient Insurance');
    expect(insurerName('TATA AIG General Insurance Company Limited')).toBe('TATA AIG');
    expect(issuerDomain(uae)).toBe('orientinsurance.ae');
  });
  it('the format is learned from labels only — no name or number — and reads the next document alike', () => {
    const { data } = applyReview('policy', WRONG, REVIEW, DOC);
    const l = learnFormat('policy', data, REVIEW, DOC, undefined, 'tataaig.com')!;
    expect(l.sender).toBe('documents@tataaig.com');
    expect(JSON.stringify(l.anchors)).not.toMatch(/sample|person|\d/i);
    expect(l.anchors).toMatchObject({ insured: 'policy holder s name', sumInsured: 'sum insured rs', premium: 'gross premium rs' });
    const k: Record<string, DomainKnowledge> = {}; absorb(k, l);
    const next = DOC.replace('SAMPLE PERSON', 'OTHER SAMPLE').replace('10,00,000', '25,00,000').replace('52,328.00', '13,926.00').replace('7000111111-02', '7000222222-00');
    expect(readByFormat('policy', k['tataaig.com'], next)).toEqual({ complete: true, data: expect.objectContaining({ insured: 'OTHER SAMPLE', sumInsured: 2500000, premium: 13926, policyNo: '7000222222-00', insurer: 'Tata AIG' }) });
  });
  it('a known format is read on the phone (no engine); a new one is reviewed and learned; no engine → policies wait', async () => {
    const learned: any[] = [];
    const review = vi.fn(async () => REVIEW);
    const k: Record<string, DomainKnowledge> = {};
    const hooks = { review, knowledge: async (d: string) => k[d], learn: (l: any) => { learned.push(l); absorb(k, l); } };
    const first = await reviewReading('policy', WRONG, DOC, undefined, hooks);
    expect(first).toMatchObject({ status: 'reviewed', mustWait: false, data: { insurer: 'Tata AIG', sumInsured: 1000000 } });
    expect(learned).toHaveLength(1);
    const second = await reviewReading('policy', WRONG, DOC, undefined, hooks);
    expect(second.status).toBe('known');
    expect(second.data).toMatchObject({ insured: 'SAMPLE PERSON', sumInsured: 1000000 });
    expect(review).toHaveBeenCalledTimes(1);
    const offline = await reviewReading('policy', WRONG, DOC.replace(/tataaig/g, 'example-insurer'), undefined, { review: async () => undefined });
    expect(offline).toMatchObject({ status: 'unchecked', mustWait: true });
  });
});
