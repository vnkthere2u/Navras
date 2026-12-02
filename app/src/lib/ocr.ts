// On-phone text reading for photos of IDs. The OCR program files (public, ~7 MB) come from the
// relay once and are cached by the browser; the photo itself never leaves the phone.

export async function ocrImage(image: Blob, relayUrl: string, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const base = `${relayUrl.replace(/\/$/, '')}/v1/assets/ocr`;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, gzip: true,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress); }
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
