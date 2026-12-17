// The entry code on a ticket (QR, Aztec, PDF417, barcode), found on the ticket itself — a PDF page or a
// photo — and cut out on its own so it can be shown big and bright at the gate. Runs on the phone only:
// the phone's own barcode reader where there is one (Android), otherwise a small QR reader (iPhone).

export interface FoundCode { image: Blob; text?: string; format: string; page: number }

type Box = { x: number; y: number; w: number; h: number };

async function detect(canvas: HTMLCanvasElement): Promise<{ box: Box; text?: string; format: string }[]> {
  const BD = (globalThis as any).BarcodeDetector;
  if (BD) {
    try {
      const supported: string[] = await BD.getSupportedFormats?.() ?? [];
      const want = ['qr_code', 'aztec', 'pdf417', 'data_matrix', 'code_128', 'code_39', 'ean_13', 'itf'].filter(f => !supported.length || supported.includes(f));
      const found = await new BD({ formats: want }).detect(canvas);
      if (found.length) return found.map((f: any) => ({ box: { x: f.boundingBox.x, y: f.boundingBox.y, w: f.boundingBox.width, h: f.boundingBox.height }, text: f.rawValue, format: f.format }));
    } catch { /* fall through to the QR reader */ }
  }
  const { default: jsQR } = await import('jsqr');
  const out: { box: Box; text?: string; format: string }[] = [];
  // The QR reader misses codes drawn very large or very small: the picture is tried at a few sizes, and
  // (for a small code on a big page) quarter by quarter.
  for (const scale of [1, 0.5, 0.33, 1.6]) {
    const w = Math.round(canvas.width * scale), h = Math.round(canvas.height * scale);
    if (w < 60 || h < 60 || w * h > 16e6) continue;
    const c = scale === 1 ? canvas : document.createElement('canvas');
    if (c !== canvas) { c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0, w, h); }
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const regions: Box[] = [{ x: 0, y: 0, w, h }];
    for (const [fx, fy] of [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]) regions.push({ x: Math.floor(w * fx), y: Math.floor(h * fy), w: Math.ceil(w / 2), h: Math.ceil(h / 2) });
    for (const r of regions) {
      const img = ctx.getImageData(r.x, r.y, r.w, r.h);
      const q = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (!q || out.some(o => o.text === q.data)) continue;
      const xs = [q.location.topLeftCorner.x, q.location.topRightCorner.x, q.location.bottomLeftCorner.x, q.location.bottomRightCorner.x];
      const ys = [q.location.topLeftCorner.y, q.location.topRightCorner.y, q.location.bottomLeftCorner.y, q.location.bottomRightCorner.y];
      out.push({ box: { x: (r.x + Math.min(...xs)) / scale, y: (r.y + Math.min(...ys)) / scale, w: (Math.max(...xs) - Math.min(...xs)) / scale, h: (Math.max(...ys) - Math.min(...ys)) / scale }, text: q.data, format: 'qr_code' });
      if (r === regions[0]) break;
    }
    if (out.length) break;
  }
  return out;
}

/** The code cut out with a white margin (scanners need the quiet zone around it). */
async function crop(canvas: HTMLCanvasElement, b: Box): Promise<Blob> {
  const pad = Math.round(Math.max(b.w, b.h) * 0.12);
  const x = Math.max(0, Math.floor(b.x - pad)), y = Math.max(0, Math.floor(b.y - pad));
  const w = Math.min(canvas.width - x, Math.ceil(b.w + 2 * pad)), h = Math.min(canvas.height - y, Math.ceil(b.h + 2 * pad));
  // Kept at a sensible size (a code a phone screen shows crisply; no huge images in the vault).
  const k = Math.min(1, 600 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, x, y, w, h, 0, 0, c.width, c.height);
  return new Promise<Blob>((res, rej) => c.toBlob(bl => (bl ? res(bl) : rej(new Error('crop failed'))), 'image/png'));
}

async function fromCanvas(canvas: HTMLCanvasElement, page: number): Promise<FoundCode[]> {
  const found = await detect(canvas);
  const out: FoundCode[] = [];
  for (const f of found) if (f.box.w > 20 && f.box.h > 10) out.push({ image: await crop(canvas, f.box), text: f.text, format: f.format, page });
  return out;
}

const canRun = () => typeof document !== 'undefined' && typeof document.createElement === 'function';

/** Entry codes on each page of a ticket PDF (one per ticket: "1 of 2", "2 of 2"…). */
export async function codesFromPdf(data: Uint8Array, password?: string, maxPages = 10): Promise<FoundCode[]> {
  if (!canRun()) return [];
  const { pdfjsLib } = await import('./pdf');
  const lib = await pdfjsLib();
  const task = lib.getDocument({ data: data.slice(), password, isEvalSupported: false } as any);
  const doc = await task.promise;
  const out: FoundCode[] = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 3 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas } as any).promise;
      for (const c of await fromCanvas(canvas, i)) if (!out.some(o => o.text && o.text === c.text)) out.push(c);
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return out;
}

/** Entry codes in a photo or screenshot of a ticket. */
export async function codesFromImage(image: Blob): Promise<FoundCode[]> {
  if (!canRun()) return [];
  const bmp = await createImageBitmap(image);
  const scale = Math.min(2, Math.max(1, 1600 / Math.max(bmp.width, bmp.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return fromCanvas(canvas, 1);
}
