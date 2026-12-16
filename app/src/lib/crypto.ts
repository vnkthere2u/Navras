// Vault + relay cryptography. WebCrypto only (works in browsers, Capacitor WebViews and Cloudflare Workers).
//
// Vault:   passcode --PBKDF2-SHA256(310k)--> KEK --AES-GCM wraps--> random DEK --AES-GCM--> vault JSON
// Relay:   per-mailbox ECDH P-256 keypair. Relay does ECIES: ephemeral ECDH -> HKDF-SHA256 -> AES-256-GCM.
//          Only the device holds the private key, so the server stores ciphertext it cannot read.

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export const b64 = {
  encode(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  decode(s: string): Uint8Array<ArrayBuffer> {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
};

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export function randomId(len = 12): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(len);
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

export async function sha256Hex(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  const h = await subtle().digest('SHA-256', bytes);
  return Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Vault ----------

export interface VaultEnvelope {
  v: 1;
  salt: string;       // PBKDF2 salt
  iter: number;
  wrappedDek: string; // AES-GCM(KEK, DEK)
  wrapIv: string;
  bio?: { credId: string; salt: string; wrappedDek: string; wrapIv: string };   // fingerprint / face unlock (WebAuthn PRF)
  rev?: number;       // save counter: a save from a second window merges instead of overwriting
  items?: number;     // how many items the sealed data holds (to notice a sudden drop)
  len?: number;       // passcode length (4 now; older vaults 6) — only to draw the keypad
  iv: string;         // data IV
  ct: string;         // AES-GCM(DEK, JSON)
}

async function deriveKek(passcode: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc.encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

export async function createVaultKey(passcode: string): Promise<{ dek: CryptoKey; header: Omit<VaultEnvelope, 'iv' | 'ct'> }> {
  const salt = randomBytes(16);
  const iter = 600_000;   // higher work factor because the passcode is only 4 digits
  const kek = await deriveKek(passcode, salt, iter);
  const rawDek = randomBytes(32);
  const wrapIv = randomBytes(12);
  const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv: wrapIv }, kek, rawDek);
  const dek = await subtle().importKey('raw', rawDek, 'AES-GCM', false, ['encrypt', 'decrypt']);
  rawDek.fill(0);
  return { dek, header: { v: 1, salt: b64.encode(salt), iter, wrappedDek: b64.encode(wrapped), wrapIv: b64.encode(wrapIv), len: passcode.length } };
}

/** The raw data key, opened with the passcode (only to seal a second copy for biometric unlock). */
export async function rawDekWithPasscode(passcode: string, env: VaultEnvelope): Promise<Uint8Array> {
  const kek = await deriveKek(passcode, b64.decode(env.salt), env.iter);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(env.wrapIv) }, kek, b64.decode(env.wrappedDek)));
}

/** New passcode for the same data key (the data itself is not re-encrypted). */
export async function rewrapVaultKey(oldPass: string, newPass: string, env: VaultEnvelope): Promise<Omit<VaultEnvelope, 'iv' | 'ct'>> {
  const oldKek = await deriveKek(oldPass, b64.decode(env.salt), env.iter);
  const raw = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(env.wrapIv) }, oldKek, b64.decode(env.wrappedDek)));
  const salt = randomBytes(16);
  const iter = 600_000;
  const kek = await deriveKek(newPass, salt, iter);
  const wrapIv = randomBytes(12);
  const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv: wrapIv }, kek, raw);
  raw.fill(0);
  return { v: 1, salt: b64.encode(salt), iter, wrappedDek: b64.encode(wrapped), wrapIv: b64.encode(wrapIv), len: newPass.length };
}

export async function unlockVaultKey(passcode: string, env: VaultEnvelope): Promise<CryptoKey> {
  const kek = await deriveKek(passcode, b64.decode(env.salt), env.iter);
  const raw = await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(env.wrapIv) }, kek, b64.decode(env.wrappedDek));
  return subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealJson(dek: CryptoKey, value: unknown): Promise<{ iv: string; ct: string }> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, dek, enc.encode(JSON.stringify(value)));
  return { iv: b64.encode(iv), ct: b64.encode(ct) };
}

export async function openJson<T>(dek: CryptoKey, iv: string, ct: string): Promise<T> {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(iv) }, dek, b64.decode(ct));
  return JSON.parse(dec.decode(pt)) as T;
}

// ---------- Relay ECIES ----------

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const INFO = enc.encode('navras-relay-v1');

export async function generateMailboxKeypair(): Promise<{ publicJwk: JsonWebKey; privateJwk: JsonWebKey }> {
  const kp = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    publicJwk: await subtle().exportKey('jwk', kp.publicKey),
    privateJwk: await subtle().exportKey('jwk', kp.privateKey)
  };
}

export interface SealedBlob { v: 1; epk: JsonWebKey; salt: string; iv: string; ct: string }

async function eciesKey(priv: CryptoKey, pub: CryptoKey, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  const shared = await subtle().deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hk = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: INFO }, hk, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

/** Used by the relay (and tests): encrypt bytes to a mailbox public key. */
export async function sealToPublicKey(publicJwk: JsonWebKey, data: Uint8Array<ArrayBuffer>): Promise<SealedBlob> {
  const recipient = await subtle().importKey('jwk', publicJwk, ECDH, false, []);
  const eph = (await subtle().generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
  const salt = randomBytes(16);
  const key = await eciesKey(eph.privateKey, recipient, salt, 'encrypt');
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, data);
  return { v: 1, epk: await subtle().exportKey('jwk', eph.publicKey), salt: b64.encode(salt), iv: b64.encode(iv), ct: b64.encode(ct) };
}

/** Device side: decrypt a relay blob with the mailbox private key. */
export async function openSealed(privateJwk: JsonWebKey, blob: SealedBlob): Promise<Uint8Array<ArrayBuffer>> {
  const priv = await subtle().importKey('jwk', privateJwk, ECDH, false, ['deriveBits']);
  const epk = await subtle().importKey('jwk', blob.epk, ECDH, false, []);
  const key = await eciesKey(priv, epk, b64.decode(blob.salt), 'decrypt');
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(blob.iv) }, key, b64.decode(blob.ct));
  return new Uint8Array(pt);
}
