// On-device PDF text extraction (pdf.js), including password-protected statements.

import type { IdentityProfile } from '../types';
import { passwordCandidates } from './passwords';

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
async function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const lib = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      lib.GlobalWorkerOptions.workerSrc = worker;
      return lib;
    })();
  }
  return pdfjsPromise;
}

export interface PdfResult { text: string; passwordPattern?: string; locked?: boolean; pages: number }

async function readWith(data: Uint8Array, password?: string): Promise<{ text: string; pages: number }> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: data.slice(), password, isEvalSupported: false, disableFontFace: true } as any);
  const doc = await task.promise;
  const parts: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let lastY: number | undefined;
    let line = '';
    for (const item of content.items as any[]) {
      const y = item.transform?.[5];
      if (lastY !== undefined && Math.abs(y - lastY) > 2) { parts.push(line); line = ''; }
      line += (line && !line.endsWith(' ') ? ' ' : '') + item.str;
      lastY = y;
    }
    parts.push(line);
  }
  const pages = doc.numPages;
  await task.destroy();
  return { text: parts.join('\n'), pages };
}

const isPasswordError = (e: any) => e?.name === 'PasswordException' || /password/i.test(e?.message ?? '');

export async function extractPdfText(data: Uint8Array, identity: IdentityProfile, learned?: string[], extra?: string): Promise<PdfResult> {
  try {
    return await readWith(data);
  } catch (e) {
    if (!isPasswordError(e)) throw e;
  }
  const candidates = passwordCandidates(identity, learned);
  if (extra) candidates.unshift({ pattern: 'custom', value: extra });
  for (const c of candidates) {
    try {
      const r = await readWith(data, c.value);
      return { ...r, passwordPattern: c.pattern };
    } catch (e) {
      if (!isPasswordError(e)) throw e;
    }
  }
  return { text: '', locked: true, pages: 0 };
}

// ---------- CAS (CAMS / KFintech / NSDL / CDSL) heuristic parser ----------

export interface CasHolding { name: string; isin?: string; folio?: string; units: number; invested?: number; nav?: number; value?: number; platform?: string }

const num = (s?: string) => (s ? Number(s.replace(/,/g, '')) : undefined);

export function parseCas(text: string): CasHolding[] {
  const out: CasHolding[] = [];
  const isinRe = /\b(IN[EF][A-Z0-9]{9})\b/g;
  const idx: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = isinRe.exec(text))) idx.push(m.index);
  for (let i = 0; i < idx.length; i++) {
    const start = Math.max(0, idx[i] - 250);
    const seg = text.slice(start, idx[i + 1] ?? idx[i] + 2500);
    const isin = text.slice(idx[i], idx[i] + 12);
    const before = text.slice(start, idx[i]).split('\n').filter(Boolean);
    const nameLine = before.slice(-2).join(' ').replace(/ISIN\s*:?$/i, '').replace(/^.*?-\s*/, '').replace(/\(.*?\)/g, '').trim();
    const units = num(seg.match(/closing\s+unit\s+balance\s*:?\s*([\d,]+\.\d+)/i)?.[1]) ?? num(seg.match(/(?:balance|units|free\s+bal)\s*:?\s*([\d,]+\.\d{3,4})/i)?.[1]);
    if (!units) continue;
    out.push({
      name: nameLine.slice(0, 90) || isin,
      isin,
      folio: seg.match(/folio\s+no\.?\s*:?\s*([\w/ ]{4,25}?)(?:\s{2}|\n|PAN|KYC)/i)?.[1]?.trim(),
      units,
      invested: num(seg.match(/(?:total\s+)?cost\s+value\s*:?\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d{2})/i)?.[1]),
      nav: num(seg.match(/NAV\s+on\s+[^:]+:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)/i)?.[1]),
      value: num(seg.match(/market\s+value\s+on\s+[^:]+:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d{2})/i)?.[1])
    });
  }
  // De-duplicate ISINs (same scheme across folios is summed).
  const merged = new Map<string, CasHolding>();
  for (const h of out) {
    const k = h.isin ?? h.name;
    const prev = merged.get(k);
    if (prev) { prev.units += h.units; prev.invested = (prev.invested ?? 0) + (h.invested ?? 0); prev.value = (prev.value ?? 0) + (h.value ?? 0); }
    else merged.set(k, { ...h });
  }
  return [...merged.values()];
}
