import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { setPdfLoader, extractPdfText } from '../src/lib/ingest/pdf';
import { ingestFile, unlockPdf } from '../src/lib/ingest/pipeline';

const fx = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));
const identity = { fullName: 'Aarav Kapoor', pan: 'ABCPK1234F', dob: '1988-04-12' };

beforeAll(() => setPdfLoader(() => import('pdfjs-dist/legacy/build/pdf.mjs') as any));

describe('real password-protected PDFs', () => {
  it('CAMS CAS locked with PAN → holdings with units, cost and transactions', async () => {
    const r = await ingestFile({ name: 'cas.pdf', type: 'application/pdf', bytes: fx('cas_locked_pan.pdf') }, { channel: 'share', identity, senders: [], seen: new Set() });
    expect(r.learnedPassword?.pattern).toBe('PAN');
    const h = r.items.find(i => i.entity.type === 'holding')!;
    expect(h.entity.data).toMatchObject({ isin: 'INF879O01027', units: 300.46, invested: 20000, price: 97.4443, asOf: '2026-11-30' });
    expect(h.entity.data.transactions).toHaveLength(2);
  });
  it('CDSL table PDF → equity holdings', async () => {
    const r = await ingestFile({ name: 'cdsl.pdf', type: 'application/pdf', bytes: fx('cdsl_locked.pdf') }, { channel: 'share', identity, senders: [], seen: new Set() });
    const isins = r.items.map(i => i.entity.data.isin).sort();
    expect(isins).toEqual(['INE002A01018', 'INE009A01021']);
    expect(r.items.find(i => i.entity.data.isin === 'INE002A01018')!.entity.data).toMatchObject({ units: 40, price: 2864.4 });
  });
  it('card statement with an unknown password → locked item; unlocks with the user’s password', async () => {
    const blobs = new Map<string, Uint8Array>();
    const r = await ingestFile({ name: 'card.pdf', type: 'application/pdf', bytes: fx('card_locked_custom.pdf') }, { channel: 'share', identity, senders: [], seen: new Set(), saveBlob: async b => { blobs.set('b1', b); return 'b1'; } });
    expect(r.items[0].entity.type).toBe('locked');
    expect(r.items[0].locked?.blobId).toBe('b1');
    expect((await unlockPdf(blobs.get('b1')!, 'wrong', identity, r.items[0].source)).ok).toBe(false);
    const u = await unlockPdf(blobs.get('b1')!, 'ZB7781-SECRET', identity, r.items[0].source);
    expect(u.ok).toBe(true);
    expect(u.drafts[0].entity.data).toMatchObject({ last4: '7781', outstanding: 31450, minDue: 1575, dueDate: '2026-12-21' });
  });
  it('reading order is preserved for table rows', async () => {
    const t = (await extractPdfText(fx('cdsl_locked.pdf'), identity)).text;
    expect(t).toMatch(/INE002A01018\s*RELIANCE INDUSTRIES LTD\s+40\.000/);
  });
});
