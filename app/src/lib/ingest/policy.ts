// Reads the key facts of an insurance policy schedule (any insurer): policy number, insurer,
// type, insured, sum insured, premium, period/renewal date and nominee.

import { allDates } from './extract';
import { parseMoney, dominantCurrency } from '../money';
import type { Policy } from '../types';
import type { PdfCell } from './pdf';

const INSURERS = ['LIC', 'Star Health', 'HDFC ERGO', 'HDFC Life', 'ICICI Lombard', 'ICICI Prudential', 'Niva Bupa', 'Max Bupa', 'Care Health', 'Tata AIG', 'Tata AIA', 'Bajaj Allianz', 'SBI Life', 'SBI General', 'Max Life', 'Axis Max Life', 'Go Digit', 'Digit', 'Acko', 'Aditya Birla', 'Kotak', 'New India Assurance', 'United India', 'National Insurance', 'Oriental Insurance', 'Reliance General', 'Royal Sundaram', 'Cholamandalam', 'IFFCO Tokio', 'ManipalCigna', 'Generali Central', 'Future Generali', 'PNB MetLife', 'Edelweiss', 'Bharti AXA', 'Daman', 'AXA', 'Orient Insurance', 'Allianz', 'Bupa', 'Cigna'];

// Each insurer's own web domain: printed on every page of its documents (footer, contact lines).
const DOMAINS: Record<string, string> = { 'tataaig.com': 'Tata AIG', 'generalicentralinsurance.com': 'Generali Central', 'generalicentral.com': 'Generali Central', 'hdfcergo.com': 'HDFC ERGO', 'icicilombard.com': 'ICICI Lombard', 'starhealth.in': 'Star Health', 'nivabupa.com': 'Niva Bupa', 'careinsurance.com': 'Care Health', 'carehealthinsurance.com': 'Care Health', 'bajajallianz.co.in': 'Bajaj Allianz', 'bajajgeneral.com': 'Bajaj Allianz', 'godigit.com': 'Digit', 'acko.com': 'Acko', 'adityabirlacapital.com': 'Aditya Birla', 'sbigeneral.in': 'SBI General', 'sbilife.co.in': 'SBI Life', 'licindia.in': 'LIC', 'hdfclife.com': 'HDFC Life', 'iciciprulife.com': 'ICICI Prudential', 'maxlifeinsurance.com': 'Max Life', 'axismaxlife.com': 'Axis Max Life', 'tataaia.com': 'Tata AIA', 'newindia.co.in': 'New India Assurance', 'uiic.co.in': 'United India', 'orientalinsurance.org.in': 'Oriental Insurance', 'nationalinsurance.nic.co.in': 'National Insurance', 'reliancegeneral.co.in': 'Reliance General', 'royalsundaram.in': 'Royal Sundaram', 'cholainsurance.com': 'Cholamandalam', 'iffcotokio.co.in': 'IFFCO Tokio', 'manipalcigna.com': 'ManipalCigna', 'futuregenerali.in': 'Future Generali', 'pnbmetlife.com': 'PNB MetLife', 'damanhealth.ae': 'Daman', 'orientinsurance.ae': 'Orient Insurance' };
const rx = (n: string) => new RegExp(`\\b${n.replace(/ /g, '\\s+')}\\b`, 'gi');

/** The company that issued the document. A schedule names other insurers too — the previous insurer in a
 *  portability table, a co-insurer, a bank — so the issuer is the one the document itself is written by:
 *  its legal name ("Tata AIG General Insurance Company Limited") and web domain carry most weight, then
 *  how often it is named. Lines about earlier or other policies don't count. */
export function issuerOf(text: string): { insurer?: string; sure: boolean } {
  const lines = text.split(/\r?\n/).filter(l => !/previous|prior|earlier|existing\s+(?:policy|insur)|port(?:ed|ability)|other\s+insur|co-?insur|formerly|known\s+as/i.test(l));
  const t = lines.join('\n');
  const score = new Map<string, number>();
  const add = (n: string, v: number) => score.set(n, (score.get(n) ?? 0) + v);
  for (const n of INSURERS) {
    const hits = t.match(rx(n))?.length ?? 0;
    if (hits) add(n, hits);
    // Its legal name: "<Insurer> General Insurance Company Limited", "<Insurer> Life Insurance Co. Ltd"
    const legal = t.match(new RegExp(`\\b${n.replace(/ /g, '\\s+')}\\s+(?:General\\s+|Health\\s+|Life\\s+)?(?:Insurance|Assurance)\\s+(?:Company|Co\\.?)`, 'gi'))?.length ?? 0;
    if (legal) add(n, 5 + legal * 2);
  }
  for (const [d, n] of Object.entries(DOMAINS)) { const hits = t.match(new RegExp(`\\b${d.replace(/\./g, '\\.')}\\b`, 'gi'))?.length ?? 0; if (hits) add(n, 3 + hits); }
  // "Go Digit" and "Digit" are one company; a longer name inside a shorter one isn't counted twice.
  for (const a of [...score.keys()]) for (const b of [...score.keys()]) if (a !== b && rx(a).test(b)) score.delete(a);
  const ranked = [...score.entries()].sort((x, y) => y[1] - x[1]);
  if (ranked.length) return { insurer: ranked[0][0], sure: ranked[0][1] >= 5 && (ranked.length === 1 || ranked[0][1] >= 2 * ranked[1][1]) };
  const legal = t.match(/\b([A-Z][A-Za-z&.\-]*(?:\s+[A-Z][A-Za-z&.\-]*){0,4}?)\s+(?:General\s+|Health\s+|Life\s+)?(?:Insurance|Assurance)\s+(?:Company|Co\.?)\b/)?.[1]?.replace(/\s+/g, ' ').trim();
  return { insurer: legal, sure: false };
}

/** The cover from the schedule's table: the column headed "Sum Insured" / "Sum Assured" (not the
 *  accidental-death sum, deductible, bonus or premium columns), first figure under it. Uses where each
 *  word sits on the page, the way a person reads a table. */
export function sumFromTable(cells: PdfCell[] | undefined): { amount: number; currency?: string } | undefined {
  return columnFigure(cells, /(^|\s)sum(\s|$)/i, /sum\s+(?:insured|assured)|sum\s+\S*\s*(?:insured|assured)/i, /death|accident|bonus|deductible|premium|previous|option|limit|%|up\s*to|upto|lakh|crore|max/i);
}

/** A top-up's deductible (the amount the base cover pays first), from its own column. */
export function deductibleFromTable(cells: PdfCell[] | undefined) {
  return columnFigure(cells, /deductible/i, /deductible/i, /bonus|sum\s+insured|%/i);
}

/** The first figure in a table column whose header matches. */
export function columnFigure(cells: PdfCell[] | undefined, word: RegExp, want: RegExp, reject: RegExp): { amount: number; currency?: string } | undefined {
  if (!cells?.length) return undefined;
  const near = (c: PdfCell, d: PdfCell, dy: number) => c.page === d.page && Math.abs(c.y - d.y) <= dy && c.x0 <= d.x1 + 4 && c.x1 >= d.x0 - 4;
  for (const h of cells) {
    // A section title ("Insured Person's Details & Sum Insured") is not a column heading.
    if (!word.test(h.s) || h.s.length > 40 || /details|&|\band\b/i.test(h.s)) continue;
    // A table about earlier policies (previous insurer, portability history) is never this policy's.
    if (cells.some(c => c.page === h.page && Math.abs(c.y - h.y) <= 14 && /previous|prior|earlier/i.test(c.s))) continue;
    const row = cells.filter(c => c.page === h.page && Math.abs(c.y - h.y) <= 7 && c.x0 > h.x1 + 4).sort((a, b) => a.x0 - b.x0);
    const rowFigure = () => { for (const c of row) { if (/[a-z]/i.test(c.s.replace(/\b(?:rs|inr|aed|usd|us\$)\b\.?|₹|\$/gi, '')) && /\d/.test(c.s) && !/^\s*(?:₹|rs\.?|inr|aed|usd)\s*[\d,.]+\s*$/i.test(c.s)) { if (/[a-z]{3}/i.test(c.s)) return undefined; continue; } const m = c.s.match(/^\s*(?:₹|rs\.?|inr|aed|usd)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{4,9}(?:\.\d+)?)\b/i); if (m && Number(m[1].replace(/,/g, '')) >= 1000) return Number(m[1].replace(/,/g, '')); if (/[a-z]{3}/i.test(c.s)) return undefined; } return undefined; };
    // A sideways table ("Sum Insured (₹)#   1000000"): the label alone says what the row is.
    if (want.test(h.s) && !reject.test(h.s)) { const v = rowFigure(); if (v != null) return { amount: v, currency: currencyNear(h.s) }; }
    // The header stack: the words just above and below in the same column ("Sum / Insured / (Rs.)#").
    // The heading's own words (figures in the rows below are not part of it).
    const stack = cells.filter(c => c !== h && c.s.length < 40 && /[a-z]{2}/i.test(c.s) && !/\d{3}/.test(c.s) && near(c, h, 30) && c.y <= h.y + 16).sort((a, b) => b.y - a.y);
    const head = [h, ...stack].sort((a, b) => b.y - a.y).map(c => c.s).join(' ');
    if (!want.test(head) || reject.test(head)) continue;
    { const v = rowFigure(); if (v != null) return { amount: v, currency: currencyNear(head) }; }
    const x0 = Math.min(h.x0, ...stack.map(c => c.x0)) - 10, x1 = Math.max(h.x1, ...stack.map(c => c.x1)) + 10;
    const bottom = Math.min(h.y, ...stack.map(c => c.y));
    // Figures below the header, top to bottom, until the table ends (a line of running text).
    const below = cells.filter(c => c.page === h.page && c.y < bottom - 2 && c.y > bottom - 220).sort((a, b) => b.y - a.y);
    for (const c of below) {
      if (c.x1 - c.x0 > 300 && /[a-z]{4}/i.test(c.s)) break;
      // Only figures standing alone in their cell: "Upto ₹ 5000 per Hospitalization" is a limit in a
      // sentence, and a code of letters and digits (a passport or member number) is not a figure at all.
      if (/[a-z]/i.test(c.s.replace(/\b(?:rs|inr|aed|usd|us\$)\b\.?|₹|\$/gi, ''))) continue;
      // A cell can hold more than one figure ("2500000 1000000"): place each by its share of the width.
      for (const m of c.s.matchAll(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{4,9}(?:\.\d+)?/g)) {
        const mid = c.x0 + ((m.index! + m[0].length / 2) / c.s.length) * (c.x1 - c.x0);
        const v = Number(m[0].replace(/,/g, ''));
        if (mid >= x0 && mid <= x1 && v >= 1000 && !/^(19|20)\d{2}$/.test(m[0])) return { amount: v, currency: currencyNear(head) };
      }
    }
  }
  return undefined;
}

/** The name people use for an insurer: legal suffixes off, capitals tidied ("ORIENT INSURANCE P J S C" → "Orient Insurance"). */
export function insurerName(v: string): string {
  let n = v.replace(/\b(?:P\.?\s?J\.?\s?S\.?\s?C\.?|PJSC|P\.?S\.?C\.?|LLC|L\.L\.C|Ltd\.?|Limited|Pvt\.?|Private|Inc\.?)\s*$/gi, '').replace(/\s+(?:General\s+|Health\s+|Life\s+)?(?:Insurance|Assurance)\s+(?:Company|Co\.?)\s*$/i, '').replace(/[\s,.-]+$/, '').trim();
  n = n.replace(/\b(?:P\s?J\s?S\s?C)\b/gi, '').trim();
  // ALL-CAPS names in ordinary case; short words stay as printed (acronyms: HDFC, AIG, ADNIC).
  if (n === n.toUpperCase() && /[A-Z]{6}/.test(n)) n = n.split(' ').map(w => (w.length > 5 ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');
  return n || v;
}

function after(t: string, re: RegExp): string | undefined {
  const lines = t.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const v = lines[i].slice(m.index! + m[0].length).replace(/^[\s:\-.#]+/, '').split(/\s{3,}/)[0].trim();
    if (v) return v;
    const nx = lines[i + 1]?.trim();
    if (nx) return nx.split(/\s{3,}/)[0];
  }
  return undefined;
}

/** The currency a figure is printed in, from its heading or the figure itself: "Premium Details (₹)",
 *  "Sum Insured (US$)", "Rs. 2456". Some insurers' rupee sign comes out of the PDF as "`". */
function currencyNear(s: string): string | undefined {
  if (/\((?:`|₹|rs\.?|inr)\)|₹|\brs\.?\s*\d|\binr\b/i.test(s)) return 'INR';
  if (/us\$|\(usd\)|\busd\b|\$\s*\d/i.test(s)) return 'USD';
  if (/\baed\b|dirham|\bdhs?\b/i.test(s)) return 'AED';
  if (/€|\beur\b/i.test(s)) return 'EUR';
  if (/£|\bgbp\b/i.test(s)) return 'GBP';
  return undefined;
}
const NOT_A_NAME = /^(details?|name|relationship|of|the|and|to|as|per|n\.?a\.?|nil|none|-+|proposer|insured|self)$/i;
const cleanName = (v?: string) => { if (v && !/^[A-Z(]/.test(v.trim())) return undefined; const n = v?.replace(/[^A-Za-z .,'()]/g, ' ').replace(/\s+/g, ' ').trim(); return n && n.length > 2 && n.length < 60 && !NOT_A_NAME.test(n) && !n.split(' ').every(w => NOT_A_NAME.test(w)) ? n : undefined; };

/** Bumped when the reader improves: saved policies are checked again against their files. */
export const POLICY_V = 5;

/** Is this amount printed in the document as a figure of its own (not only inside a code such as a
 *  passport "Z2246893" or a member ID)? */
export function printedAsFigure(text: string, v: number): boolean {
  const forms = new Set([String(v), v.toLocaleString('en-IN'), v.toLocaleString('en-US'), v.toFixed(2), v.toLocaleString('en-IN', { minimumFractionDigits: 2 }), v.toLocaleString('en-US', { minimumFractionDigits: 2 })]);
  return [...forms].some(f => new RegExp(`(?<![A-Za-z0-9.,])${f.replace(/[.,]/g, m => `\\${m}`)}(?![0-9]|[.,][0-9])`).test(text));
}

export function readPolicy(text: string, cells?: PdfCell[]): Partial<Policy> { return readPolicyChecked(text, cells).policy; }

/** The policy, and which of its values were read from the document's structure (and can be trusted over
 *  another reading): the issuer by its legal name / domain, the cover from the Sum Insured column. */
export function readPolicyChecked(text: string, cells?: PdfCell[]): { policy: Partial<Policy>; sure: ('insurer' | 'sumInsured')[] } {
  const t = text.slice(0, 20000);
  const sure: ('insurer' | 'sumInsured')[] = [];
  // The kind, from what the policy covers (footer words like the regulator's "Registration No" don't count).
  const kind: Policy['kind'] = /travel\s+(?:insurance|explorer|guard|policy)|trip\s+(?:type|guard|cancellation)|countries\s+of\s+visit|overseas\s+travel|passport\s+no/i.test(t) ? 'travel'
    : /motor|vehicle|car\s+insurance|two[\s-]wheeler|chassis|engine\s+no|\bidv\b|registration\s+no\.?\s+of\s+(?:the\s+)?vehicle/i.test(t) ? 'motor'
    : /term\s+(?:plan|insurance|life)/i.test(t) ? 'term'
    : /health|mediclaim|hospitali[sz]ation|floater/i.test(t) ? 'health'
    : /home|householder|fire\s+insurance|property/i.test(t) ? 'home'
    : /life\s+(?:insurance|assured)|maturity\s+benefit/i.test(t) ? 'life' : 'other';
  // A known insurer, else the company's legal name as printed ("Test Ergo General Insurance Company Limited").
  const iss = issuerOf(text.slice(0, 60000));
  const insurer = iss.insurer ? insurerName(iss.insurer) : undefined;
  if (iss.sure) sure.push('insurer');
  // "Policy No. :3367 2093 4677 0900 000" (spaces kept as printed), "Policy Number: P/123/2026".
  const pn = t.match(/policy\s*(?:no|number|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9 /\-]{5,40}?)(?=\s{2,}|\n|$)/i)?.[1]?.trim();
  const policyNo = pn && /\d{4}/.test(pn) ? pn : after(t, /policy\s*(?:no|number|#)\.?/i)?.match(/[A-Z0-9][A-Z0-9/\-]{5,30}/i)?.[0];
  // Premium: the final "Total Premium" line (after taxes and discounts), in the premium section's currency.
  const premLines = [...t.matchAll(/(?:total\s+premium(?:\s+payable|\s+paid|\s*\([^)]*\))?|premium\s+(?:amount|payable|paid)|(?:annual|gross)\s+premium|amount\s+paid)[^\n\d]{0,40}?([\d,]+(?:\.\d{1,2})?)\s*(?:\n|$)/gi)];
  const premAmt = premLines.length ? Number(premLines[premLines.length - 1][1].replace(/,/g, '')) : undefined;
  const premSection = t.match(/premium\s+details[^\n]{0,40}/i)?.[0] ?? (premLines.length ? t.slice(Math.max(0, premLines[premLines.length - 1].index! - 200), premLines[premLines.length - 1].index! + 80) : '');
  const premOld = premAmt == null ? (() => { const v = after(t, /total\s+premium(?:\s+payable|\s+paid)?|premium\s+(?:amount|payable|paid)|(?:annual|gross)\s+premium/i); return v ? parseMoney(v, '') : undefined; })() : undefined;
  const premium = premAmt ?? premOld?.amount;
  // The premium's currency from its heading; else the currency the document's amounts are written in
  // (a UAE schedule in dirhams is AED even where a figure stands bare).
  const docCur = /\baed\b|dirham|\bdhs?\b|u\.?a\.?e\b|united\s+arab\s+emirates|p\.?\s?j\.?\s?s\.?\s?c\b/i.test(t) && !/₹|\brs\.?\s*\d|\binr\b|rupees/i.test(t) ? 'AED' : dominantCurrency(t);
  const currency = currencyNear(premSection) ?? (premOld?.currency || undefined) ?? (premium != null ? docCur : undefined);
  // Sum insured: "Sum Insured: $50000", or a table headed "Sum Insured (USD)" with the figure below.
  // A benefit's own limit ("1% of sum insured; max. upto Rs.10,000 per policy") is not the cover.
  const SUBLIMIT = /%|max|upto|up\s+to|limit|per\s|of\s+(?:the\s+)?(?:previous\s+)?$|previous|option|excluding|deductible/i;
  // A vehicle's cover is its IDV (Insured Declared Value): its "Total IDV" figure; the "Sum Insured"
  // lines of a motor policy belong to add-on covers (personal accident, passengers).
  const idvText = t.match(/(?:vehicle\s+idv(?:\s+on\s+renewal)?|year\s*1\s+idv|total\s+idv(?:\s*\(₹\))?|insured[’']?s?\s+declared\s+value(?:\s*\(idv\))?)\s*[:\-]?\s*(?:₹|rs\.?)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d{5,9}(?:\.\d+)?)/i);
  const motorIdv = kind === 'motor' ? (columnFigure(cells, /idv/i, /total\s+idv/i, /accessor|kit|trailer|electrical|year/i) ?? (idvText ? { amount: Math.round(Number(idvText[1].replace(/,/g, ''))), currency: 'INR' } : undefined)) : undefined;
  const table = motorIdv ?? (kind === 'motor' ? undefined : sumFromTable(cells));
  const sumHead = table ? undefined : [...t.matchAll(/sum\s+(?:insured|assured)\s*(\([^)]{1,8}\))?([^\n\d$₹]{0,20}?)(US\$|\$|₹|Rs\.?|INR|USD|AED)?\s*([\d,]{3,})(?![\d.])/gi)]
    .find(m => !SUBLIMIT.test(m[2]) && !SUBLIMIT.test(t.slice(Math.max(0, m.index! - 30), m.index!)) && Number(m[4].replace(/,/g, '')) >= 1000);
  let sumInsured = table?.amount ?? (sumHead ? Number(sumHead[4].replace(/,/g, '')) : undefined);
  let sumInsuredCurrency = table ? table.currency : sumHead ? currencyNear(`${sumHead[1] ?? ''} ${sumHead[3] ?? ''}`) : undefined;
  if (table) sure.push('sumInsured');
  // A vehicle's cover is its IDV (Insured Declared Value).
  if (kind === 'motor' && !motorIdv) sumInsured = undefined;
  if (!sumInsured && kind === 'motor') { const idv = t.match(/(?:\bidv\b|insured\s+declared\s+value)[^\n\d]{0,40}?([\d,]{4,})(?:\.\d{1,2})?/i); if (idv) sumInsured = Number(idv[1].replace(/,/g, '')); }
  if (!sumInsured) {
    const head = t.match(/sum\s*\n?\s*insured\s*\((US\$|USD|INR|₹|Rs\.?|AED)\)/i) ?? t.match(/insured\s*\((US\$|USD|INR|₹|AED)\)/i);
    if (head) {
      const after = t.slice(head.index!, head.index! + 600).split(/\n/).slice(1).join(' ');
      const n = after.match(/\b(\d{1,3}(?:,\d{3})+|\d{4,7})\b(?![\/\d])/);
      if (n) { sumInsured = Number(n[1].replace(/,/g, '')); sumInsuredCurrency = currencyNear(`(${head[1]})`); }
    }
  }
  // A figure printed bare ("Sum Insured opted: 50000") takes the currency of the cover table's heading.
  if (sumInsured && !sumInsuredCurrency) sumInsuredCurrency = currencyNear(t.match(/sum\s*\n?\s*insured\s*\((?:US\$|USD|INR|₹|Rs\.?|AED|EUR|GBP)\)/i)?.[0] ?? '');
  // Period: "from 10/01/2026 to 09/01/2027", separate start / end labels, or a "Start date  End date" row.
  const periodLine = t.match(/(?:policy\s+period|period\s+of\s+insurance|period\s+of\s+cover|travel\s+duration)[^\n]{0,160}(?:\n[^\n]{0,160}){0,2}/i)?.[0] ?? '';
  let pd = allDates(periodLine).filter((d, i, a) => i === 0 || d.date > a[0].date);
  // A "Valid From / Valid Till" table: the first line carrying a start and an end a month to ten years apart.
  if (pd.length < 2) for (const line of t.split('\n').slice(0, 200)) {
    const ds = allDates(line);
    if (ds.length >= 2 && ds[1].date > ds[0].date) { const gap = (Date.parse(ds[1].date) - Date.parse(ds[0].date)) / 864e5; if (gap >= 28 && gap <= 3700) { pd = ds; break; } }
  }
  const rowDates = (() => { const i = t.search(/start\s+date\s+end\s+date/i); return i < 0 ? [] : allDates(t.slice(i, i + 200)); })();
  const labelled = (re: RegExp) => allDates(t.slice(Math.max(0, t.search(re)), Math.max(0, t.search(re)) + 160))[0]?.date;
  const start = pd[0]?.date ?? rowDates[0]?.date ?? (t.search(/(?:policy\s+)?(?:start|commencement|inception|risk\s+start)\s+date|date\s+of\s+commencement|from\s+date/i) >= 0 ? labelled(/(?:policy\s+)?(?:start|commencement|inception|risk\s+start)\s+date|date\s+of\s+commencement|from\s+date/i) : undefined);
  const endRe = /(?:policy\s+)?(?:end|expiry|maturity)\s+date|expiry\s+date|to\s+date|renewal\s+date|next\s+(?:premium\s+)?due\s+date|valid\s+(?:till|until|upto)/i;
  let renewal: string | undefined = pd[1]?.date ?? rowDates[1]?.date ?? (t.search(endRe) >= 0 ? labelled(endRe) : undefined);
  if (renewal && start && renewal <= start) renewal = allDates(t.slice(Math.max(0, t.search(endRe)), Math.max(0, t.search(endRe)) + 300)).map(d => d.date).find(d => d > start);
  // Who holds the policy, by its label (in order of how specific it is). A label needs its colon, so a
  // table heading ("Insured Persons Details:") is not taken for a name.
  const insured = [/policy\s*holder[’']?s?\s+name\s*:/i, /proposer[’']?s?\s+name\s*:/i, /name\s+of\s+(?:the\s+)?(?:insured|proposer|life\s+assured|policy\s*holder)\s*:?/i, /insured\s+(?:person[’']?s?\s+)?name\s*:/i, /customer\s+name\s*:/i, /name\s*\(registered\s+owner[^)]*\)\s*:/i, /^\s*name\s+of\s*:/im, /^\s*name\s*:/im, /^\s*name\s{2,}/im]
    .map(re => cleanName(after(t, re)?.replace(/^(?:mr|mrs|ms|dr|miss)\.?\s+/i, ''))).find(Boolean);
  const nominee = cleanName(after(t, /nominee(?:\s+name)?\s*[:\-]/i));
  const frequency: Policy['frequency'] | undefined = /single\s+premium|premium\s+frequency\s*[:\-]?\s*single|single\s+trip/i.test(t) ? 'single' : /monthly\s+(?:mode|premium)|mode\s*[:\-]?\s*monthly/i.test(t) ? 'monthly' : /quarterly/i.test(t) ? 'quarterly' : /half[\s-]yearly/i.test(t) ? 'half-yearly' : premium ? 'yearly' : undefined;
  const helpline = t.match(/(?:toll[\s-]?free|helpline|claims?)[^\n]{0,30}?(\+?\d[\d -]{8,14}\d)/i)?.[1]?.replace(/\s+/g, ' ');
  // The plan's own name, and a top-up's deductible: shown with the policy.
  const plan = [after(t, /(?:product|plan)\s+name\s*:/i)?.replace(/\s{2,}.*$/, '').slice(0, 60)].find(v => v && !/:\s*$|details|duty|^\W*$/i.test(v));
  const ded = deductibleFromTable(cells);
  const extra = [...(plan ? [{ label: 'Plan', value: plan }] : []), ...(ded ? [{ label: 'Deductible', value: `${ded.currency === 'INR' || !ded.currency ? '₹' : ded.currency + ' '}${ded.amount.toLocaleString(ded.currency && ded.currency !== 'INR' ? 'en' : 'en-IN')}` }] : [])];
  const policy: Partial<Policy> = {
    kind, insurer, policyNo, insured, sumInsured, sumInsuredCurrency: sumInsuredCurrency !== currency ? sumInsuredCurrency : undefined,
    premium, currency: currency ?? sumInsuredCurrency, frequency, start, renewal, nominee, agent: helpline, ...(extra.length ? { extra } : {})
  };
  return { policy, sure };
}
