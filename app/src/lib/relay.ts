// Client for the Navras relay (Cloudflare Worker in /relay). The relay only ever sees
// a random alias, a public key and ciphertext.

import { generateMailboxKeypair, openSealed, type SealedBlob } from './crypto';

export interface RelayAlias { alias: string; token: string; privateJwk: JsonWebKey }

const base = (url: string) => url.replace(/\/$/, '');

export async function registerAlias(relayUrl: string): Promise<RelayAlias> {
  const { publicJwk, privateJwk } = await generateMailboxKeypair();
  const r = await fetch(`${base(relayUrl)}/v1/aliases`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ publicKey: publicJwk })
  });
  if (!r.ok) throw new Error(`Relay refused alias (${r.status})`);
  const j = (await r.json()) as { alias: string; token: string };
  return { alias: j.alias, token: j.token, privateJwk };
}

export interface AliasStats { received: number; last?: string; rejected?: number; lastRejected?: string; reason?: string }
export let lastStats: Record<string, AliasStats> = {};

export async function pullInbox(relayUrl: string, alias: string, token: string, privateJwk: JsonWebKey): Promise<{ id: string; raw: Uint8Array }[]> {
  const headers = { authorization: `Bearer ${token}` };
  const list = await fetch(`${base(relayUrl)}/v1/inbox/${encodeURIComponent(alias)}`, { headers });
  if (!list.ok) throw new Error(`Inbox list failed (${list.status})`);
  const { items, stats } = (await list.json()) as { items: { id: string }[]; stats?: AliasStats };
  if (stats) lastStats = { ...lastStats, [alias]: stats };
  const out: { id: string; raw: Uint8Array }[] = [];
  for (const it of items) {
    const r = await fetch(`${base(relayUrl)}/v1/inbox/${encodeURIComponent(alias)}/${encodeURIComponent(it.id)}`, { headers });
    if (!r.ok) continue;
    const blob = (await r.json()) as SealedBlob;
    out.push({ id: it.id, raw: await openSealed(privateJwk, blob) });
  }
  return out;
}

/** The waiting items' ids (oldest first), and the relay's counts for this address. */
export async function listInbox(relayUrl: string, alias: string, token: string): Promise<string[]> {
  const list = await fetch(`${base(relayUrl)}/v1/inbox/${encodeURIComponent(alias)}`, { headers: { authorization: `Bearer ${token}` } });
  if (!list.ok) throw new Error(`Inbox list failed (${list.status})`);
  const { items, stats } = (await list.json()) as { items: { id: string }[]; stats?: AliasStats };
  if (stats) lastStats = { ...lastStats, [alias]: stats };
  return items.map(i => i.id).sort();
}

/** One waiting mail, downloaded and unlocked on this phone (undefined if it is gone). */
export async function fetchItem(relayUrl: string, alias: string, token: string, privateJwk: JsonWebKey, id: string): Promise<Uint8Array | undefined> {
  const r = await fetch(`${base(relayUrl)}/v1/inbox/${encodeURIComponent(alias)}/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return undefined;
  return openSealed(privateJwk, (await r.json()) as SealedBlob);
}

export async function ackItem(relayUrl: string, alias: string, token: string, id: string): Promise<void> {
  await fetch(`${base(relayUrl)}/v1/inbox/${encodeURIComponent(alias)}/${encodeURIComponent(id)}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${token}` }
  });
}

export async function revokeAlias(relayUrl: string, alias: string, token: string): Promise<void> {
  await fetch(`${base(relayUrl)}/v1/aliases/${encodeURIComponent(alias)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
}
