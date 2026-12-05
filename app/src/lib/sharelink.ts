// Read-only sharing of a card/document via a link (e.g. on WhatsApp).
// The package is encrypted on this phone with a fresh AES key; only ciphertext is uploaded.
// The key rides in the link's #fragment, which browsers never send to any server.

import { loadBlob } from './vault';

export interface SharePackage {
  v: 1;
  kind: 'trip' | 'id' | 'policy' | 'note' | 'bill' | 'deposit' | 'loan';
  title: string;
  subtitle?: string;
  from?: string;                                  // sender's first name
  fields: [string, string][];                     // read-only label → value (each copyable)
  files: { name: string; mime: string; b64: string }[];
  sharedAt: string;
  record?: Record<string, unknown>;               // the item's own data (so the receiver can add it with reminders)
}

const b64u = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
export const bytesToB64 = b64u;
export const b64ToBytes = fromB64u;

/** Attach stored (encrypted) files to a package. */
export async function withFiles(dek: CryptoKey, files: { blobId: string; name: string; mime: string }[] = []) {
  const out: SharePackage['files'] = [];
  let total = 0;
  for (const f of files) {
    const b = await loadBlob(dek, f.blobId);
    if (!b) continue;
    total += b.length;
    if (total > 14e6) break;                       // keep links under the relay's 20 MB limit
    out.push({ name: f.name, mime: f.mime, b64: b64u(b) });
  }
  return out;
}

export async function createShareLink(pkg: SharePackage, relayUrl: string): Promise<string> {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(pkg))));
  const body = new Uint8Array(12 + ct.length); body.set(iv); body.set(ct, 12);
  const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/share`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
  if (r.status === 413) throw new Error('Too large to share (the attachments are over 14 MB)');
  if (!r.ok) throw new Error(`Couldn’t create the link (${r.status})`);
  const { id } = await r.json();
  return `${location.origin}/?s=${id}#k=${b64u(key)}`;
}

export async function openShareLink(id: string, keyB64: string, relayUrl: string): Promise<SharePackage> {
  const r = await fetch(`${relayUrl.replace(/\/$/, '')}/v1/share/${encodeURIComponent(id)}`);
  if (r.status === 404) throw new Error('This shared link has expired or was removed');
  if (!r.ok) throw new Error(`Couldn’t open the shared item (${r.status})`);
  const buf = new Uint8Array(await r.arrayBuffer());
  const k = await crypto.subtle.importKey('raw', fromB64u(keyB64), 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, k, buf.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}

/** A link opened from WhatsApp: remember it until the app is unlocked or set up. */
const PENDING = 'navras.pendingShare';
export function captureShareFromUrl(): void {
  const q = new URLSearchParams(location.search);
  const id = q.get('s');
  const key = new URLSearchParams(location.hash.slice(1)).get('k');
  if (id && key) { sessionStorage.setItem(PENDING, JSON.stringify({ id, key })); history.replaceState(null, '', '/'); }
}
export const pendingShare = (): { id: string; key: string } | undefined => { try { return JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') ?? undefined; } catch { return undefined; } };
export const clearPendingShare = () => sessionStorage.removeItem(PENDING);

export function whatsappShare(text: string) {
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}

/** Running as the installed (home-screen) app rather than a browser tab. */
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
/** A Navras share link inside any text (e.g. pasted from WhatsApp). */
export function parseShareLink(text: string): { id: string; key: string } | undefined {
  const m = text.match(/[?&]s=([a-z0-9]{10,40})[^\s#]*#k=([A-Za-z0-9_-]{20,})/);
  return m ? { id: m[1], key: m[2] } : undefined;
}
export const shareUrlOf = (p: { id: string; key: string }) => `${location.origin}/?s=${p.id}#k=${p.key}`;
/** Chrome on Android can tell a page whether its own home-screen app is installed. */
export async function appInstalled(): Promise<boolean> {
  try { return ((await (navigator as any).getInstalledRelatedApps?.()) ?? []).length > 0; } catch { return false; }
}
