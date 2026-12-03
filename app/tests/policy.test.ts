import { it, expect } from 'vitest';
import { readPolicy } from '../src/lib/ingest/policy';
it('health policy schedule', () => {
  const p = readPolicy(`Star Health and Allied Insurance Co. Ltd.
Policy Schedule — Family Health Optima
Policy Number : P/171111/01/2026/001234
Name of the Insured : ROHAN SHARMA
Policy Period : From 10/01/2026 00:00 Hrs To 09/01/2027 Midnight
Sum Insured   ₹ 10,00,000
Total Premium Payable   ₹ 24,568.00
Nominee : PRIYA SHARMA (Spouse)
Toll Free 1800 425 2255`);
  expect(p).toMatchObject({ kind: 'health', insurer: 'Star Health', policyNo: 'P/171111/01/2026/001234', insured: 'ROHAN SHARMA', start: '2026-01-10', renewal: '2027-01-09', sumInsured: 1000000, premium: 24568, frequency: 'yearly', nominee: 'PRIYA SHARMA (Spouse)' });
  expect(p.agent).toMatch(/1800 425 2255/);
});
