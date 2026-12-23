// The engine's daily allowance, kept inside Cloudflare's free tier (10,000 "neurons" a day for the
// whole service). Each read is charged in neurons — estimated from what each model was measured to
// cost per average email (24B ≈ 111, 8B ≈ 25), scaled by how long the text is — against:
//   • a fair share per address (one inbox can't use up everyone's day), and
//   • a ceiling for the whole service just under the free allowance (never a paid overage).
// Past either, the phone keeps the mail waiting and reads it the next day. Counters live in R2
// (KV allows few writes a day) and are swept after a week.

export interface BudgetEnv { BLOBS: R2Bucket; ENGINE_DAILY_TOTAL?: string; ENGINE_DAILY_PER_ADDRESS?: string }

// Calibrated against Cloudflare's own neuron counts (Dec 2026): the 24B model with its answer costs
// about 150 per 5,000 characters read.
const BASE = { fast: 25, deep: 150 } as const;
const AVG_CHARS = 5000;

/** Estimated neurons for one read of `chars` characters with this model. */
export function cost(model: keyof typeof BASE, chars: number): number {
  return Math.round(BASE[model] * Math.min(2.5, Math.max(0.5, chars / AVG_CHARS)));
}

const day = () => new Date().toISOString().slice(0, 10);
const read = async (env: BudgetEnv, key: string) => Number((await (await env.BLOBS.get(key))?.text().catch(() => '0')) ?? 0) || 0;

export interface Budget { mine: number; all: number; perAddress: number; total: number }

export async function budget(env: BudgetEnv, alias: string): Promise<Budget> {
  const d = day();
  const [mine, all] = await Promise.all([read(env, `engine/${d}/${alias}`), read(env, `engine/${d}/_all`)]);
  return { mine, all, perAddress: Number(env.ENGINE_DAILY_PER_ADDRESS ?? 4500), total: Number(env.ENGINE_DAILY_TOTAL ?? 9000) };
}

/** Is there room for a read costing `units`? */
export const room = (b: Budget, units: number) => b.mine + units <= b.perAddress && b.all + units <= b.total;

/** Record what a read cost (per address and for the whole service). */
export async function charge(env: BudgetEnv, alias: string, b: Budget, units: number): Promise<void> {
  const d = day();
  b.mine += units; b.all += units;
  await Promise.all([env.BLOBS.put(`engine/${d}/${alias}`, String(b.mine)), env.BLOBS.put(`engine/${d}/_all`, String(b.all))]);
}
