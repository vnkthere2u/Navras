// Must stay byte-compatible with app/src/lib/crypto.ts (sealToPublicKey / openSealed).

const enc = new TextEncoder();
const INFO = enc.encode('navras-relay-v1');
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export interface SealedBlob { v: 1; epk: JsonWebKey; salt: string; iv: string; ct: string }

export async function sealToPublicKey(publicJwk: JsonWebKey, data: Uint8Array): Promise<SealedBlob> {
  const recipient = await crypto.subtle.importKey('jwk', publicJwk, ECDH, false, []);
  const eph = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipient } as any, eph.privateKey, 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hk = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: INFO }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return { v: 1, epk: (await crypto.subtle.exportKey('jwk', eph.publicKey)) as JsonWebKey, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

export async function sha256Hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export function randomAlias(len: number): string {
  return [...crypto.getRandomValues(new Uint8Array(len))].map(b => ALPHABET[b % ALPHABET.length]).join('');
}

export function randomToken(): string {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
