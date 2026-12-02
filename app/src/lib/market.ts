// Public market data (no user data ever sent). The device downloads the whole AMFI NAV file
// and matches ISINs locally, so the server never learns what a user holds.

import type { Holding } from './types';

export interface NavRow { schemeCode: string; isins: string[]; name: string; nav: number; date: string }

export function parseAmfi(text: string): Map<string, NavRow> {
  const byKey = new Map<string, NavRow>();
  for (const line of text.split(/\r?\n/)) {
    const p = line.split(';');
    if (p.length < 6 || !/^\d+$/.test(p[0])) continue;
    const nav = Number(p[4]);
    if (!Number.isFinite(nav)) continue;
    const row: NavRow = { schemeCode: p[0], isins: [p[1], p[2]].filter(x => /^IN/.test(x)), name: p[3], nav, date: p[5] };
    byKey.set(row.schemeCode, row);
    row.isins.forEach(i => byKey.set(i, row));
  }
  return byKey;
}

export function revalue(holdings: Holding[], navs: Map<string, NavRow>): { holdings: Holding[]; updated: number } {
  let updated = 0;
  const out = holdings.map(h => {
    const row = (h.isin && navs.get(h.isin)) || (h.schemeCode && navs.get(h.schemeCode));
    if (!row) return h;
    updated++;
    return { ...h, price: row.nav, pricedAt: row.date, schemeCode: row.schemeCode };
  });
  return { holdings: out, updated };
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
