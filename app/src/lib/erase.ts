// "Erase" must leave nothing working for you on the server: your Navras addresses (and any mail
// waiting there), the Gmail connection (revoked at Google) and every scheduled reminder.
// For each of these the phone holds an erase-only key outside the locked vault: it can delete that
// one thing and nothing else (it cannot read mail, Gmail or reminders), so Erase works even when the
// passcode is forgotten. If the phone is offline, the erase is retried the next time Navras opens.
import { get, set, del } from 'idb-keyval';
import type { VaultData } from './types';
import { randomId } from './crypto';

const KEYS = 'navras.erase';
const PENDING = 'navras.erase.pending';
type Entry = { type: 'alias' | 'device'; id: string; key: string; relay: string };

const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const base = (r: string) => r.replace(/\/$/, '');

/** On unlock: every address and the reminder registration has an erase-only key on the relay. */
export async function ensureEraseKeys(d: VaultData): Promise<void> {
  const relay = d.settings.relayUrl;
  if (!relay || d.settings.demo) return;
  const have = ((await get(KEYS)) as Entry[] | undefined) ?? [];
  const want: { type: Entry['type']; id: string; token: string }[] = [
    ...d.mailboxes.filter(m => m.relayToken && !m.sample && m.status !== 'revoked').map(m => ({ type: 'alias' as const, id: m.alias.split('@')[0].toLowerCase(), token: m.relayToken! })),
    ...(d.push?.enabled && d.push.deviceId && d.push.token ? [{ type: 'device' as const, id: d.push.deviceId, token: d.push.token }] : [])
  ];
  const keep = have.filter(e => want.some(w => w.type === e.type && w.id === e.id));
  for (const w of want) {
    if (keep.some(e => e.type === w.type && e.id === w.id)) continue;
    const key = randomId(32);
    const r = await fetch(`${base(relay)}/v1/erase-key`, { method: 'POST', headers: { authorization: `Bearer ${w.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ type: w.type, id: w.id, hash: await hex(key) }) }).catch(() => undefined);
    if (r?.ok) keep.push({ type: w.type, id: w.id, key, relay });
  }
  await set(KEYS, keep);
}

/** Erase: delete everything this phone set up on the relay; anything not reached is retried later. */
export async function eraseOnServer(): Promise<void> {
  const all = [...(((await get(KEYS)) as Entry[] | undefined) ?? []), ...(((await get(PENDING)) as Entry[] | undefined) ?? [])];
  await del(KEYS);
  await set(PENDING, all);
  await retryErase();
}

/** Runs at every start (locked or not): finishes an erase that couldn't reach the relay before. */
export async function retryErase(): Promise<void> {
  const pending = ((await get(PENDING)) as Entry[] | undefined) ?? [];
  if (!pending.length) return;
  const left: Entry[] = [];
  const byRelay = new Map<string, Entry[]>();
  for (const e of pending) byRelay.set(e.relay, [...(byRelay.get(e.relay) ?? []), e]);
  for (const [relay, list] of byRelay) {
    const r = await fetch(`${base(relay)}/v1/erase`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: list.map(e => ({ type: e.type, id: e.id, key: e.key })) }) }).catch(() => undefined);
    if (!r?.ok) left.push(...list);
  }
  if (left.length) await set(PENDING, left); else await del(PENDING);
}

/** Erase on the phone side too: no push subscription, no notifications left on screen. */
export async function stopPhoneAlerts(): Promise<void> {
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.ready : undefined;
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
    for (const n of (await reg?.getNotifications()) ?? []) n.close();
  } catch { /* nothing to stop */ }
}
