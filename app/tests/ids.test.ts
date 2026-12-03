import { describe, it, expect } from 'vitest';
import { readIdFields } from '../src/lib/ingest/ids';

describe('ID documents', () => {
  it('passport MRZ', () => {
    const f = readIdFields(`REPUBLIC OF INDIA\nPassport\nP<INDSHARMA<<ROHAN<KUMAR<<<<<<<<<<<<<<<<<<<<<\nZ1234567<1IND9001011M3105205<<<<<<<<<<<<<<04\nDate of Issue 21/05/2021`);
    expect(f).toMatchObject({ type: 'Passport', number: 'Z1234567', name: 'Rohan Kumar Sharma', validTo: '2031-05-20', validFrom: '2021-05-21' });
  });
  it('MRZ check digits repair OCR misreads and add birth date / sex', () => {
    const f = readIdFields(`P<INDSHARMA<<ROHAN<KUMAR<<<<<<<<<<<<<<<<<<<<<\nZI234567<1IND9OO1011M31O52O5<<<<<<<<<<<<<<04`);
    expect(f).toMatchObject({ number: 'Z1234567', validTo: '2031-05-20' });
    expect(f.extra).toEqual(expect.arrayContaining([{ label: 'Date of birth', value: '01/01/1990' }, { label: 'Sex', value: 'Male' }]));
  });
  it('printed fields on bilingual Indian passport', () => {
    const f = readIdFields(`भारत गणराज्य REPUBLIC OF INDIA\nपासपोर्ट नं. / Passport No.\nZ1234567\nउपनाम / Surname\nSHARMA\nदिया गया नाम / Given Name(s)\nROHAN KUMAR\nराष्ट्रीयता / Nationality\nINDIAN\nलिंग / Sex\nM\nजन्मतिथि / Date of Birth\n01/01/1990\nजन्म स्थान / Place of Birth\nKOLKATA, WEST BENGAL\nजारी करने का स्थान / Place of Issue\nKOLKATA\nजारी करने की तिथि / Date of Issue\n21/05/2021\nसमाप्ति की तिथि / Date of Expiry\n20/05/2031`);
    expect(f).toMatchObject({ type: 'Passport', number: 'Z1234567', name: 'Rohan Kumar Sharma', validFrom: '2021-05-21', validTo: '2031-05-20' });
    expect(f.extra).toEqual(expect.arrayContaining([{ label: 'Place of birth', value: 'KOLKATA, WEST BENGAL' }, { label: 'Place of issue', value: 'KOLKATA' }, { label: 'Nationality', value: 'INDIAN' }, { label: 'Date of birth', value: '01/01/1990' }]));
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
