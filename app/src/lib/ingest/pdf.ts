// On-device PDF text extraction (pdf.js), including password-protected statements.

import type { IdentityProfile } from '../types';
import { passwordCandidates } from './passwords';
import { parseInvestmentStatement } from './invest';

type PdfJs = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfJs> | null = null;
let customLoader: (() => Promise<PdfJs>) | null = null;
/** Tests (Node) inject the legacy build; the app uses the browser build + worker. */
export function setPdfLoader(f: () => Promise<PdfJs>) { customLoader = f; pdfjsPromise = null; }

async function pdfjs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = customLoader ? customLoader() : (async () => {
      const lib = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      lib.GlobalWorkerOptions.workerSrc = worker;
      return lib;
    })();
  }
  return pdfjsPromise;
}

export interface PdfResult { text: string; passwordPattern?: string; usedPassword?: string; locked?: boolean; pages: number }

/** Rebuild reading-order lines: group text items by baseline (y), sort each line by x. */
async function readWith(data: Uint8Array, password?: string): Promise<{ text: string; pages: number }> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: data.slice(), password, isEvalSupported: false, disableFontFace: true, useSystemFonts: false } as any);
  const doc = await task.promise;
  const out: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 80); i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const rows: { y: number; items: { x: number; w: number; s: string }[] }[] = [];
    for (const it of content.items as any[]) {
      if (!it.str?.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) <= 2.5);
      if (!row) { row = { y, items: [] }; rows.push(row); }
      row.items.push({ x, w: it.width ?? 0, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      let line = '';
      let lastEnd = -Infinity;
      for (const it of r.items) {
        const gap = it.x - lastEnd;
        line += line ? (gap > 12 ? '   ' : gap > 1.5 ? ' ' : '') : '';
        line += it.s;
        lastEnd = it.x + it.w;
      }
      out.push(line.replace(/\s+$/, ''));
    }
    out.push('');
    page.cleanup();
  }
  const pages = doc.numPages;
  await task.destroy();
  return { text: out.join('\n'), pages };
}

const isPasswordError = (e: any) => e?.name === 'PasswordException' || /password/i.test(e?.message ?? '');

/**
 * Try: no password → passwords the user gave for this sender → learned pattern → derived patterns.
 */
export async function extractPdfText(data: Uint8Array, identity: IdentityProfile, learned?: string[], extra?: string[]): Promise<PdfResult> {
  try {
    return await readWith(data);
  } catch (e) {
    if (!isPasswordError(e)) throw e;
  }
  const candidates = [...(extra ?? []).filter(Boolean).map(v => ({ pattern: 'custom', value: v })), ...passwordCandidates(identity, learned)];
  for (const c of candidates) {
    try {
      const r = await readWith(data, c.value);
      return { ...r, passwordPattern: c.pattern === 'custom' ? undefined : c.pattern, usedPassword: c.value };
    } catch (e) {
      if (!isPasswordError(e)) throw e;
    }
  }
  return { text: '', locked: true, pages: 0 };
}

/** Compatibility wrapper used by older call sites/tests. */
export function parseCas(text: string) {
  return parseInvestmentStatement(text).holdings.map(h => ({ ...h, value: h.value, nav: h.nav }));
}
