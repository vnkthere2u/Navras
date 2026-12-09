// Public market data (no user data ever sent). The device downloads the whole AMFI NAV file
// and matches ISINs locally, so the server never learns what a user holds.

import type { Holding } from './types';

export interface NavRow { schemeCode: string; isins: string[]; name: string; nav: number; date: string }

/** Parses AMFI NAVAll.txt. Columns are located from the header row, so both the 6-column
 *  layout and the newer 8-column one (with Plan / Option) work. */
export function parseAmfi(text: string): Map<string, NavRow> {
  const byKey = new Map<string, NavRow>();
  let col = { code: 0, isin1: 1, isin2: 2, name: 3, plan: -1, option: -1, nav: 4, date: 5 };
  for (const line of text.split(/\r?\n/)) {
    const p = line.split(';').map(s => s.trim());
    if (/^scheme code/i.test(p[0] ?? '')) {
      const find = (re: RegExp) => p.findIndex(h => re.test(h));
      col = { code: 0, isin1: find(/payout|growth/i), isin2: find(/reinvest/i), name: find(/scheme name/i), plan: find(/^plan$/i), option: find(/^option$/i), nav: find(/net asset value/i), date: find(/^date$/i) };
      continue;
    }
    if (p.length < 6 || !/^\d+$/.test(p[0])) continue;
    const nav = Number(p[col.nav]);
    if (!Number.isFinite(nav)) continue;
    const name = [p[col.name], col.plan >= 0 ? p[col.plan] : '', col.option >= 0 ? p[col.option] : ''].filter(Boolean).join(' - ');
    const row: NavRow = { schemeCode: p[col.code], isins: [p[col.isin1], p[col.isin2]].filter(x => /^IN/.test(x ?? '')), name, nav, date: p[col.date] };
    byKey.set(row.schemeCode, row);
    row.isins.forEach(i => byKey.set(i, row));
  }
  return byKey;
}

const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
/** "02-Dec-2026" (AMFI) / "2026-12-02" / "20261202" → "2026-12-02". */
export function isoDay(s?: string): string | undefined {
  if (!s) return undefined;
  let m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  if (m) return `${m[3]}-${MON[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
}

/** The weekday before an ISO date (exchange holidays aside) — the date a "previous close" refers to. */
export function prevWeekday(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** New price for a holding. The previous price comes from the price file when it has one;
 *  otherwise the stored price becomes the previous one when the date moves on. */
function priced(h: Holding, price: number, date: string | undefined, prev?: number, prevDate?: string): Holding {
  const day = isoDay(date);
  const old = isoDay(h.pricedAt);
  if (prev && prev > 0) return { ...h, price, pricedAt: day, priceSrc: 'market', prevPrice: prev, prevPricedAt: prevDate ?? (day ? prevWeekday(day) : undefined) };
  // The stored price can be "yesterday's" only if it came from a market price file — not from a
  // statement or sample data, whose prices are not that day's close.
  if (h.price != null && h.priceSrc === 'market' && old && day && day > old) return { ...h, price, pricedAt: day, priceSrc: 'market', prevPrice: h.price, prevPricedAt: old };
  // A previous price that did not come with market prices (statement, sample data) is dropped.
  if (h.priceSrc !== 'market' || (day && old && day > old)) return { ...h, price, pricedAt: day, priceSrc: 'market', prevPrice: undefined, prevPricedAt: undefined };
  return { ...h, price, pricedAt: day, priceSrc: 'market' };
}

/** Previous NAVs from the relay ("code;nav;date" per line). */
export function parsePrevNavs(text: string): Map<string, { nav: number; date: string }> {
  const m = new Map<string, { nav: number; date: string }>();
  for (const l of text.split(/\r?\n/)) {
    const [code, nav, date] = l.split(';').map(x => x?.trim());
    if (code && Number(nav) > 0 && date) m.set(code, { nav: Number(nav), date: isoDay(date)! });
  }
  return m;
}

export function revalue(holdings: Holding[], navs: Map<string, NavRow>, prevNavs?: Map<string, { nav: number; date: string }>): { holdings: Holding[]; updated: number } {
  let updated = 0;
  const out = holdings.map(h => {
    const row = (h.isin && navs.get(h.isin)) || (h.schemeCode && navs.get(h.schemeCode));
    if (!row) return h;
    updated++;
    const p = prevNavs?.get(row.schemeCode);
    const ok = p && isoDay(row.date) && p.date < isoDay(row.date)!;
    return { ...priced(h, row.nav, row.date, ok ? p!.nav : undefined, ok ? p!.date : undefined), schemeCode: row.schemeCode };
  });
  return { holdings: out, updated };
}

/** BSE close prices keyed by ISIN (relay /v1/market/equity). */
export interface EqPrice { close: number; date: string; symbol: string; prev?: number }
export function parseEquityCsv(csv: string): Map<string, EqPrice> {
  const m = new Map<string, EqPrice>();
  const lines = csv.split('\n');
  const head = lines[0].split(',').map(s => s.trim().toUpperCase());
  const iPrev = head.indexOf('PREV');
  for (const l of lines.slice(1)) {
    const c = l.split(',');
    const [isin, symbol, close, date] = c;
    if (isin && Number(close) > 0) m.set(isin, { close: Number(close), date: date?.trim(), symbol, prev: iPrev >= 0 && Number(c[iPrev]) > 0 ? Number(c[iPrev]) : undefined });
  }
  return m;
}

export function revalueEquity(holdings: Holding[], px: Map<string, EqPrice>): { holdings: Holding[]; updated: number } {
  let updated = 0;
  const out = holdings.map(h => {
    if (h.assetClass === 'mutual_fund' || !h.isin) return h;
    const p = px.get(h.isin);
    if (!p) return h;
    updated++;
    return { ...priced(h, p.close, p.date, p.prev), symbol: h.symbol ?? p.symbol };
  });
  return { holdings: out, updated };
}

export async function fetchEquity(relayUrl: string) {
  const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/market/equity`);
  if (!r.ok) throw new Error(`Stock prices unavailable (${r.status})`);
  return parseEquityCsv(await r.text());
}

export async function fetchPrevNavs(relayUrl: string) {
  try {
    const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/market/amfi-prev`);
    return r.ok ? parsePrevNavs(await r.text()) : undefined;
  } catch { return undefined; }
}

export async function fetchNavs(relayUrl: string): Promise<Map<string, NavRow>> {
  const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/market/amfi`);
  if (!r.ok) throw new Error(`NAV fetch failed (${r.status})`);
  return parseAmfi(await r.text());
}

/** XIRR via Newton-Raphson with bisection fallback. Flows: negative = invested, positive = value. */
export function xirr(flows: { date: string; amount: number }[]): number | undefined {
  if (flows.length < 2 || !flows.some(f => f.amount < 0) || !flows.some(f => f.amount > 0)) return undefined;
  const t0 = new Date(flows[0].date).getTime();
  const yrs = flows.map(f => (new Date(f.date).getTime() - t0) / (365 * 864e5));
  const npv = (r: number) => flows.reduce((s, f, i) => s + f.amount / Math.pow(1 + r, yrs[i]), 0);
  const d = (r: number) => flows.reduce((s, f, i) => s - (yrs[i] * f.amount) / Math.pow(1 + r, yrs[i] + 1), 0);
  let r = 0.1;
  for (let i = 0; i < 50; i++) {
    const v = npv(r), dv = d(r);
    if (Math.abs(v) < 1e-7) return r;
    if (!dv) break;
    const nr = r - v / dv;
    if (!Number.isFinite(nr) || nr <= -0.9999) break;
    r = nr;
  }
  let lo = -0.9999, hi = 10;
  if (npv(lo) * npv(hi) > 0) return undefined;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export function holdingValue(h: Holding): number {
  return h.price != null ? h.units * h.price : h.invested;
}

/**
 * The market day whose closing prices should be on the phone now. Exchanges publish the
 * day's close by ~7:30 pm IST, so the day rolls over at 8:30 pm IST; weekends map to Friday.
 */
export function marketDay(now = new Date()): string {
  const ist = new Date(+now + 5.5 * 3600e3 - 20.5 * 3600e3);
  while (ist.getUTCDay() === 0 || ist.getUTCDay() === 6) ist.setUTCDate(ist.getUTCDate() - 1);
  return ist.toISOString().slice(0, 10);
}

/** One holding's move between its last two closing prices, with the dates they are from. */
export interface DayMove { change: number; pct: number; on: string; from: string }
export function dayMove(h: Holding): DayMove | undefined {
  const on = isoDay(h.pricedAt);
  if (h.price == null || h.prevPrice == null || !h.prevPrice || !on) return undefined;
  const from = isoDay(h.prevPricedAt) ?? prevWeekday(on);
  return { change: h.units * (h.price - h.prevPrice), pct: h.price / h.prevPrice - 1, on, from };
}
/** Stocks and funds are priced on different days (funds' NAVs come out late at night), so each
 *  part says which day it is. A holding counts only if its move is one trading day on the part's latest date. */
export interface DayPart { kind: 'stocks' | 'funds'; on: string; from: string; change: number; pct: number; count: number; skipped: number }
export interface DayChange { change: number; pct: number; count: number; parts: DayPart[] }
const oneTradingDay = (from: string, on: string) => from < on && (Date.parse(on) - Date.parse(from)) / 864e5 <= 4;

export interface Returns {
  value: number;
  invested: number;            // cost of holdings with a known cost
  gain: number;
  gainPct?: number;
  day?: DayChange;
  annualised?: number;         // XIRR on holdings with full transaction history, only past 1 year
  annualisedNote: string;
  since?: string;              // first investment date (from transactions)
  pricesOn?: string;           // latest closing-price date used
}

/** Day's change, return since investment, and an annualised figure only where it is meaningful. */
export function portfolioReturns(holdings: Holding[], today = new Date().toISOString().slice(0, 10)): Returns {
  const value = holdings.reduce((s, h) => s + holdingValue(h), 0);
  const known = holdings.filter(h => !h.costUnknown && h.invested > 0);
  const invested = known.reduce((s, h) => s + h.invested, 0);
  const gain = known.reduce((s, h) => s + holdingValue(h), 0) - invested;

  // Day's change, per part (stocks / funds), each on its own latest closing date.
  const parts: DayPart[] = [];
  for (const kind of ['stocks', 'funds'] as const) {
    const group = holdings.filter(h => h.price != null && (kind === 'funds' ? h.assetClass === 'mutual_fund' : h.assetClass !== 'mutual_fund'));
    const on = group.map(h => isoDay(h.pricedAt) ?? '').sort().pop();
    if (!on) continue;
    let change = 0, prevValue = 0, count = 0;
    const froms = new Map<string, number>();
    for (const h of group) {
      const m = dayMove(h);
      if (!m || m.on !== on || !oneTradingDay(m.from, m.on)) continue;
      change += m.change; prevValue += h.units * h.prevPrice!; count++;
      froms.set(m.from, (froms.get(m.from) ?? 0) + 1);
    }
    if (!count) continue;
    const from = [...froms.entries()].sort((a, b) => b[1] - a[1])[0][0];
    parts.push({ kind, on, from, change, pct: prevValue ? change / prevValue : 0, count, skipped: group.length - count });
  }
  const latest = holdings.map(h => isoDay(h.pricedAt) ?? '').sort().pop() || undefined;
  const dChange = parts.reduce((s, p) => s + p.change, 0);
  const dPrev = parts.reduce((s, p) => s + (p.pct ? p.change / p.pct : 0), 0);
  const day: DayChange | undefined = parts.length ? { change: dChange, pct: dPrev ? dChange / dPrev : 0, count: parts.reduce((s, p) => s + p.count, 0), parts } : undefined;

  // Annualised: money-weighted (XIRR) over holdings whose transactions explain their cost.
  const covered = known.filter(h => {
    const out = -(h.transactions ?? []).reduce((s, t) => s + Math.min(0, t.amount), 0);
    const inflow = (h.transactions ?? []).reduce((s, t) => s + Math.max(0, t.amount), 0);
    return out > 0 && Math.abs(out - inflow - h.invested) / h.invested < 0.1;
  });
  const flows = covered.flatMap(h => h.transactions ?? []).sort((a, b) => a.date.localeCompare(b.date));
  const since = flows[0]?.date;
  let annualised: number | undefined;
  let annualisedNote: string;
  if (!covered.length) annualisedNote = 'Needs purchase history — import a CAS or transaction statement';
  else {
    const years = (Date.parse(today) - Date.parse(since!)) / (365.25 * 864e5);
    if (years < 1) annualisedNote = 'Under a year invested — see the overall return';
    else {
      const r = xirr([...flows, { date: today, amount: covered.reduce((s, h) => s + holdingValue(h), 0) }]);
      annualised = r != null && Number.isFinite(r) && r > -1 && r < 5 ? r : undefined;
      annualisedNote = annualised == null ? 'Couldn’t be worked out from the history' : covered.length < known.length ? `XIRR on ${covered.length} of ${known.length} holdings with full history` : 'XIRR — accounts for when each amount went in';
    }
  }
  return { value, invested, gain, gainPct: invested ? gain / invested : undefined, day, annualised, annualisedNote, since, pricesOn: latest };
}


export function portfolioXirr(holdings: Holding[], today = new Date().toISOString().slice(0, 10)): number | undefined {
  const flows: { date: string; amount: number }[] = [];
  let value = 0;
  for (const h of holdings) {
    for (const t of h.transactions ?? []) flows.push(t);
    value += holdingValue(h);
  }
  if (!flows.length) return undefined;
  flows.sort((a, b) => a.date.localeCompare(b.date));
  flows.push({ date: today, amount: value });
  return xirr(flows);
}
