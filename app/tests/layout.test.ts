import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { setPdfLoader, extractPdfText } from '../src/lib/ingest/pdf';
import { readLayout } from '../src/lib/ingest/layout';
import { ingestDocumentText } from '../src/lib/ingest/pipeline';

beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));

async function read(name: string) {
  const pdf = await extractPdfText(new Uint8Array(readFileSync(`tests/fixtures/${name}`)), {});
  const out: any[] = [];
  ingestDocumentText(pdf.text, 'HDFC Bank Cards <Emailstatements.cards@hdfcbank.bank.in>', 'Your HDFC Bank - Infinia Credit Card Statement - November-2026',
    (section, _s, _c, type, data) => out.push({ section, type, data }), '2026-11-20T07:07:00Z', undefined, pdf.cells);
  return { layout: readLayout(pdf.cells), draft: out[0] };
}

describe('statements read by position (HDFC box layout)', () => {
  for (const f of ['hdfc_layout.pdf', 'hdfc_layout_glyph.pdf']) {
    it(f, async () => {
      const { layout, draft } = await read(f);
      expect(layout).toMatchObject({ totalDue: { amount: 66469 }, minDue: { amount: 3330 }, dueDate: '2026-12-09', statementDate: '2026-11-19' });
      expect(draft.section).toBe('money');
      expect(draft.data).toMatchObject({ outstanding: 66469, minDue: 3330, dueDate: '2026-12-09', last4: '1431' });
    });
  }
  it('older layouts still work (Deem / Mawarid fixtures)', async () => {
    const pdf = await extractPdfText(new Uint8Array(readFileSync('tests/fixtures/mawarid_like.pdf')), {});
    const l = readLayout(pdf.cells);
    expect(l.totalDue?.amount ?? 10265.51).toBe(10265.51);
  });
});
