// Encrypted persistence. The vault is a single AES-GCM sealed JSON document in IndexedDB.
// Passcode-derived key wraps a random data key; nothing is ever stored in plaintext.

import { get, set, del } from 'idb-keyval';
import { createVaultKey, unlockVaultKey, sealJson, openJson, type VaultEnvelope } from './crypto';
import type { VaultData } from './types';

const KEY = 'navras.vault.v1';

export function emptyVault(demo = false): VaultData {
  return {
    version: 1, mailboxes: [], cards: [], bills: [], subscriptions: [], holdings: [], trips: [],
    medicines: [], people: [], notes: [], senders: [], pending: [], seenMessageIds: [],
    identity: {},
    settings: { relayDomain: import.meta.env?.VITE_MAIL_DOMAIN || 'in.navras.app', relayUrl: import.meta.env?.VITE_RELAY_URL || '', morningBriefTime: '07:30', currency: 'INR', demo },
    log: [],
    history: []
  };
}

export async function vaultExists(): Promise<boolean> {
  return !!(await get(KEY));
}

export async function createVault(passcode: string, data: VaultData): Promise<CryptoKey> {
  const { dek, header } = await createVaultKey(passcode);
  const sealed = await sealJson(dek, data);
  await set(KEY, { ...header, ...sealed } satisfies VaultEnvelope);
  return dek;
}

export async function unlockVault(passcode: string): Promise<{ dek: CryptoKey; data: VaultData }> {
  const env = (await get(KEY)) as VaultEnvelope | undefined;
  if (!env) throw new Error('No vault');
  const dek = await unlockVaultKey(passcode, env); // throws on wrong passcode (GCM auth failure)
  const data = await openJson<VaultData>(dek, env.iv, env.ct);
  const defaults = emptyVault().settings;
  // A relay URL baked into this build fills in for vaults created before it existed.
  const settings = { ...defaults, ...data.settings, relayUrl: data.settings?.relayUrl || defaults.relayUrl };
  return { dek, data: { ...emptyVault(), ...data, settings } };
}

export async function saveVault(dek: CryptoKey, data: VaultData): Promise<void> {
  const env = (await get(KEY)) as VaultEnvelope;
  const sealed = await sealJson(dek, data);
  await set(KEY, { ...env, ...sealed });
}

/** Encrypted backup file — still requires the passcode to open. */
export async function exportVaultFile(): Promise<Blob> {
  const env = await get(KEY);
  return new Blob([JSON.stringify({ app: 'navras', exportedAt: new Date().toISOString(), envelope: env })], { type: 'application/json' });
}

export async function importVaultFile(text: string): Promise<void> {
  const parsed = JSON.parse(text);
  if (parsed?.app !== 'navras' || !parsed.envelope?.ct) throw new Error('Not a Navras backup');
  await set(KEY, parsed.envelope);
}

export async function wipeVault(): Promise<void> {
  await del(KEY);
}

// ---------- Encrypted blobs (locked statement PDFs waiting for a password) ----------

const BLOB = (id: string) => `navras.blob.${id}`;

export async function saveBlob(dek: CryptoKey, id: string, bytes: Uint8Array): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, dek, bytes.slice());
  await set(BLOB(id), { iv, ct: new Uint8Array(ct) });
}

export async function loadBlob(dek: CryptoKey, id: string): Promise<Uint8Array | undefined> {
  const rec = (await get(BLOB(id))) as { iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer> } | undefined;
  if (!rec) return undefined;
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, dek, rec.ct));
}

export async function deleteBlob(id: string): Promise<void> {
  await del(BLOB(id));
}

// ---------- Emergency card (readable on the lock screen, like a phone's Medical ID) ----------
// Holds ONLY: your first name and the SOS contacts you chose. Nothing else leaves the vault.

export interface SosCard { name?: string; contacts: { name: string; phone: string }[] }
const SOS_KEY = 'navras.sos.card';

export async function writeSosCard(card: SosCard | null): Promise<void> {
  if (card) await set(SOS_KEY, card);
  else await del(SOS_KEY);
}
export async function readSosCard(): Promise<SosCard | undefined> {
  return (await get(SOS_KEY)) as SosCard | undefined;
}
