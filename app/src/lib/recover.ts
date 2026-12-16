// Recovery: bring back what is still on this phone when the vault lost its contents.
// Everything here is read with the vault's own key (unchanged by any save), on this phone only.
//  1. The last copy shared with linked devices (a full copy of the data at that moment), if any.
//  2. Every encrypted file the vault had kept (statement and ticket PDFs, document photos): files
//     live beside the vault, not inside it, so they survive. Each is read again like a shared file;
//     whatever is not recognised is kept as a note with the file, so nothing is left behind.
import type { VaultData } from './types';
import { allBlobIds, loadBlob } from './vault';
import { loadBaseCopy } from './sync';

const SECTIONS = ['cards', 'bills', 'subscriptions', 'holdings', 'trips', 'medicines', 'people', 'notes', 'orders', 'deposits', 'loans', 'policies', 'ids', 'tickets', 'events', 'pending', 'ignored', 'updates', 'senders', 'mailboxes', 'history'] as const;

const idOf = (x: any) => x?.id ?? x?.sender ?? x?.date ?? JSON.stringify(x);

/** Adds items from an older copy that are missing now (by id). Returns how many were added. */
export function mergeMissing(d: VaultData, older: Partial<VaultData>): number {
  let n = 0;
  for (const k of SECTIONS) {
    const from = (older as any)[k] as any[] | undefined;
    if (!Array.isArray(from) || !from.length) continue;
    const cur = ((d as any)[k] ??= []) as any[];
    const have = new Set(cur.map(idOf));
    for (const x of from) {
      if (x?.source?.sample || x?.sample) continue;          // sample/demo data is never brought back
      if (!have.has(idOf(x))) { cur.push(x); have.add(idOf(x)); if (k !== 'history' && k !== 'updates') n++; }
    }
  }
  // Profile and settings: fill only what is empty now.
  if (older.identity && older.identity.pan !== 'ABCPK1234F' && older.identity.fullName !== 'Aarav Kapoor') for (const [k, v] of Object.entries(older.identity)) if (v != null && (d.identity as any)[k] == null) (d.identity as any)[k] = v;
  if (older.settings) for (const [k, v] of Object.entries(older.settings)) if (v != null && (d.settings as any)[k] == null) (d.settings as any)[k] = v;
  if ((older as any).sos && !(d as any).sos) (d as any).sos = (older as any).sos;
  d.seenMessageIds = [...new Set([...(d.seenMessageIds ?? []), ...(older.seenMessageIds ?? [])])].slice(-5000);
  return n;
}

export function sniff(b: Uint8Array): { ext: string; mime: string } {
  const h = (i: number) => b[i];
  if (h(0) === 0x25 && h(1) === 0x50 && h(2) === 0x44 && h(3) === 0x46) return { ext: 'pdf', mime: 'application/pdf' };
  if (h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4e && h(3) === 0x47) return { ext: 'png', mime: 'image/png' };
  if (h(0) === 0xff && h(1) === 0xd8) return { ext: 'jpg', mime: 'image/jpeg' };
  if (h(0) === 0x47 && h(1) === 0x49 && h(2) === 0x46) return { ext: 'gif', mime: 'image/gif' };
  if (h(0) === 0x52 && h(1) === 0x49 && h(2) === 0x46 && h(3) === 0x46) return { ext: 'webp', mime: 'image/webp' };
  if (h(0) === 0x50 && h(1) === 0x4b) return { ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  return { ext: 'bin', mime: 'application/octet-stream' };
}

/** Files on this phone the vault no longer points to (and recovery has not read yet). */
export async function orphanFiles(d: VaultData): Promise<string[]> {
  const used = new Set([...JSON.stringify(d).matchAll(/"blobId":"([\w-]{6,64})"/g)].map(m => m[1]));
  const done = new Set(d.recovered ?? []);
  return (await allBlobIds()).filter(id => !used.has(id) && !done.has(id));
}

export interface Leftovers { copy?: Partial<VaultData>; copyItems: number; files: string[] }

export async function findLeftovers(dek: CryptoKey, d: VaultData): Promise<Leftovers> {
  const copy = await loadBaseCopy(dek).catch(() => undefined);
  let copyItems = 0;
  if (copy) { const probe = structuredClone(d); copyItems = mergeMissing(probe, copy); }
  return { copy: copyItems ? copy : undefined, copyItems, files: await orphanFiles(d) };
}

export const readFile = (dek: CryptoKey, id: string) => loadBlob(dek, id).catch(() => undefined);
