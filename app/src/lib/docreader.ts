// Documents uploaded in the app (insurance policies, IDs): Navras's engine reads the text (from the PDF
// or the phone's text recognition), and only values that are written in the document are used:
// amounts and dates must appear in it, numbers and names must be found in it. The built-in readers
// fill whatever the engine did not find.
import { useStore } from './store';
import { numbersIn, datesIn, dayMonthIn } from './engine';
import type { Policy } from './types';
import type { IdFields } from './ingest/ids';

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** A number/reference written in the text (spacing, dashes and case ignored). */
const hasCode = (text: string, v: unknown) => typeof v === 'string' && squash(v).length >= 5 && squash(text).includes(squash(v));
/** A name or phrase in the text: every word of 3+ letters found. */
const hasWords = (text: string, v: unknown) => { if (typeof v !== 'string') return false; const ws = v.toLowerCase().split(/[^a-z0-9\u0600-\u06ff\u0900-\u097f]+/).filter(w => w.length >= 3 && /[a-z\u0600-\u06ff\u0900-\u097f]/.test(w)); return ws.length > 0 && ws.every(w => text.toLowerCase().includes(w)); };
const hasMoney = (nums: Set<number>, v: unknown) => typeof v === 'number' && v > 0 && nums.has(Math.round(v * 100));
const hasDate = (text: string, dates: Set<string>, v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && (dates.has(v.slice(0, 10)) || dayMonthIn(text, v));

/** Asks the engine through the first inbox's address (its token is the authority). */
export async function readDocWithEngine(kind: 'policy' | 'id', text: string): Promise<Record<string, any> | undefined> {
  const d = useStore.getState().data;
  const mb = d.mailboxes.find(m => m.relayToken && !m.sample && m.status !== 'revoked');
  if (!d.settings.relayUrl || !mb || text.replace(/\s/g, '').length < 20) return undefined;
  try {
    const r = await fetch(`${d.settings.relayUrl.replace(/\/$/, '')}/v1/read-doc/${encodeURIComponent(mb.alias.split('@')[0].toLowerCase())}`, {
      method: 'POST', headers: { authorization: `Bearer ${mb.relayToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ kind, text: text.slice(0, 12000) })
    });
    if (!r.ok) return undefined;
    return ((await r.json()) as { result?: Record<string, any> }).result;
  } catch { return undefined; }
}

const KINDS: Policy['kind'][] = ['health', 'life', 'term', 'motor', 'home', 'travel', 'other'];
const FREQ: NonNullable<Policy['frequency']>[] = ['yearly', 'half-yearly', 'quarterly', 'monthly', 'single'];

/** The engine's policy reading, keeping only what the document itself shows. */
export function groundPolicy(r: Record<string, any> | undefined, text: string): Partial<Policy> {
  if (!r) return {};
  const nums = numbersIn(text), dates = datesIn(text);
  const out: Partial<Policy> = {};
  if (hasWords(text, r.insurer)) out.insurer = r.insurer;
  if (KINDS.includes(r.kind)) out.kind = r.kind;
  if (hasCode(text, r.policy_no)) out.policyNo = r.policy_no;
  if (hasWords(text, r.insured)) out.insured = r.insured;
  if (hasMoney(nums, r.sum_insured)) out.sumInsured = r.sum_insured;
  if (hasMoney(nums, r.premium)) out.premium = r.premium;
  if (FREQ.includes(r.frequency)) out.frequency = r.frequency;
  if (typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency)) out.currency = r.currency;
  if (hasDate(text, dates, r.start)) out.start = r.start.slice(0, 10);
  if (hasDate(text, dates, r.renewal)) out.renewal = r.renewal.slice(0, 10);
  if (hasWords(text, r.nominee)) out.nominee = r.nominee;
  if (hasWords(text, r.agent) || hasCode(text, r.agent)) out.agent = r.agent;
  const extra = [...(hasWords(text, r.plan) ? [{ label: 'Plan', value: r.plan as string }] : []),
    ...((r.extra ?? []) as { label: string; value: string }[]).filter(x => hasCode(text, x.value) || hasWords(text, x.value))].slice(0, 8);
  if (extra.length) out.extra = extra;
  return out;
}

/** The engine's ID reading, keeping only what the document itself shows. */
export function groundId(r: Record<string, any> | undefined, text: string): IdFields {
  if (!r) return {};
  const dates = datesIn(text);
  const out: IdFields = {};
  if (typeof r.type === 'string' && r.type.length <= 40) out.type = r.type;
  if (hasCode(text, r.number)) out.number = r.number;
  if (hasWords(text, r.name)) out.name = r.name;
  if (hasDate(text, dates, r.valid_from)) out.validFrom = r.valid_from.slice(0, 10);
  if (hasDate(text, dates, r.valid_to)) out.validTo = r.valid_to.slice(0, 10);
  const extra = ((r.extra ?? []) as { label: string; value: string }[]).filter(x => hasCode(text, x.value) || hasWords(text, x.value) || (/^\d{4}-\d{2}-\d{2}$/.test(x.value) && hasDate(text, dates, x.value))).slice(0, 8);
  if (extra.length) out.extra = extra;
  return out;
}

/** Engine values (checked) first; the built-in reader fills the rest. */
export function mergeReadings<T extends Record<string, any>>(engine: T, builtIn: T): T {
  const out: Record<string, any> = { ...builtIn };
  for (const [k, v] of Object.entries(engine)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) out[k] = k === 'extra' ? [...v, ...((builtIn.extra ?? []) as any[]).filter((b: any) => !v.some((e: any) => e.label.toLowerCase() === b.label.toLowerCase()))].slice(0, 10) : v;
  return out as T;
}
