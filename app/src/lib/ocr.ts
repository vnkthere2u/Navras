// On-phone text reading for photos of IDs. The OCR program files (public, ~7 MB) come from the
// relay once and are cached by the browser; the photo itself never leaves the phone.

/** Enlarge small photos and boost contrast in grey — OCR reads ID cards far better this way. */
export async function prepareImage(image: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(image);
    const scale = Math.min(3, Math.max(1, 2000 / Math.max(bmp.width, bmp.height)));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d')!;
    ctx.filter = 'grayscale(1) contrast(1.35)';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>(res => c.toBlob(b => res(b ?? image), 'image/png'));
  } catch { return image; }
}

export async function ocrImage(image: Blob, relayUrl: string, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const base = `${relayUrl.replace(/\/$/, '')}/v1/assets/ocr`;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, gzip: true,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress); }
  });
  try {
    const { data } = await worker.recognize(await prepareImage(image));
    return data.text;
  } finally {
    await worker.terminate();
  }
}
