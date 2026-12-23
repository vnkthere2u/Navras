// Fetching published company formats (by bucket, cached a day) and sharing what this phone learned.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { KNOW_V, type DomainKnowledge, type Learned } from './knowledge';

type Cached = { at: number; k?: DomainKnowledge };
const mem = new Map<string, Cached>();
const DAY = 864e5;
const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

/** Published knowledge for one company domain (undefined when none or offline). Asked for one company at
 *  a time, by a fingerprint of its domain, with this inbox's key; kept on the phone for a day. */
export async function sharedKnowledge(relay: string, domain: string, alias?: string, token?: string): Promise<DomainKnowledge | undefined> {
  if (!alias || !token) return undefined;
  const h = await hex(domain.toLowerCase());
  let cached = mem.get(h) ?? ((await idbGet(`navras.know.d.${h}`).catch(() => undefined)) as Cached | undefined);
  if (!cached || Date.now() - cached.at > DAY) {
    try {
      const r = await fetch(`${relay.replace(/\/$/, '')}/v1/knowledge/${encodeURIComponent(alias.split('@')[0].toLowerCase())}/d/${h}`, { headers: { authorization: `Bearer ${token}` } });
      if (r.ok) {
        const j = await r.json() as { v?: number; knowledge?: DomainKnowledge };
        if (j.v === KNOW_V) { cached = { at: Date.now(), k: j.knowledge }; await idbSet(`navras.know.d.${h}`, cached).catch(() => {}); }
      }
    } catch { /* offline: what we have */ }
  }
  if (cached) mem.set(h, cached);
  return cached?.k;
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
