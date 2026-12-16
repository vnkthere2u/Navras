// Fetching published company formats (by bucket, cached a day) and sharing what this phone learned.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { bucketOf, KNOW_V, type DomainKnowledge, type Learned } from './knowledge';

type Bucket = { at: number; domains: Record<string, DomainKnowledge> };
const mem = new Map<string, Bucket>();
const DAY = 864e5;

/** Published knowledge for one company domain (undefined when none or offline). */
export async function sharedKnowledge(relay: string, domain: string): Promise<DomainKnowledge | undefined> {
  const b = await bucketOf(domain);
  let cached = mem.get(b) ?? ((await idbGet(`navras.know.${b}`).catch(() => undefined)) as Bucket | undefined);
  if (!cached || Date.now() - cached.at > DAY) {
    try {
      const r = await fetch(`${relay.replace(/\/$/, '')}/v1/knowledge/${b}`);
      if (r.ok) {
        const j = await r.json() as { v?: number; domains?: Record<string, DomainKnowledge> };
        if (j.v === KNOW_V) { cached = { at: Date.now(), domains: j.domains ?? {} }; await idbSet(`navras.know.${b}`, cached).catch(() => {}); }
      } else if (r.status === 404) { cached = { at: Date.now(), domains: {} }; }
    } catch { /* offline: what we have */ }
  }
  if (cached) mem.set(b, cached);
  return cached?.domains[domain];
}

// Learned formats are sent a few at a time (labels only; see knowledge.ts).
let queue: { relay: string; alias: string; token: string; l: Learned }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
export function shareLearned(relay: string, alias: string, token: string, l: Learned) {
  queue.push({ relay, alias: alias.split('@')[0].toLowerCase(), token, l });
  clearTimeout(timer);
  timer = setTimeout(flush, 5000);
}
async function flush() {
  const now = queue; queue = [];
  const byAlias = new Map<string, typeof now>();
  for (const q of now) byAlias.set(q.alias, [...(byAlias.get(q.alias) ?? []), q]);
  for (const [alias, list] of byAlias) {
    const { relay, token } = list[0];
    for (let i = 0; i < list.length; i += 50)
      await fetch(`${relay.replace(/\/$/, '')}/v1/knowledge/share/${alias}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ items: list.slice(i, i + 50).map(q => q.l) }) }).catch(() => {});
  }
}
