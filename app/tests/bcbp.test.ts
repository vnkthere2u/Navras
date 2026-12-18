import { describe, it, expect } from 'vitest';
import { parseBcbp, dateOfDay } from '../src/lib/ingest/bcbp';
describe('IATA boarding-pass barcode', () => {
  it('one flight (standard widths)', () => {
    expect(parseBcbp('M1TEST/PASSENGER      ETEST12 AUHCCU3L 0166 337Y012A0045 100')).toEqual({ passenger: 'TEST/PASSENGER', legs: [{ pnr: 'TEST12', from: 'AUH', to: 'CCU', carrier: '3L', flight: '166', dayOfYear: 337, cabin: 'Y', seat: '12A', seq: '45' }] });
  });
  it('a code a character off the standard is still read', () => {
    expect(parseBcbp('M1TEST/PASSENGER       ETEST12 AUHCCU3L 0166 337Y012A0045 100')?.legs[0]).toMatchObject({ pnr: 'TEST12', from: 'AUH', to: 'CCU', carrier: '3L', flight: '166', dayOfYear: 337, seat: '12A' });
  });
  it('two flights on one pass (each after the previous one\'s extra section)', () => {
    const leg1 = 'ABC123 DXBLHREK 0001 300Y032C0101 1' + '08' + '>5180000';   // 8 characters of extra data
    const leg2 = 'ABC123 LHRJFKBA 0175 301Y041A0012 1' + '00';
    const p = parseBcbp(`M2TEST/PASSENGER      E${leg1}${leg2}`)!;
    expect(p.legs.map(l => [l.from, l.to, l.carrier + l.flight, l.dayOfYear, l.seat])).toEqual([['DXB', 'LHR', 'EK1', 300, '32C'], ['LHR', 'JFK', 'BA175', 301, '41A']]);
  });
  it('not a boarding pass', () => { expect(parseBcbp('EVT-TEST-0001-SEAT-F97')).toBeUndefined(); expect(parseBcbp('M1' + 'x'.repeat(70))).toBeUndefined(); });
  it('the year that puts the day nearest the document date', () => {
    expect(dateOfDay(337, '2026-12-18')).toBe('2026-12-03');
    expect(dateOfDay(5, '2026-12-28')).toBe('2027-01-05');
    expect(dateOfDay(360, '2027-01-02')).toBe('2026-12-26');
  });
});
