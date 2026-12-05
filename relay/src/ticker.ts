// Market ticker: a handful of reference prices fetched together, so every number on the strip has the
// same "as of" time. Identical for everyone; the phone never sends anything about the user.

export interface TickerItem { id: string; label: string; unit?: string; dp: number; price?: number; prev?: number; at?: string }
export interface Ticker { at: string; items: TickerItem[] }

const OZ = 31.1034768, AED_PER_USD = 3.6725; // AED is pegged to the USD
// id → [label, unit, decimals, Yahoo symbol, scale applied to the quote]
export const CATALOG: Record<string, [string, string, number, string, number]> = {
  aedinr: ['AED/INR', '₹', 3, 'INR=X', 1 / AED_PER_USD],  // via the USD peg: Yahoo's own AEDINR quote updates rarely
  usdinr: ['USD/INR', '₹', 3, 'INR=X', 1],
  nifty: ['Nifty 50', '', 2, '^NSEI', 1],
  sensex: ['Sensex', '', 2, '^BSESN', 1],
  banknifty: ['Bank Nifty', '', 2, '^NSEBANK', 1],
  gold_aed: ['Gold 24k', 'AED/g', 2, 'GC=F', AED_PER_USD / OZ],
  silver_aed: ['Silver', 'AED/g', 3, 'SI=F', AED_PER_USD / OZ],
  gold_usd: ['Gold', 'USD/oz', 2, 'GC=F', 1],
  brent: ['Brent crude', 'USD/bbl', 2, 'BZ=F', 1],
  sp500: ['S&P 500', '', 2, '^GSPC', 1],
  nasdaq: ['Nasdaq', '', 2, '^IXIC', 1],
  btc: ['Bitcoin', 'USD', 0, 'BTC-USD', 1]
};

async function quote(symbol: string): Promise<{ price: number; prev: number; at: string }> {
  let last: unknown;
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } });
      if (!r.ok) throw new Error(`${symbol} ${r.status}`);
      const j: any = await r.json();
      const res = j.chart?.result?.[0];
      const price = res?.meta?.regularMarketPrice;
      const closes: number[] = (res?.indicators?.quote?.[0]?.close ?? []).filter((x: unknown) => typeof x === 'number');
      if (typeof price !== 'number' || closes.length < 2) throw new Error(`${symbol} no data`);
      // The last daily bar is the current (or most recent) session; the one before it is "previous day".
      return { price, prev: closes[closes.length - 2], at: new Date((res.meta.regularMarketTime ?? Date.now() / 1000) * 1000).toISOString() };
    } catch (e) { last = e; }
  }
  throw last;
}

export async function buildTicker(prevSnap?: Ticker): Promise<Ticker> {
  const symbols = [...new Set(Object.values(CATALOG).map(c => c[3]))];
  const got = new Map<string, { price: number; prev: number; at: string }>();
  await Promise.all(symbols.map(async s => { try { got.set(s, await quote(s)); } catch { /* keep the last good value */ } }));
  const old = new Map(prevSnap?.items.map(i => [i.id, i]) ?? []);
  const items = Object.entries(CATALOG).map(([id, [label, unit, dp, sym, k]]) => {
    const q = got.get(sym);
    return q ? { id, label, unit, dp, price: q.price * k, prev: q.prev * k, at: q.at } : old.get(id) ?? { id, label, unit, dp };
  });
  if (!got.size && prevSnap) return prevSnap;
  return { at: new Date().toISOString(), items };
}
