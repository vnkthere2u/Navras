// Reads the key facts of an insurance policy schedule (any insurer): policy number, insurer,
// type, insured, sum insured, premium, period/renewal date and nominee.

import { allDates } from './extract';
import { parseMoney } from '../money';
import type { Policy } from '../types';

const INSURERS = ['LIC', 'Star Health', 'HDFC ERGO', 'HDFC Life', 'ICICI Lombard', 'ICICI Prudential', 'Niva Bupa', 'Max Bupa', 'Care Health', 'Tata AIG', 'Tata AIA', 'Bajaj Allianz', 'SBI Life', 'SBI General', 'Max Life', 'Axis Max Life', 'Go Digit', 'Digit', 'Acko', 'Aditya Birla', 'Kotak', 'New India Assurance', 'United India', 'National Insurance', 'Oriental Insurance', 'Reliance General', 'Royal Sundaram', 'Cholamandalam', 'IFFCO Tokio', 'ManipalCigna', 'Future Generali', 'PNB MetLife', 'Edelweiss', 'Bharti AXA', 'Daman', 'AXA', 'Orient Insurance', 'Allianz', 'Bupa', 'Cigna'];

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
const cleanName = (v?: string) => { const n = v?.replace(/[^A-Za-z .,'()]/g, ' ').replace(/\s+/g, ' ').trim(); return n && n.length > 2 && n.length < 60 && !NOT_A_NAME.test(n) && !n.split(' ').every(w => NOT_A_NAME.test(w)) ? n : undefined; };

export function readPolicy(text: string): Partial<Policy> {
  const t = text.slice(0, 20000);
  // The kind, from what the policy covers (footer words like the regulator's "Registration No" don't count).
  const kind: Policy['kind'] = /travel\s+(?:insurance|explorer|guard|policy)|trip\s+(?:type|guard|cancellation)|countries\s+of\s+visit|overseas\s+travel|passport\s+no/i.test(t) ? 'travel'
    : /motor|vehicle|car\s+insurance|two[\s-]wheeler|chassis|engine\s+no|\bidv\b|registration\s+no\.?\s+of\s+(?:the\s+)?vehicle/i.test(t) ? 'motor'
    : /term\s+(?:plan|insurance|life)/i.test(t) ? 'term'
    : /health|mediclaim|hospitali[sz]ation|floater/i.test(t) ? 'health'
    : /home|householder|fire\s+insurance|property/i.test(t) ? 'home'
    : /life\s+(?:insurance|assured)|maturity\s+benefit/i.test(t) ? 'life' : 'other';
  // A known insurer, else the company's legal name as printed ("Test Ergo General Insurance Company Limited").
  const insurer = INSURERS.find(n => new RegExp(`\\b${n.replace(/ /g, '\\s+')}\\b`, 'i').test(t))
    ?? t.match(/\b([A-Z][A-Za-z&.\-]*(?:\s+[A-Z][A-Za-z&.\-]*){0,4}?)\s+(?:General\s+|Health\s+|Life\s+)?(?:Insurance|Assurance)\s+(?:Company|Co\.?)\b/)?.[1]?.replace(/\s+/g, ' ').trim();
  // "Policy No. :3367 2093 4677 0900 000" (spaces kept as printed), "Policy Number: P/123/2026".
  const pn = t.match(/policy\s*(?:no|number|#)\.?\s*[:\-]?\s*([A-Z0-9][A-Z0-9 /\-]{5,40}?)(?=\s{2,}|\n|$)/i)?.[1]?.trim();
  const policyNo = pn && /\d{4}/.test(pn) ? pn : after(t, /policy\s*(?:no|number|#)\.?/i)?.match(/[A-Z0-9][A-Z0-9/\-]{5,30}/i)?.[0];
  // Premium: the final "Total Premium" line (after taxes and discounts), in the premium section's currency.
  const premLines = [...t.matchAll(/(?:total\s+premium(?:\s+payable|\s+paid|\s*\([^)]*\))?|premium\s+(?:amount|payable|paid)|(?:annual|gross)\s+premium|amount\s+paid)[^\n\d]{0,40}?([\d,]+(?:\.\d{1,2})?)\s*(?:\n|$)/gi)];
  const premAmt = premLines.length ? Number(premLines[premLines.length - 1][1].replace(/,/g, '')) : undefined;
  const premSection = t.match(/premium\s+details[^\n]{0,40}/i)?.[0] ?? (premLines.length ? t.slice(Math.max(0, premLines[premLines.length - 1].index! - 200), premLines[premLines.length - 1].index! + 80) : '');
  const premOld = premAmt == null ? (() => { const v = after(t, /total\s+premium(?:\s+payable|\s+paid)?|premium\s+(?:amount|payable|paid)|(?:annual|gross)\s+premium/i); return v ? parseMoney(v, '') : undefined; })() : undefined;
  const premium = premAmt ?? premOld?.amount;
  const currency = currencyNear(premSection) ?? (premOld?.currency || undefined);
  // Sum insured: "Sum Insured: $50000", or a table headed "Sum Insured (USD)" with the figure below.
  const sumHead = t.match(/sum\s+(?:insured|assured)\s*(\([^)]{1,8}\))?[^\n\d$₹]{0,20}?(US\$|\$|₹|Rs\.?|INR|USD|AED)?\s*([\d,]{3,})(?![\d.])/i);
  let sumInsured = sumHead ? Number(sumHead[3].replace(/,/g, '')) : undefined;
  let sumInsuredCurrency = sumHead ? currencyNear(`${sumHead[1] ?? ''} ${sumHead[2] ?? ''}`) : undefined;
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
  const periodLine = t.match(/(?:policy\s+period|period\s+of\s+insurance|period\s+of\s+cover|travel\s+duration)[^\n]{0,160}/i)?.[0] ?? '';
  const pd = allDates(periodLine);
  const rowDates = (() => { const i = t.search(/start\s+date\s+end\s+date/i); return i < 0 ? [] : allDates(t.slice(i, i + 200)); })();
  const labelled = (re: RegExp) => allDates(t.slice(Math.max(0, t.search(re)), Math.max(0, t.search(re)) + 160))[0]?.date;
  const start = pd[0]?.date ?? rowDates[0]?.date ?? (t.search(/(?:policy\s+)?(?:start|commencement|inception|risk\s+start)\s+date|date\s+of\s+commencement|from\s+date/i) >= 0 ? labelled(/(?:policy\s+)?(?:start|commencement|inception|risk\s+start)\s+date|date\s+of\s+commencement|from\s+date/i) : undefined);
  const endRe = /(?:policy\s+)?(?:end|expiry|maturity)\s+date|expiry\s+date|to\s+date|renewal\s+date|next\s+(?:premium\s+)?due\s+date|valid\s+(?:till|until|upto)/i;
  let renewal: string | undefined = pd[1]?.date ?? rowDates[1]?.date ?? (t.search(endRe) >= 0 ? labelled(endRe) : undefined);
  if (renewal && start && renewal <= start) renewal = allDates(t.slice(Math.max(0, t.search(endRe)), Math.max(0, t.search(endRe)) + 300)).map(d => d.date).find(d => d > start);
  const insured = cleanName(after(t, /(?:name\s+of\s+(?:the\s+)?(?:insured|proposer|life\s+assured)|insured\s+(?:person|name)|proposer\s+name|policy\s*holder(?:'s)?\s+name)/i));
  const nominee = cleanName(after(t, /nominee(?:\s+name)?\s*[:\-]/i));
  const frequency: Policy['frequency'] | undefined = /single\s+premium|premium\s+frequency\s*[:\-]?\s*single|single\s+trip/i.test(t) ? 'single' : /monthly\s+(?:mode|premium)|mode\s*[:\-]?\s*monthly/i.test(t) ? 'monthly' : /quarterly/i.test(t) ? 'quarterly' : /half[\s-]yearly/i.test(t) ? 'half-yearly' : premium ? 'yearly' : undefined;
  const helpline = t.match(/(?:toll[\s-]?free|helpline|claims?)[^\n]{0,30}?((?:\+?\d[\d\s-]{8,14}\d))/i)?.[1]?.replace(/\s+/g, ' ');
  return {
    kind, insurer, policyNo, insured, sumInsured, sumInsuredCurrency: sumInsuredCurrency !== currency ? sumInsuredCurrency : undefined,
    premium, currency: currency ?? sumInsuredCurrency, frequency, start, renewal, nominee, agent: helpline
  };
}
