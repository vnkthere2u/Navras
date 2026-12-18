// Entry codes are decoded (never a cut-out of the page): each test image is a made-up ticket with a code
// in a different format and condition; what the code says must come back exactly.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { setZxingBinary, codesInImage, entryCodes, isPlainLink } from '../src/lib/ingest/codes';

beforeAll(() => setZxingBinary(readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm').buffer as ArrayBuffer));
const img = (n: string) => new Uint8Array(readFileSync(`tests/fixtures/codes/${n}.jpg`));

describe('entry codes on tickets', () => {
  const cases: [string, string, string][] = [
    ['qr_small', 'QRCode', 'EVT-TEST-0001-SEAT-F97'],
    ['qr_huge', 'QRCode', 'EVT-TEST-0001-SEAT-F97'],
    ['qr_rotated', 'QRCode', 'EVT-TEST-0001-SEAT-F97'],
    ['qr_blurry_jpeg', 'QRCode', 'https://tickets.example.com/t/8f2a9c71e0d4'],
    ['aztec_ticket', 'Aztec', 'M1TEST/PASSENGER       ETEST12 AUHCCU3L 0166 337Y012A0045 100'],
    ['pdf417_ticket', 'PDF417', 'M1TEST/PASSENGER       ETEST12 DXBLHREK 0001 300Y032C0101 100'],
    ['dm_ticket', 'DataMatrix', 'TKT-DM-55501234-07'],
    ['c128_ticket', 'Code128', 'TK55501234007']
  ];
  for (const [file, format, text] of cases) it(`${file}: ${format} read exactly and drawn again`, async () => {
    const codes = entryCodes(await codesInImage(img(file)));
    expect(codes.map(c => [c.format, c.text])).toEqual([[format, text]]);
    expect(codes[0].svg).toMatch(/<svg[\s>]/);
  });
  it('an "open our app" QR beside the entry QR is not taken as the ticket', async () => {
    const all = await codesInImage(img('qr_with_app_qr'));
    expect(all.map(c => c.text).sort()).toEqual(['EVT-TEST-0001-SEAT-F97', 'https://apps.apple.com/app/id000000000']);
    expect(entryCodes(all).map(c => c.text)).toEqual(['EVT-TEST-0001-SEAT-F97']);
  });
  it('squares that only look like a code are never kept', async () => {
    expect(await codesInImage(img('no_code'))).toEqual([]);
  });
  it('a link to a ticket is an entry code; a link to an app store or front page is not', () => {
    expect(isPlainLink('https://tickets.example.com/t/8f2a9c71e0d4')).toBe(false);
    expect(isPlainLink('https://apps.apple.com/app/id1')).toBe(true);
    expect(isPlainLink('https://www.example.com/')).toBe(true);
    expect(isPlainLink('PLT-1234')).toBe(false);
  });
});
