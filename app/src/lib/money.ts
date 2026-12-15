// Multi-currency amounts. Items keep their original currency (USD, AED, …); dashboards
// convert to INR with daily reference rates served by the relay (fallback table below).

export interface Money { amount: number; currency: string }

// Symbols / codes → ISO currency. Order matters: longer, more specific tokens first.
const TOKENS: [RegExp, string][] = [
  [/US\$|USD|US\s?dollars?/i, 'USD'],
  [/S\$|SGD/i, 'SGD'], [/A\$|AUD/i, 'AUD'], [/C\$|CAD/i, 'CAD'], [/HK\$|HKD/i, 'HKD'],
  [/AED|Dhs?\.?|DH\b|د\.إ/i, 'AED'], [/SAR|﷼/i, 'SAR'], [/QAR/i, 'QAR'], [/OMR/i, 'OMR'], [/KWD/i, 'KWD'], [/BHD/i, 'BHD'],
  [/EUR|€/i, 'EUR'], [/GBP|£/i, 'GBP'], [/JPY|¥/i, 'JPY'], [/CHF/i, 'CHF'],
  [/₹|Rs\.?|INR|Rupees?/i, 'INR'],
  [/\$/i, 'USD']
];
const TOKEN_SRC = '(US\\$|S\\$|A\\$|C\\$|HK\\$|USD|SGD|AUD|CAD|HKD|AED|Dhs?\\.?|د\\.إ|SAR|QAR|OMR|KWD|BHD|EUR|€|GBP|£|JPY|¥|CHF|₹|Rs\\.?|INR|\\$)';
const NUM_SRC = '([0-9]{1,3}(?:,[0-9]{2,3})+(?:\\.[0-9]{1,3})?|[0-9]+(?:\\.[0-9]{1,3})?)';
const BEFORE = new RegExp(`${TOKEN_SRC}\\s?${NUM_SRC}(?:\\s?/-)?`, 'i');
const AFTER = new RegExp(`${NUM_SRC}\\s?(USD|SGD|AUD|CAD|AED|SAR|QAR|OMR|KWD|BHD|EUR|GBP|JPY|CHF|INR)\\b`, 'i');
const ALL = new RegExp(`${TOKEN_SRC}\\s?${NUM_SRC}|${NUM_SRC}\\s?(USD|SGD|AUD|CAD|AED|SAR|QAR|OMR|KWD|BHD|EUR|GBP|JPY|CHF|INR)\\b`, 'gi');

export function currencyOf(token: string): string {
  for (const [re, c] of TOKENS) if (re.test(token)) return c;
  return 'INR';
}

const toNum = (s: string) => Number(s.replace(/,/g, ''));

/** First money value in a string, with its currency. */
export function parseMoney(s: string, fallbackCurrency = 'INR'): Money | undefined {
  const a = s.match(BEFORE);
  const b = s.match(AFTER);
  const ai = a?.index ?? Infinity, bi = b?.index ?? Infinity;
  if (a && ai <= bi) return { amount: toNum(a[2]), currency: currencyOf(a[1]) };
  if (b) return { amount: toNum(b[1]), currency: currencyOf(b[2]) };
  // Bare decimal (e.g. table cell "12,345.00") — assume fallback currency.
  const bare = s.match(/^\s*[:\-]?\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[0-9]+\.[0-9]{2})\b/);
  if (bare) return { amount: toNum(bare[1]), currency: fallbackCurrency };
  return undefined;
}

/** Every money value in a text (used to find the largest total when no label matches). */
export function allMoney(s: string): Money[] {
  const out: Money[] = [];
  for (const m of s.matchAll(ALL)) {
    if (m[1]) out.push({ amount: toNum(m[2]), currency: currencyOf(m[1]) });
    else out.push({ amount: toNum(m[3]), currency: currencyOf(m[4]) });
  }
  return out.filter(x => Number.isFinite(x.amount) && x.amount > 0);
}

/** Dominant currency of a document (most frequent token). */
/** The currency of the country a sender's domain belongs to (estatements@mawarid.ae → AED). */
export function senderCurrency(from?: string): string | undefined {
  const dom = (from?.match(/@([^>\s]+)/)?.[1] ?? from ?? '').toLowerCase().replace(/[>\s].*$/, '');
  const tld = dom.split('.').pop() ?? '';
  return ({ ae: 'AED', sa: 'SAR', qa: 'QAR', om: 'OMR', kw: 'KWD', bh: 'BHD', sg: 'SGD', uk: 'GBP', in: 'INR' } as Record<string, string>)[tld]
    ?? (/(emiratesnbd|mashreq|rakbank|bankfab|adcb|adib|dib\.ae|cbd\.ae|wio|liv\.me|deem|mawarid|dewa|etisalat|\bdu\.ae|taqa|addc|sewa|fewa|salik|noon\.com|talabat|careem|starcinemas|platinumlist)/.test(dom) ? 'AED' : undefined);
}

export function dominantCurrency(s: string, from?: string): string {
  const counts = new Map<string, number>();
  for (const m of allMoney(s)) counts.set(m.currency, (counts.get(m.currency) ?? 0) + 1);
  // Column headings like "Debit in AED" also tell us the currency when amounts are bare numbers.
  for (const m of s.matchAll(/\b(?:in|amount\s*\(?|currency\s*:?)\s*(AED|USD|INR|EUR|GBP|SAR|QAR|OMR|KWD|BHD|SGD)\b/gi)) counts.set(m[1].toUpperCase(), (counts.get(m[1].toUpperCase()) ?? 0) + 2);
  if (!counts.size && /\b(UAE|Dubai|Abu Dhabi|Sharjah|dirham)\b|درهم/i.test(s)) counts.set('AED', 1);
  // Bare numbers everywhere: the sender's country decides (a .ae bank bills in dirhams), not a default.
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? senderCurrency(from) ?? 'INR';
}

// ---------- Formatting & conversion ----------

export function fmtMoney(amount: number | undefined, currency = 'INR', opts: { compact?: boolean; decimals?: number } = {}): string {
  if (amount == null || !Number.isFinite(amount)) return '—';
  if (currency === 'INR') {
    if (opts.compact && Math.abs(amount) >= 1e5) return Math.abs(amount) >= 1e7 ? `₹${(amount / 1e7).toFixed(2)} Cr` : `₹${(amount / 1e5).toFixed(2)} L`;
    return '₹' + amount.toLocaleString('en-IN', { maximumFractionDigits: opts.decimals ?? 0, minimumFractionDigits: opts.decimals ?? 0 });
  }
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: opts.decimals ?? 2, minimumFractionDigits: opts.decimals ?? (Number.isInteger(amount) ? 0 : 2) }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString('en')}`;
  }
}

/** INR per 1 unit of currency. Approximate fallback; live rates replace these via the relay. */
export const FALLBACK_INR_PER: Record<string, number> = {
  INR: 1, USD: 92.6, EUR: 107, GBP: 123, AED: 25.2, SAR: 24.7, QAR: 25.4, OMR: 240, KWD: 301, BHD: 246,
  SGD: 71.5, AUD: 61.4, CAD: 66, HKD: 11.9, JPY: 0.6, CHF: 115
};

export interface FxTable { inrPer: Record<string, number>; at: string; source: 'live' | 'fallback' }

export const fallbackFx = (): FxTable => ({ inrPer: FALLBACK_INR_PER, at: '', source: 'fallback' });

export function toINR(amount: number | undefined, currency: string | undefined, fx: FxTable | undefined): number {
  if (!amount) return 0;
  const c = currency ?? 'INR';
  if (c === 'INR') return amount;
  const rate = fx?.inrPer[c] ?? FALLBACK_INR_PER[c];
  return rate ? amount * rate : amount;
}

/** Currencies the app can show everything in (Settings → Display currency). */
export const BASE_CURRENCIES: [string, string][] = [
  ['INR', 'Indian rupee'], ['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'], ['AED', 'UAE dirham'], ['SAR', 'Saudi riyal'],
  ['QAR', 'Qatari riyal'], ['OMR', 'Omani rial'], ['KWD', 'Kuwaiti dinar'], ['BHD', 'Bahraini dinar'], ['SGD', 'Singapore dollar'],
  ['AUD', 'Australian dollar'], ['CAD', 'Canadian dollar'], ['HKD', 'Hong Kong dollar'], ['JPY', 'Japanese yen'], ['CHF', 'Swiss franc']
];

/** An amount in the display currency (INR unless changed in Settings). */
export function toBase(amount: number | undefined, currency: string | undefined, fx: FxTable | undefined, base = 'INR'): number {
  const inr = toINR(amount, currency, fx);
  if (base === 'INR') return inr;
  const rate = fx?.inrPer[base] ?? FALLBACK_INR_PER[base];
  return rate ? inr / rate : inr;
}
/** A rupee sum (e.g. a snapshot total) in the display currency. */
export const fromINR = (inr: number, fx: FxTable | undefined, base = 'INR') => toBase(inr, 'INR', fx, base);

/** Parses the relay's /v1/market/fx payload ({ base: 'INR', rates: { USD: 0.0113, … } }). */
export function fxFromRates(payload: { rates: Record<string, number>; time?: string }): FxTable {
  const inrPer: Record<string, number> = { INR: 1 };
  for (const [k, v] of Object.entries(payload.rates)) if (v > 0) inrPer[k] = 1 / v;
  return { inrPer, at: payload.time ?? new Date().toISOString(), source: 'live' };
}

/** Amounts kept per currency (AED stays AED), e.g. { AED: 627.15, INR: 1200 }. */
export type Totals = Record<string, number>;
export function addTotal(t: Totals, amount: number | undefined, currency = 'INR', factor = 1): Totals {
  if (amount) t[currency] = (t[currency] ?? 0) + amount * factor;
  return t;
}
export function totalsIn(t: Totals, fx: FxTable | undefined, base = 'INR'): number {
  return Object.entries(t).reduce((s, [c, v]) => s + toBase(v, c, fx, base), 0);
}
export function totalsINR(t: Totals, fx: FxTable | undefined): number {
  return Object.entries(t).reduce((s, [c, v]) => s + toINR(v, c, fx), 0);
}
/** Currencies in a total, largest (by rupee value) first. */
export function totalsOrder(t: Totals, fx: FxTable | undefined): [string, number][] {
  return Object.entries(t).filter(([, v]) => v).sort((a, b) => toINR(b[1], b[0], fx) - toINR(a[1], a[0], fx));
}
