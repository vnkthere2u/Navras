// Entry codes on tickets and boarding passes (QR, Aztec, PDF417, Data Matrix, Code 128…), found on the
// ticket itself — a PDF page or a photo/screenshot — and DECODED: what the code says is read exactly,
// and a clean code is drawn again from that content, so it scans at the gate like the original.
// Nothing that only looks like a code is ever kept: no decode, no code. Runs on the phone (zxing,
// the open-source barcode engine scanners use); its program file loads only when a ticket is read.

import type { ReadResult } from 'zxing-wasm/full';

export interface EntryCode {
  format: string;          // QRCode, Aztec, PDF417, DataMatrix, Code128…
  text: string;            // what the code says
  bytes: Uint8Array;       // exactly what the code holds
  svg: string;             // the code drawn again from its content
  page: number;
  link?: boolean;          // a plain web link (an "open our app/site" code, not an entry code)
}

type Zx = typeof import('zxing-wasm/full');
let zxPromise: Promise<Zx> | undefined;
let wasmBinary: ArrayBuffer | undefined;
/** Tests (Node) hand the program file over directly. */
export function setZxingBinary(b: ArrayBuffer) { wasmBinary = b; zxPromise = undefined; }

async function zx(): Promise<Zx> {
  zxPromise ??= (async () => {
    const m = await import('zxing-wasm/full');
    if (wasmBinary) m.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
    else {
      const url = (await import('zxing-wasm/full/zxing_full.wasm?url')).default;
      m.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith('.wasm') ? url : prefix + p) }, fireImmediately: true });
    }
    return m;
  })();
  return zxPromise;
}

// Codes a ticket uses. Product barcodes (EAN/UPC) are not entry codes.
const FORMATS = ['QRCode', 'MicroQRCode', 'Aztec', 'PDF417', 'DataMatrix', 'Code128', 'Code39', 'Code93', 'ITF', 'Codabar'] as const;
const LINEAR = /Code128|Code39|Code93|ITF|Codabar/;

/** A code that is only a link to an app store, social page or a site's front page. */
export function isPlainLink(text: string): boolean {
  if (!/^(https?:\/\/|www\.)/i.test(text.trim())) return false;
  try {
    const u = new URL(/^www\./i.test(text) ? `https://${text}` : text.trim());
    if (/(apps\.apple\.com|play\.google\.com|itunes\.apple\.com|app\.link|onelink\.me|facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|linkedin\.com|wa\.me|bit\.ly)$/i.test(u.hostname)) return true;
    const path = u.pathname.replace(/\/+$/, '');
    // A front page or a short marketing path ("/app", "/download") carries no ticket.
    return !path || /^\/(app|apps|download|get-?app|install|home|en|ar)?$/i.test(path) && !u.search;
  } catch { return false; }
}

async function toCodes(found: ReadResult[], page: number): Promise<EntryCode[]> {
  const m = await zx();
  const out: EntryCode[] = [];
  for (const r of found) {
    if (!r.isValid || !r.bytes?.length) continue;
    if (LINEAR.test(r.format) && r.text.replace(/\s/g, '').length < 6) continue;      // stray short barcodes
    if (out.some(o => o.text === r.text && o.format === r.format)) continue;
    // Drawn again from exactly what it holds; checked by reading the new drawing back.
    const opts = { format: r.format as any, scale: 8, ...(r.format === 'QRCode' && r.ecLevel ? { ecLevel: r.ecLevel as any } : {}) };
    let w = await m.writeBarcode(r.bytes, opts).catch(() => undefined);
    if (!w || w.error) w = await m.writeBarcode(r.text, { format: r.format as any, scale: 8 }).catch(() => undefined);
    if (!w || w.error || !w.svg) continue;
    if (w.image) {
      const back = await m.readBarcodes(new Uint8Array(await w.image.arrayBuffer()), { formats: [r.format as any], tryHarder: true }).catch(() => []);
      if (!back.some(b => b.text === r.text)) continue;
    }
    out.push({ format: r.format, text: r.text, bytes: r.bytes, svg: w.svg, page, link: isPlainLink(r.text) || undefined });
  }
  return out;
}

const READ_OPTS = { formats: [...FORMATS] as any[], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 12 };

/** Codes in an image file (JPEG/PNG/WebP bytes) or in pixels already drawn. */
export async function codesInImage(input: Uint8Array | ImageData, page = 1): Promise<EntryCode[]> {
  const m = await zx();
  const found = await m.readBarcodes(input as any, READ_OPTS).catch(() => [] as ReadResult[]);
  return toCodes(found, page);
}

/** Codes in a photo or screenshot of a ticket. */
export async function codesFromImage(image: Blob): Promise<EntryCode[]> {
  return codesInImage(new Uint8Array(await image.arrayBuffer()));
}

const canDraw = () => typeof document !== 'undefined' && typeof document.createElement === 'function';

/** Codes on each page of a ticket PDF (one per ticket: "1 of 2", "2 of 2"…). Each page is drawn and
 *  read; a page with nothing found is drawn again larger (small codes, codes in low-resolution images). */
export async function codesFromPdf(data: Uint8Array, password?: string, maxPages = 10): Promise<EntryCode[]> {
  if (!canDraw()) return [];
  const { pdfjsLib } = await import('./pdf');
  const lib = await pdfjsLib();
  const task = lib.getDocument({ data: data.slice(), password, isEvalSupported: false } as any);
  const doc = await task.promise;
  const out: EntryCode[] = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      for (const scale of [2.5, 5]) {
        const vp = page.getViewport({ scale });
        if (vp.width * vp.height > 40e6) break;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, canvas } as any).promise;
        const found = (await codesInImage(ctx.getImageData(0, 0, canvas.width, canvas.height), i)).filter(c => !out.some(o => o.text === c.text));
        canvas.width = canvas.height = 0;
        if (found.length) { out.push(...found); break; }
      }
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return out;
}

/** The entry codes worth keeping: plain web links dropped when there is a real code besides them. */
export function entryCodes(codes: EntryCode[]): EntryCode[] {
  const real = codes.filter(c => !c.link);
  return real.length ? real : [];
}
