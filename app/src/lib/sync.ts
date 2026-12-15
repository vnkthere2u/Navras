// Cross-device sync, end-to-end encrypted.
// Devices linked to the same "space" share one encrypted copy of the vault on the relay. The key is made
// on the first device and travels only inside the link/code you copy to the next device; the relay
// stores ciphertext and never sees it. Each device keeps its own passcode.
//
// Edits from two devices are combined item by item (three-way merge against the last copy both agreed
// on), so adding a bill on the phone and a note on the iPad keeps both; deleting on one device deletes
// everywhere unless the other device edited that same item meanwhile.

import { get, set, del } from 'idb-keyval';
import { sealJson, openJson } from './crypto';
import { loadBlob, saveBlob, hasBlob } from './vault';
import { bytesToB64, b64ToBytes } from './sharelink';
import type { VaultData } from './types';

export interface SyncConfig { id: string; token: string; key: string; rev?: string; lastSync?: string; error?: string }

/** Per-device fields: never sent, never overwritten by another device. */
const LOCAL_KEYS = ['push', 'sync', 'ticker', 'fx', 'prices', 'migrations', 'admin', 'log'] as const;
const BASE_KEY = 'navras.sync.base';

type Obj = Record<string, unknown>;
const J = (v: unknown) => JSON.stringify(v ?? null);
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

export function syncedPart(v: VaultData): Obj {
  const out: Obj = { ...v };
  for (const k of LOCAL_KEYS) delete out[k];
  return out;
}

// ---------- three-way merge ----------
const keyOf = (x: unknown): string => (isObj(x) ? (typeof x.id === 'string' ? `id:${x.id}` : typeof x.date === 'string' ? `d:${x.date}` : `j:${J(x)}`) : `v:${J(x)}`);

function mergeArray(b: unknown[], l: unknown[], r: unknown[]): unknown[] {
  const B = new Map(b.map(x => [keyOf(x), x])), L = new Map(l.map(x => [keyOf(x), x])), R = new Map(r.map(x => [keyOf(x), x]));
  const order = [...L.keys(), ...[...R.keys()].filter(k => !L.has(k))];
  const out: unknown[] = [];
  for (const k of order) {
    const bv = B.get(k), lv = L.get(k), rv = R.get(k);
    if (lv === undefined) { if (bv !== undefined && J(rv) === J(bv)) continue; out.push(rv); continue; }   // deleted here (unless edited there)
    if (rv === undefined) { if (bv !== undefined && J(lv) === J(bv)) continue; out.push(lv); continue; }   // deleted there (unless edited here)
    out.push(merge3(bv, lv, rv));
  }
  return out;
}

export function merge3(b: unknown, l: unknown, r: unknown): unknown {
  const sl = J(l), sr = J(r);
  if (sl === sr) return l;
  const sb = J(b);
  if (sl === sb) return r;
  if (sr === sb) return l;
  if (Array.isArray(l) && Array.isArray(r)) return mergeArray(Array.isArray(b) ? b : [], l, r);
  if (isObj(l) && isObj(r)) {
    const bo = isObj(b) ? b : {};
    const out: Obj = {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (!(k in l) && k in bo && J(r[k]) === J(bo[k])) continue;
      if (!(k in r) && k in bo && J(l[k]) === J(bo[k])) continue;
      const v = merge3(bo[k], l[k], r[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return l; // both changed the same value: this device wins
}

// ---------- encryption with the space key ----------
const importKey = (k: string) => crypto.subtle.importKey('raw', b64ToBytes(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(key: string, bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key), bytes.slice()));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out;
}
async function open(key: string, buf: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, await importKey(key), buf.slice(12)));
}

// ---------- link codes ----------
export const linkCode = (c: SyncConfig) => `${c.id}.${c.token}.${c.key}`;
export const linkUrl = (c: SyncConfig) => `${location.origin}/?link=${c.id}.${c.token}#${c.key}`;
/** Accepts the full link or the bare code. */
export function parseLink(input: string): Pick<SyncConfig, 'id' | 'token' | 'key'> | undefined {
  const s = input.trim();
  const m = s.match(/[?&]link=([a-z0-9]{16,40})\.([A-Za-z0-9_-]{16,})#([A-Za-z0-9_-]{40,})/) ?? s.match(/^([a-z0-9]{16,40})\.([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{40,})$/);
  return m ? { id: m[1], token: m[2], key: m[3] } : undefined;
}
/** A link opened in the browser: keep it for the Welcome / Settings screens, and clean the address bar. */
export function captureLinkFromUrl() {
  const u = new URL(location.href);
  const l = u.searchParams.get('link');
  if (!l) return;
  sessionStorage.setItem('navras.pendingLink', `${l}.${u.hash.slice(1)}`);
  history.replaceState(null, '', '/');
}
export const pendingLink = () => sessionStorage.getItem('navras.pendingLink') ?? undefined;
export const clearPendingLink = () => sessionStorage.removeItem('navras.pendingLink');

// ---------- relay calls ----------
const api = (relay: string, c: Pick<SyncConfig, 'id' | 'token'>, path = '', init: RequestInit = {}) =>
  fetch(`${relay.replace(/\/$/, '')}/v1/sync/${c.id}${path}`, { ...init, headers: { authorization: `Bearer ${c.token}`, ...(init.headers ?? {}) } });

export async function createSpace(relay: string): Promise<SyncConfig> {
  const r = await fetch(`${relay.replace(/\/$/, '')}/v1/sync`, { method: 'POST' });
  if (!r.ok) throw new Error(r.status === 429 ? 'Too many tries — wait an hour' : `Couldn’t turn on linking (${r.status})`);
  const { id, token } = await r.json();
  return { id, token, key: bytesToB64(crypto.getRandomValues(new Uint8Array(32))) };
}
export async function deleteSpace(relay: string, c: SyncConfig) { await api(relay, c, '', { method: 'DELETE' }).catch(() => {}); }

// The last copy this device and the space agreed on (encrypted with this device's vault key).
async function loadBase(dek: CryptoKey): Promise<Obj | undefined> {
  const rec = await get(BASE_KEY) as { iv: string; ct: string } | undefined;
  return rec ? openJson<Obj>(dek, rec.iv, rec.ct).catch(() => undefined) : undefined;
}
const saveBase = async (dek: CryptoKey, v: Obj) => set(BASE_KEY, await sealJson(dek, v));
export const clearBase = () => del(BASE_KEY);
/** The last copy agreed with linked devices (a full copy of the data at that time), if this phone has one. */
export const loadBaseCopy = (dek: CryptoKey) => loadBase(dek) as Promise<Partial<VaultData> | undefined>;

const blobIdsIn = (v: unknown) => new Set([...J(v).matchAll(/"blobId":"([\w-]{6,64})"/g)].map(m => m[1]));

export interface SyncResult { data: VaultData; changed: boolean; rev: string }

/**
 * One round: fetch the space's copy (if changed), merge with ours, upload the result, exchange files.
 * `local` is a snapshot; the caller re-merges anything edited while this ran.
 */
export async function syncOnce(relay: string, dek: CryptoKey, local: VaultData): Promise<SyncResult> {
  const c = local.sync!;
  let base = (await loadBase(dek)) ?? {};
  let rev = c.rev;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await api(relay, c, `/vault${rev ? `?have=${rev}` : ''}`);
    if (r.status === 401) throw new Error('unlinked');
    let remote: Obj | undefined;
    let remoteRev: string | undefined;
    if (r.status === 204) { remote = base; remoteRev = rev; }
    else if (r.status === 404) { remote = undefined; remoteRev = undefined; }
    else if (r.ok) { remoteRev = r.headers.get('x-rev') ?? undefined; remote = JSON.parse(new TextDecoder().decode(await open(c.key, new Uint8Array(await r.arrayBuffer())))); }
    else throw new Error(`Sync failed (${r.status})`);

    const mine = syncedPart(local);
    const merged = (remote ? merge3(base, mine, remote) : mine) as Obj;
    if (J(merged) !== J(remote)) {
      const body = await seal(c.key, new TextEncoder().encode(J(merged)));
      const put = await api(relay, c, '/vault', { method: 'PUT', body, headers: remoteRev ? { 'x-base-rev': remoteRev } : {} });
      if (put.status === 409) { rev = undefined; base = remote ?? base; continue; }   // someone was faster: merge again
      if (put.status === 413) throw new Error('Too large to sync (over 25 MB)');
      if (!put.ok) throw new Error(`Sync failed (${put.status})`);
      remoteRev = (await put.json()).rev;
    }
    await saveBase(dek, merged);
    const data = { ...(merged as unknown as VaultData) } as VaultData;
    for (const k of LOCAL_KEYS) (data as any)[k] = (local as any)[k];
    data.sync = { ...c, rev: remoteRev, lastSync: new Date().toISOString(), error: undefined };
    await syncFiles(relay, c, dek, data).catch(() => { /* files retry next round */ });
    return { data, changed: J(merged) !== J(mine), rev: remoteRev ?? '' };
  }
  throw new Error('Sync kept colliding with another device — will retry');
}

/** Upload files this device has that the space lacks; download the ones it references that we lack. */
async function syncFiles(relay: string, c: SyncConfig, dek: CryptoKey, data: VaultData) {
  const wanted = blobIdsIn(syncedPart(data));
  if (!wanted.size) return;
  const r = await api(relay, c, '/blobs');
  if (!r.ok) return;
  const there = new Set<string>((await r.json()).ids);
  for (const id of wanted) {
    const here = await hasBlob(id);
    if (here && !there.has(id)) {
      const bytes = await loadBlob(dek, id);
      if (bytes) await api(relay, c, `/blobs/${id}`, { method: 'PUT', body: await seal(c.key, bytes) });
    } else if (!here && there.has(id)) {
      const g = await api(relay, c, `/blobs/${id}`);
      if (g.ok) await saveBlob(dek, id, await open(c.key, new Uint8Array(await g.arrayBuffer())));
    }
  }
}

/** Our data changed while a sync round ran: fold those edits into the synced result. */
export function rebase(snap: VaultData, cur: VaultData, res: VaultData): VaultData {
  if (cur === snap) return res;
  const m = merge3(syncedPart(snap), syncedPart(cur), syncedPart(res)) as any;
  for (const k of LOCAL_KEYS) m[k] = (cur as any)[k];
  m.sync = res.sync;
  return m as VaultData;
}

/** A brand-new device joining: let the space's copy win everywhere on the first round. */
export const primeFreshDevice = (dek: CryptoKey, v: VaultData) => saveBase(dek, syncedPart(v));
