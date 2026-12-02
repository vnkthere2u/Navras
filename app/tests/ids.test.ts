import { describe, it, expect } from 'vitest';
import { readIdFields } from '../src/lib/ingest/ids';

describe('ID documents', () => {
  it('passport MRZ', () => {
    const f = readIdFields(`REPUBLIC OF INDIA\nPassport\nP<INDSHARMA<<ROHAN<KUMAR<<<<<<<<<<<<<<<<<<<<<\nZ1234567<4IND9001018M3105209<<<<<<<<<<<<<<04\nDate of Issue 21/05/2021`);
    expect(f).toMatchObject({ type: 'Passport', number: 'Z1234567', name: 'Rohan Kumar Sharma', validTo: '2031-05-20', validFrom: '2021-05-21' });
  });
  it('Emirates ID', () => {
    const f = readIdFields(`United Arab Emirates\nResident Identity Card\nID Number 784-1990-1234567-1\nName: Rohan Sharma\nIssuing Date 10/03/2024\nExpiry Date 09/03/2027`);
    expect(f).toMatchObject({ type: 'Emirates ID', number: '784-1990-1234567-1', name: 'Rohan Sharma', validFrom: '2024-03-10', validTo: '2027-03-09' });
  });
  it('Aadhaar and PAN', () => {
    expect(readIdFields('Government of India\nRohan Sharma\nDOB: 01/01/1990\n1234 5678 9012\nAadhaar - Aam Aadmi ka Adhikar')).toMatchObject({ type: 'Aadhaar', number: '1234 5678 9012' });
    expect(readIdFields('INCOME TAX DEPARTMENT\nPermanent Account Number\nABCPK1234F')).toMatchObject({ type: 'PAN', number: 'ABCPK1234F' });
  });
});
