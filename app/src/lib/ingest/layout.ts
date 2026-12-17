// Reads statement/bill figures from box layouts by POSITION, the way a person does:
// for a label like "TOTAL AMOUNT DUE", the value is the box right under it (same column)
// or right beside it on the same line. Works for any bank or biller that prints figures in
// tables or tiles (HDFC, ICICI, Axis, SBI Card, utilities…), whatever order the text comes out.

import type { PdfCell } from './pdf';
import { parseDate, allDates } from './extract';
import { parseMoney, type Money } from '../money';

export interface LayoutHints { totalDue?: Money; minDue?: Money; dueDate?: string; statementDate?: string }

const LABELS: Record<keyof LayoutHints, RegExp> = {
  totalDue: /^(?:total\s+amount\s+(?:due|payable)|total\s+dues?|total\s+payment\s+due|total\s+outstanding(?:\s+amount)?|amount\s+(?:due|payable)|net\s+amount\s+(?:due|payable)|(?:rounded\s+)?net\s+amount(?:\s+payable)?(?:\s+as\s+per\s+bill\s+details)?|total\s+to\s+pay(?:\s+incl\.?\s+vat)?|amount\s+to\s+pay|current\s+outstanding|closing\s+balance|statement\s+balance|new\s+balance)\b/i,
  minDue: /^(?:minimum\s+(?:amount\s+)?dues?|min\.?\s+(?:amount\s+)?due|minimum\s+payment(?:\s+due)?)\b/i,
  dueDate: /^(?:(?:payment\s+)?due\s+date|pay(?:ment)?\s+by|due\s+by|last\s+date(?:\s+(?:of|for)\s+payment)?|total\s+to\s+pay\s+by)\b/i,
  statementDate: /^(?:statement\s+date|bill\s+date|date\s+of\s+statement)\b/i
};

function cleanMoney(s: string): Money | undefined {
  const t = s.replace(/(^|[\s(:|])[C`¢](\s?)(?=\d)/g, '$1₹$2').replace(/(\d),\s+(\d{2,3}\b)/g, '$1,$2');
  if (/^\s*[₹$€£]?\s*-/.test(t) || /\bCr\b|\bCR\b/.test(t)) return undefined;     // credit balance / negative
  // A bare figure in a box carries no currency of its own (''): the document's currency is decided by
  // the reader from the whole statement ("Debit in AED", the bank's country), never assumed to be rupees.
  const m = parseMoney(t, '') ?? (/^\s*[₹]?\s*\d[\d,]*(?:\.\d{1,2})?\s*$/.test(t) ? { amount: Number(t.replace(/[^\d.]/g, '')), currency: /₹/.test(t) ? 'INR' : '' } : undefined);
  return m && m.amount > 0 ? m : undefined;
}

type Kind = 'money' | 'date';
const valueOf = (s: string, kind: Kind) => (kind === 'money' ? cleanMoney(s) : parseDate(s));

interface Span { x0: number; x1: number }
/** Horizontal position of a piece of a cell's text, estimated from its character offset. */
const spanOf = (c: PdfCell, from: number, len: number): Span => {
  const w = (c.x1 - c.x0) / Math.max(1, c.s.length);
  return { x0: c.x0 + from * w, x1: c.x0 + (from + len) * w };
};
const overlaps = (a: Span, b: Span) => {
  const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  return ov > 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0) || ((b.x0 + b.x1) / 2 >= a.x0 - 8 && (b.x0 + b.x1) / 2 <= a.x1 + 8);
};

const MONEY_TOKEN = /(?:[₹C`]\s?)?-?\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|(?:[₹C`]\s?)?-?\d+\.\d{2}|[₹]\s?\d+/g;
/** Values inside a cell, each with its estimated position. */
function tokens(c: PdfCell, kind: Kind): { v: any; span: Span }[] {
  if (kind === 'date') return allDates(c.s).map(d => ({ v: d.date, span: spanOf(c, d.index, 11) }));
  const out: { v: any; span: Span }[] = [];
  for (const m of c.s.matchAll(MONEY_TOKEN)) { const v = cleanMoney(m[0]); if (v) out.push({ v, span: spanOf(c, m.index!, m[0].length) }); }
  return out;
}

function find(cells: PdfCell[], label: RegExp, kind: Kind): any {
  let best: { v: any; d: number } | undefined;
  const g = new RegExp(label.source.replace(/^\^/, ''), 'gi');
  for (const c of cells) {
    // Where the label sits in this cell: at the start, or inside a short all-caps run of labels
    // ("MINIMUM DUE DUE DATE" comes out of some PDFs as one piece).
    const caps = c.s.length < 80 && !/[a-z]/.test(c.s);
    for (const m of c.s.matchAll(g)) {
      if (m.index! > 0 && !caps) continue;
      const lab = spanOf(c, m.index!, m[0].length);
      // 1. Value in the same box ("Payment Due Date: 09/12/2026").
      const rest = c.s.slice(m.index! + m[0].length).replace(/^[\s:\-–]+/, '');
      const own = rest && !caps ? valueOf(rest, kind) : undefined;
      if (own != null) { best = { v: own, d: 0 }; continue; }
      // 2. Box below, in the same column (nearest first); stop at another label.
      const below = cells.filter(o => o.page === c.page && o.y < c.y - 1 && c.y - o.y < Math.max(c.h, 7) * 5).sort((a, b) => b.y - a.y);
      for (const o of below) {
        const t = tokens(o, kind).filter(x => overlaps(lab, x.span));
        if (t.length) { const d = c.y - o.y; if (!best || d < best.d) best = { v: t[0].v, d }; break; }
        if (overlaps(lab, o) && /[A-Za-z]{3}/.test(o.s) && !tokens(o, kind).length) break;
      }
      // 3. Box to the right on the same line.
      const right = cells.filter(o => o.page === c.page && Math.abs(o.y - c.y) <= Math.max(3, c.h * 0.6) && o.x0 >= lab.x1 - 2 && o.x0 - lab.x1 < 260).sort((a, b) => a.x0 - b.x0);
      for (const o of right) {
        const t = tokens(o, kind);
        if (t.length) { const d = (o.x0 - lab.x1) * 0.5; if (!best || d < best.d) best = { v: t[0].v, d }; break; }
        if (/[A-Za-z]{3}/.test(o.s)) break;
      }
    }
  }
  return best?.v;
}

export function readLayout(cells: PdfCell[] | undefined): LayoutHints {
  if (!cells?.length) return {};
  const sample = cells.slice(0, 1500);
  return {
    totalDue: find(sample, LABELS.totalDue, 'money'),
    minDue: find(sample, LABELS.minDue, 'money'),
    dueDate: find(sample, LABELS.dueDate, 'date'),
    statementDate: find(sample, LABELS.statementDate, 'date')
  };
}
