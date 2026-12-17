// Documents uploaded in the app: the engine's reading is used only where the document shows the value.
import { describe, it, expect } from 'vitest';
import { groundPolicy, groundId, mergeReadings } from '../src/lib/docreader';
import { readPolicy } from '../src/lib/ingest/policy';

const POLICY = `TESTSURE GENERAL INSURANCE CO. LTD
Health Guard Gold - Policy Schedule
Policy No : 2312/TEST/45678901/00/000   Proposer : Asha Testperson
Period of Insurance: From 15/03/2026 00:00 hrs To Midnight of 14/03/2027
Insured Persons : Asha Testperson, Ravi Testperson
Basic Sum Insured (Rs.) 10,00,000      Room Rent: Single Private AC Room
Total Premium (incl. GST)  Rs. 23,456.00
Nominee: Ravi Testperson     Claims helpline 1800-000-1234`;

describe('policy documents', () => {
  const engine = { insurer: 'Testsure General Insurance', kind: 'health', plan: 'Health Guard Gold', policy_no: '2312/TEST/45678901/00/000', insured: 'Asha Testperson, Ravi Testperson',
    sum_insured: 1000000, premium: 23456, frequency: 'yearly', currency: 'INR', start: '2026-03-15', renewal: '2027-03-14', nominee: 'Ravi Testperson', agent: '1800-000-1234',
    extra: [{ label: 'Room rent', value: 'Single Private AC Room' }, { label: 'Co-pay', value: '20%' }] };
  it('keeps every value the schedule shows', () => {
    const g = groundPolicy(engine, POLICY);
    expect(g).toMatchObject({ insurer: 'Testsure General Insurance', kind: 'health', policyNo: '2312/TEST/45678901/00/000', insured: 'Asha Testperson, Ravi Testperson', sumInsured: 1000000, premium: 23456, start: '2026-03-15', renewal: '2027-03-14', nominee: 'Ravi Testperson', agent: '1800-000-1234' });
    expect(g.extra?.map(x => x.label)).toEqual(['Plan', 'Room rent']);                 // "Co-pay 20%" is not in it: dropped
  });
  it('throws out values the document does not show', () => {
    const g = groundPolicy({ ...engine, premium: 99999, policy_no: 'XX-INVENTED-1', renewal: '2028-01-01', nominee: 'Someone Else' }, POLICY);
    expect(g.premium).toBeUndefined(); expect(g.policyNo).toBeUndefined(); expect(g.renewal).toBeUndefined(); expect(g.nominee).toBeUndefined();
  });
  it('the engine fills what the built-in reader misses; without the engine nothing is lost', () => {
    const merged = mergeReadings(groundPolicy(engine, POLICY), readPolicy(POLICY));
    expect(merged).toMatchObject({ policyNo: '2312/TEST/45678901/00/000', sumInsured: 1000000, premium: 23456, renewal: '2027-03-14', nominee: 'Ravi Testperson' });
    expect(mergeReadings(groundPolicy(undefined, POLICY), readPolicy(POLICY))).toEqual(readPolicy(POLICY));
  });
});

describe('ID documents', () => {
  const OCR = `UNITED ARAB EMIRATES  FEDERAL AUTHORITY FOR IDENTITY
Resident Identity Card
ID Number 784-1990-1234567-1
Name: ASHA TESTPERSON
Date of Birth 01/02/1990   Nationality India
Issuing Date 10/05/2024  Expiry Date 09/05/2027`;
  it('keeps type, number, name, dates and extras that are on the card', () => {
    const g = groundId({ type: 'Emirates ID', number: '784-1990-1234567-1', name: 'Asha Testperson', valid_from: '2024-05-10', valid_to: '2027-05-09', extra: [{ label: 'Date of birth', value: '1990-02-01' }, { label: 'Nationality', value: 'India' }, { label: 'Sponsor', value: 'Made Up LLC' }] }, OCR);
    expect(g).toMatchObject({ type: 'Emirates ID', number: '784-1990-1234567-1', name: 'Asha Testperson', validFrom: '2024-05-10', validTo: '2027-05-09' });
    expect(g.extra?.map(x => x.label)).toEqual(['Date of birth', 'Nationality']);
  });
});
