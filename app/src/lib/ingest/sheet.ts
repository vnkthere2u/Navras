// Holdings from spreadsheets: Excel (.xlsx) and CSV exports from brokers and platforms
// (Zerodha Console, Groww, Upstox, Angel One, ICICI Direct, HDFC Sky, Kuvera, INDmoney…).
// .xlsx is a zip of XML files; we read it with fflate and a small XML scanner, no heavy library.

import { unzipSync, strFromU8 } from 'fflate';
import type { ParsedHolding } from './invest';

export interface Sheet { name: string; rows: string[][] }

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0) - 1;

export function readXlsx(bytes: Uint8Array): Sheet[] {
  const files = unzipSync(bytes);
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : '');
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join('')));
  const wb = get('xl/workbook.xml');
  const rels = get('xl/_rels/workbook.xml.rels');
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1];
  const relTarget = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [attr(m[0], 'Id') ?? '', (attr(m[0], 'Target') ?? '').replace(/^\/?xl\//, '')]));
  const sheets: Sheet[] = [];
  for (const sm of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const m = [sm[0], attr(sm[0], 'name') ?? 'Sheet', attr(sm[0], 'r:id') ?? ''];
    const xml = get(`xl/${relTarget.get(m[2]) ?? ''}`);
    if (!xml) continue;
    const rows: string[][] = [];
    // Rows can be self-closing (<row r="1"/>) — don't let them swallow the next row.
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row: string[] = [];
      for (const c of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = c[1].match(/r="([A-Z]+\d+)"/)?.[1];
        const type = c[1].match(/t="([^"]+)"/)?.[1];
        const body = c[2] ?? '';
        const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const inline = body.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/)?.[1];
        const val = type === 's' && v != null ? shared[+v] ?? '' : inline != null ? unxml(inline) : v != null ? unxml(v) : '';
        row[ref ? colIndex(ref) : row.length] = val;
      }
      rows.push(Array.from(row, x => (x ?? '').trim()));
    }
    sheets.push({ name: unxml(m[1]), rows });
  }
  return sheets;
}

export function readCsv(text: string): Sheet[] {
  const delim = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : text.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return [{ name: 'CSV', rows }];
}

const toNum = (s: string | undefined) => {
  if (s == null || s === '' || s === '-') return undefined;
  const n = Number(String(s).replace(/[₹,\s]|INR|Rs\.?/gi, '').replace(/^\((.*)\)$/, '-$1'));
  return Number.isFinite(n) ? n : undefined;
};

type Col = 'name' | 'isin' | 'qty' | 'avg' | 'invested' | 'ltp' | 'value' | 'type';
const MATCHERS: [Col, RegExp, RegExp?][] = [
  ['isin', /^isin\b/i],
  ['name', /^(symbol|trading ?symbol|instrument|scrip|stock|security|company|scheme|scheme name|fund|fund name|name|instrument name)\b/i, /type|sector|code$/i],
  ['type', /instrument type|asset (class|type)|segment|category/i],
  ['qty', /^(quantity available|qty|quantity|units|balance units|no\.? of (shares|units)|holding|shares|free qty|net qty|closing units)/i, /discrepant|pledged|long term|t1|blocked|collateral/i],
  ['avg', /avg|average|buy price|cost price|purchase price/i],
  ['invested', /invested|investment|cost value|buy value|total cost|amount invested|purchase value/i, /p&l|gain|%/i],
  ['ltp', /^(ltp|last price|last traded|close|closing price|previous closing|prev\.? close|current price|market price|cmp|nav|current nav|latest nav)/i],
  ['value', /current value|market value|present value|cur\.? val|valuation|^value$/i, /invested|p&l|%/i]
];

/** Find the header row and map its columns. */
function mapHeader(rows: string[][]): { at: number; cols: Partial<Record<Col, number>> } | undefined {
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const cols: Partial<Record<Col, number>> = {};
    rows[i].forEach((h, j) => {
      const head = unxml(h ?? '').trim();
      if (!head) return;
      for (const [k, re, not] of MATCHERS) if (cols[k] == null && re.test(head) && !(not && not.test(head))) { cols[k] = j; break; }
    });
    if ((cols.name != null || cols.isin != null) && cols.qty != null) return { at: i, cols };
  }
  return undefined;
}

export function holdingsFromSheets(sheets: Sheet[]): ParsedHolding[] {
  const out = new Map<string, ParsedHolding>();
  // Prefer specific sheets before "Combined/All" summaries.
  const ordered = [...sheets].sort((a, b) => Number(/combined|all|summary/i.test(a.name)) - Number(/combined|all|summary/i.test(b.name)));
  for (const sh of ordered) {
    const hdr = mapHeader(sh.rows);
    if (!hdr) continue;
    const c = hdr.cols;
    for (const r of sh.rows.slice(hdr.at + 1)) {
      if (!r.some(Boolean)) continue;
      const name = (c.name != null ? r[c.name] : '') || (c.isin != null ? r[c.isin] : '');
      const qty = toNum(c.qty != null ? r[c.qty] : undefined);
      if (!name || !qty || qty <= 0 || /^(total|grand total)/i.test(name)) continue;
      const isin = c.isin != null && /^IN[A-Z0-9]{10}$/.test(r[c.isin] ?? '') ? r[c.isin] : undefined;
      const avg = toNum(c.avg != null ? r[c.avg] : undefined);
      const ltp = toNum(c.ltp != null ? r[c.ltp] : undefined);
      const value = toNum(c.value != null ? r[c.value] : undefined) ?? (ltp ? ltp * qty : undefined);
      const invested = toNum(c.invested != null ? r[c.invested] : undefined) ?? (avg ? +(avg * qty).toFixed(2) : undefined);
      const type = (c.type != null ? r[c.type] : '') || sh.name;
      const assetClass: ParsedHolding['assetClass'] = isin?.startsWith('INF') || /mutual|fund|mf\b/i.test(type) ? 'mutual_fund' : /etf/i.test(type + name) ? 'etf' : /sgb|gold bond/i.test(name) || isin?.startsWith('IN00') ? 'gold' : /bond|debenture|ncd/i.test(type) ? 'bond' : 'equity';
      const key = isin ?? name.toUpperCase();
      if (out.has(key)) continue;
      out.set(key, { name, isin, units: qty, nav: ltp ?? (value ? value / qty : undefined), invested, value, assetClass, transactions: [] });
    }
  }
  return [...out.values()];
}

export function asOfFromSheets(sheets: Sheet[]): string | undefined {
  for (const sh of sheets) for (const r of sh.rows.slice(0, 30)) for (const cell of r) {
    const m = cell?.match(/as on\s+(\d{4}-\d{2}-\d{2})/i) ?? cell?.match(/as on\s+(\d{2})[/-](\d{2})[/-](\d{4})/i);
    if (m) return m.length === 2 ? m[1] : `${m[3]}-${m[2]}-${m[1]}`;
  }
  return undefined;
}
