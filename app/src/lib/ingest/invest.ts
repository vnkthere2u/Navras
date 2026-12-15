// Investment statement understanding, format-agnostic.
//
// Works on text from CAMS / KFintech CAS (detailed & summary), NSDL / CDSL CAS, broker holding
// statements and AMC confirmation emails. Two complementary strategies:
//  A. Segment parsing: everything between one ISIN and the next, reading labelled values
//     (Closing Unit Balance, NAV, Total Cost Value, Market Value / Valuation) and transaction rows.
//  B. Row arithmetic: on any line holding an ISIN, find numbers (units, price, value) such that
//     units × price ≈ value. This is layout-independent and self-validating.

export interface ParsedTxn { date: string; amount: number; units: number; kind: string }
export interface ParsedHolding {
  name: string; isin?: string; folio?: string; units: number; invested?: number; nav?: number; value?: number;
  assetClass: 'mutual_fund' | 'equity' | 'etf' | 'gold' | 'bond'; platform?: string; transactions: ParsedTxn[];
}
export interface ParsedStatement { holdings: ParsedHolding[]; asOf?: string; kind: 'cas' | 'holdings' | 'unknown' }

const num = (s?: string) => (s == null ? undefined : Number(s.replace(/[,()]/g, '')));
// ISINs may be glued to the next column in PDF text ("INE002A01018RELIANCE"), so no trailing \b.
const ISIN_RE = /(?<![A-Z0-9])(IN[EF0-9][A-Z0-9]{8}\d)(?!\d)/g;
const ISIN_ONE = /(?<![A-Z0-9])IN[EF0-9][A-Z0-9]{8}\d(?!\d)/;
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

function dmy(s: string): string | undefined {
  const m = s.match(/(\d{1,2})[-\s/]([A-Za-z]{3}|\d{1,2})[-\s/](\d{4})/);
  if (!m) return undefined;
  const mm = /\d/.test(m[2]) ? m[2].padStart(2, '0') : MONTHS[m[2].toLowerCase()];
  return mm ? `${m[3]}-${mm}-${m[1].padStart(2, '0')}` : undefined;
}

function classOf(isin: string | undefined, name: string): ParsedHolding['assetClass'] {
  if (/gold\s+bond|\bSGB\b/i.test(name) || isin?.startsWith('IN00')) return 'gold';
  if (/\bETF\b|bees/i.test(name)) return 'etf';
  if (isin?.startsWith('INF')) return 'mutual_fund';
  if (/\bbond|debenture|\bNCD\b/i.test(name)) return 'bond';
  return 'equity';
}

const cleanName = (s: string) =>
  s.replace(/ISIN\s*:?.*$/i, '').replace(/\(Advisor[^)]*\)|\(Non-?Demat\)|Registrar\s*:.*$/gi, '').replace(/^[A-Z0-9]{2,10}\s*-\s*/, '').replace(/\s{2,}/g, ' ').replace(/[-–:]\s*$/, '').trim();

// ---------- A. Segment parsing (CAMS / KFintech detailed CAS) ----------

function parseSegments(text: string): ParsedHolding[] {
  const out: ParsedHolding[] = [];
  const hits = [...text.matchAll(ISIN_RE)];
  for (let i = 0; i < hits.length; i++) {
    const at = hits[i].index!;
    const end = hits[i + 1]?.index ?? Math.min(text.length, at + 20000);
    const seg = text.slice(at, end);
    const isin = hits[i][1];
    const lineStart = text.lastIndexOf('\n', at) + 1;
    const prevLineStart = text.lastIndexOf('\n', lineStart - 2) + 1;
    let name = cleanName(text.slice(lineStart, at));
    if (name.length < 6) name = cleanName(text.slice(prevLineStart, at));
    const before = text.slice(Math.max(0, at - 600), at);
    const folio = seg.slice(12, 60).match(/^\s*\[\s*([\w/ -]{3,25})\s*\]/)?.[1]?.trim()
      ?? [...before.matchAll(/folio\s+no\.?\s*:?\s*([\w/ ]{3,25}?)(?=\s{2,}|\s+PAN|\s+KYC|\n|$)/gi)].pop()?.[1]?.trim();

    // Transaction rows: "<date> <nature> <amount> … <numbers>", in any column order.
    // Units are the number whose running balance lines up; price × units ≈ amount.
    const txns: ParsedTxn[] = [];
    let balance: number | undefined;
    for (const line of seg.split('\n')) {
      const dm = line.match(/^\s*(\d{1,2}[-/][A-Za-z]{3}[-/]\d{4}|\d{1,2}\/\d{1,2}\/\d{4})\s+(.+)$/);
      if (!dm) continue;
      const date = dmy(dm[1]);
      const nums = numbersIn(dm[2]).filter(n => n.dec > 0);
      if (!date || !nums.length) continue;
      const nature = dm[2].split(/\s[\d(]/)[0].trim();
      const amount = nums[0].v;
      if (/opening/i.test(nature)) { const b = nums.find(n => n.dec >= 3); if (b) balance = b.v; continue; }
      if (!amount) continue;
      let units: number | undefined, price: number | undefined;
      const rest = nums.slice(1);
      for (let a = 0; a < rest.length && units == null; a++) for (let b = 0; b < rest.length; b++) {
        if (a === b) continue;
        if (Math.abs(rest[a].v * rest[b].v - amount) / amount < 0.02) {
          // Disambiguate with the running unit balance when present.
          const u = rest[a].v, pr = rest[b].v;
          // The new balance must appear in a *different* column than the candidate itself.
          const balOk = (x: number, self: number) => balance != null && rest.some((n, k) => k !== self && (Math.abs(n.v - (balance! + x)) < 0.01 || Math.abs(n.v - (balance! - x)) < 0.01));
          if (balOk(u, a) && !balOk(pr, b)) { units = u; price = pr; break; }
          if (balOk(pr, b) && !balOk(u, a)) { units = pr; price = u; break; }
          if (balance == null || balOk(u, a)) { units = u; price = pr; break; }
        }
      }
      const redeem = /redemption|redeem|switch[\s-]*out|withdraw|sell/i.test(nature) || dm[2].includes('(');
      if (units != null) {
        const nb = (balance ?? 0) + (redeem ? -units : units);
        const shown = rest.find(n => Math.abs(n.v - nb) < 0.01);
        balance = shown ? shown.v : nb;
      }
      txns.push({ date, amount: redeem ? amount : -amount, units: units != null ? (redeem ? -units : units) : 0, kind: nature.slice(0, 40) });
      void price;
    }

    const money = (re: RegExp) => num(seg.match(re)?.[1]);
    const nav = money(/NAV\s+on\s+[^:]{3,20}:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d+)/i) ?? money(/NAV\s*(?:\(.*?\))?\s*:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d+)/i);
    const value = money(/(?:market\s+value|valuation|current\s+value)\s+(?:on|as\s+on)\s+[^:]{3,20}:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i)
      ?? money(/(?:market\s+value|current\s+value|valuation)\s*:\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i);
    const cost = money(/(?:total\s+)?cost\s+value\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i)
      ?? money(/purchase\s+outstanding\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i)
      ?? money(/(?:invested\s+amount|amount\s+invested|net\s+investment)\s*:?\s*(?:INR|Rs\.?|₹)?\s*([\d,]+\.\d{2})/i);
    const closing = money(/closing\s+unit\s+balance\s*:?\s*([\d,]+\.\d+)/i);
    const units = closing ?? (balance && balance > 0 ? balance : undefined) ?? (value && nav ? +(value / nav).toFixed(4) : undefined);
    if (!units || units <= 0) continue;
    const txCost = txns.length ? -txns.reduce((s, x) => s + x.amount, 0) : undefined;
    out.push({ name: name || isin, isin, folio, units, nav, invested: cost ?? (txCost && txCost > 0 ? txCost : undefined), value, assetClass: classOf(isin, name), transactions: txns });
  }
  return out;
}

// ---------- B. Row arithmetic (NSDL / CDSL / summary tables / broker statements) ----------

function numbersIn(s: string): { v: number; dec: number }[] {
  return [...s.matchAll(/(?<![\w.])\(?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+\.\d+|\d+)\)?(?![\w])/g)]
    .map(m => ({ v: num(m[1])!, dec: m[1].split('.')[1]?.length ?? 0 }))
    .filter(x => Number.isFinite(x.v));
}

function parseRows(text: string): ParsedHolding[] {
  const lines = text.split('\n');
  const out: ParsedHolding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const ids = [...lines[i].matchAll(ISIN_RE)];
    if (ids.length !== 1) continue;
    const isin = ids[0][1];
    // The row may wrap onto the next line in PDFs.
    const row = lines[i] + ' ' + (lines[i + 1] && !ISIN_ONE.test(lines[i + 1]) ? lines[i + 1] : '');
    const afterIsin = row.slice(row.indexOf(isin) + isin.length);
    const nums = numbersIn(afterIsin).filter(n => n.v > 0);
    let best: { u: number; p: number; v: number; err: number } | undefined;
    for (let a = 0; a < nums.length; a++) for (let b = 0; b < nums.length; b++) for (let c = 0; c < nums.length; c++) {
      if (a === b || b === c || a === c) continue;
      const u = nums[a].v, p = nums[b].v, v = nums[c].v;
      if (v < 1 || u <= 0 || p <= 0 || v < p) continue;
      const err = Math.abs(u * p - v) / v;
      if (err < 0.006 && (!best || err < best.err || (err === best.err && v > best.v))) best = { u, p, v, err };
    }
    if (!best) continue;
    const nameRaw = afterIsin.split(/\s\d/)[0];
    const name = cleanName(nameRaw.length > 4 ? nameRaw : row.slice(0, row.indexOf(isin))) || isin;
    // Cost column, when present: a 2-decimal number that is not the value and is within a sane band of it.
    const cost = nums.find(n => n.dec === 2 && n.v !== best!.v && n.v !== best!.p && n.v > best!.v * 0.2 && n.v < best!.v * 5 && /cost|invest/i.test(text.slice(0, 20000)));
    const folio = afterIsin.match(/\b(\d{5,12}(?:\s?\/\s?\d{1,4})?)\b/)?.[1];
    out.push({ name, isin, folio: isin.startsWith('INF') ? folio : undefined, units: best.u, nav: best.p, value: best.v, invested: cost?.v, assetClass: classOf(isin, name), transactions: [] });
  }
  return out;
}

export function parseInvestmentStatement(text: string): ParsedStatement {
  const seg = parseSegments(text);
  const rows = parseRows(text);
  const byIsin = new Map<string, ParsedHolding>();
  // Row results first, segment results override (they carry cost + transactions).
  const segIsins = new Set(seg.map(h => h.isin));
  for (const h of [...rows.filter(r => !segIsins.has(r.isin)), ...seg]) {
    const key = `${h.isin}|${h.folio ?? ''}`;
    const prev = byIsin.get(key);
    byIsin.set(key, prev ? { ...prev, ...Object.fromEntries(Object.entries(h).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))) } as ParsedHolding : h);
  }
  // Merge folios of the same ISIN into one holding.
  const merged = new Map<string, ParsedHolding>();
  for (const h of byIsin.values()) {
    const k = h.isin ?? h.name;
    const p = merged.get(k);
    if (!p) { merged.set(k, { ...h, transactions: [...h.transactions] }); continue; }
    p.units += h.units;
    p.value = (p.value ?? 0) + (h.value ?? 0) || undefined;
    p.invested = p.invested != null || h.invested != null ? (p.invested ?? 0) + (h.invested ?? 0) : undefined;
    p.transactions.push(...h.transactions);
    p.folio = [p.folio, h.folio].filter(Boolean).join(', ');
  }
  const asOfRaw = text.match(/(?:as\s+on|as\s+of|period\s+(?:from\s+)?[\w-]+\s+to|statement\s+date\s*:?|valuation\s+on|market\s+value\s+on)\s*(\d{1,2}[-\s/][A-Za-z]{3}[-\s/]\d{4}|\d{2}\/\d{2}\/\d{4})/i)?.[1];
  const holdings = [...merged.values()].filter(h => h.units > 0);
  const kind = /consolidated\s+account\s+statement|\bCAS\b/i.test(text.slice(0, 5000)) ? 'cas' : holdings.length ? 'holdings' : 'unknown';
  return { holdings, asOf: asOfRaw ? dmy(asOfRaw) : undefined, kind };
}

// ---------- AMC / registrar transaction confirmation emails ----------

export function parseInvestmentEmail(subject: string, text: string): ParsedHolding | undefined {
  const all = `${subject}\n${text}`;
  // Fund-house wording varies; also "processed at the NAV of 10.309 on 28-Sep-2026 for 4,849.888 Units" (CAMS/KFintech).
  const plain = all.replace(/\*/g, '');
  const units = num(plain.match(/(?:units?\s+(?:allotted|allocated|purchased|credited|redeemed)|allotted\s+units|no\.?\s+of\s+units)\s*:?\s*([\d,]+\.\d+)/i)?.[1])
    ?? num(plain.match(/\bfor\s+([\d,]+\.\d+)\s+units\b/i)?.[1]) ?? num(plain.match(/([\d,]+\.\d{3,4})\s+units\s+(?:have\s+been|were|are)\s+(?:allotted|allocated|credited|redeemed)/i)?.[1]);
  if (!units) return undefined;
  const nav = num(plain.match(/(?:NAV|price)\s*(?:\(.*?\))?\s*(?:of|:|@)?\s*(?:Rs\.?|₹|INR)?\s*([\d,]+\.\d{2,4})/i)?.[1]);
  const amount = num(plain.match(/(?:amount|investment|purchase\s+amount|gross\s+amount)\s*(?:\(.*?\))?\s*:?\s*(?:Rs\.?|₹|INR)\s*([\d,]+(?:\.\d{2})?)/i)?.[1])
    ?? num(plain.match(/\bfor\s+(?:Rs\.?|₹|INR)\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]) ?? (nav ? +(units * nav).toFixed(2) : undefined);
  const scheme = plain.match(/(?:scheme(?:\s+name)?|fund)\s*:\s*([^\n]{5,90})/i)?.[1]
    ?? plain.match(/(?:purchase|redemption|switch|sip|investment)[^\n.]{0,40}?\bin\s+([A-Z][^\n]{5,140}?)\s+for\s+(?:Rs\.?|₹|INR|[\d,]+\.\d+\s+units)/i)?.[1]?.replace(/\s+/g, ' ')
    ?? plain.match(/in\s+([A-Z][\w &().-]{5,80}?(?:Fund|Plan|Growth|ETF))/)?.[1];
  const isin = all.match(ISIN_ONE)?.[0];
  const folio = all.match(/folio\s*(?:no\.?|number)?\s*:?\s*([\w/]{4,20})/i)?.[1];
  const date = dmy(plain.match(/(?:transaction|allotment|trade)\s+date\s*:?\s*([^\n]{6,20})/i)?.[1] ?? '') ?? dmy(plain.match(/processed\s+at[^\n]{0,40}?\bon\s+(\d{1,2}[-/ ][A-Za-z]{3,9}[-/ ]\d{4}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/i)?.[1] ?? '') ?? undefined;
  const redeem = /redemption|redeemed|switch[\s-]*out/i.test(all);
  if (!scheme && !isin) return undefined;
  const name = cleanName(scheme ?? isin!);
  return {
    name, isin, folio, units: redeem ? -units : units, nav, invested: amount ? (redeem ? -amount : amount) : undefined,
    assetClass: classOf(isin, name), transactions: date && amount ? [{ date, amount: redeem ? amount : -amount, units: redeem ? -units : units, kind: redeem ? 'Redemption' : 'Purchase' }] : []
  };
}
