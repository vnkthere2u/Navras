// Fingerprint / Face unlock using the phone's passkey system (WebAuthn with the PRF extension).
// After a successful fingerprint/face check the phone returns a 32-byte secret that only this
// passkey can produce. That secret seals a second copy of the vault's data key. Nothing about
// the fingerprint or face ever leaves the phone, and no server is involved.

import { get } from 'idb-keyval';
import { updateEnvelope } from './vault';
import { b64, rawDekWithPasscode, type VaultEnvelope } from './crypto';

const KEY = 'navras.vault.v1';
const subtle = () => crypto.subtle;
const rpId = () => (location.hostname.endsWith('navras.org') ? 'navras.org' : location.hostname);

export function bioSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials?.create;
}

export async function bioAvailable(): Promise<boolean> {
  if (!bioSupported()) return false;
  try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

export async function bioEnabled(): Promise<boolean> {
  const env = (await get(KEY)) as VaultEnvelope | undefined;
  return !!env?.bio;
}

async function prfKey(secret: ArrayBuffer): Promise<CryptoKey> {
  return subtle().importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Ask the phone for the passkey's secret (shows the fingerprint / face prompt). */
let pending: AbortController | undefined;

async function prfSecret(credId: Uint8Array, salt: Uint8Array): Promise<ArrayBuffer> {
  // Only one prompt at a time: a new tap replaces a prompt that is still waiting.
  pending?.abort();
  const ctl = new AbortController();
  pending = ctl;
  const cred = (await navigator.credentials.get({
    signal: ctl.signal,
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: rpId(), timeout: 60000, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: credId as BufferSource }],
      extensions: { prf: { eval: { first: salt as BufferSource } } } as AuthenticationExtensionsClientInputs
    }
  })) as PublicKeyCredential | null;
  const out = (cred?.getClientExtensionResults() as any)?.prf?.results?.first as ArrayBuffer | undefined;
  if (!out) throw new Error('This phone’s passkeys can’t unlock apps yet (needs Android with Chrome, or iPhone with iOS 18+).');
  return out;
}

/** Turn on: needs the passcode once, then one fingerprint/face check. */
export async function enableBio(passcode: string): Promise<void> {
  const env = (await get(KEY)) as VaultEnvelope;
  const raw = await rawDekWithPasscode(passcode, env);   // throws if the passcode is wrong
  try {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const created = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { id: rpId(), name: 'Navras' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Navras unlock', displayName: 'Navras unlock' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
        extensions: { prf: { eval: { first: salt as BufferSource } } } as AuthenticationExtensionsClientInputs
      }
    })) as PublicKeyCredential | null;
    if (!created) throw new Error('Fingerprint / face setup was cancelled');
    const credId = new Uint8Array(created.rawId);
    const ext = created.getClientExtensionResults() as any;
    if (ext?.prf?.enabled === false) throw new Error('This phone’s passkeys can’t unlock apps yet (needs Android with Chrome, or iPhone with iOS 18+).');
    // Some phones return the secret at creation; otherwise ask once more.
    const secret: ArrayBuffer = ext?.prf?.results?.first ?? (await prfSecret(credId, salt));
    const key = await prfKey(secret);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv }, key, raw as BufferSource);
    const bio = { credId: b64.encode(credId), salt: b64.encode(salt), wrappedDek: b64.encode(wrapped), wrapIv: b64.encode(iv) };
    // Only the header changes, on the latest stored copy: the data saved meanwhile is kept.
    await updateEnvelope(e => ({ ...e, bio }));
  } finally {
    raw.fill(0);
  }
}

export async function disableBio(): Promise<void> {
  await updateEnvelope(e => { const { bio: _, ...rest } = e; return rest as VaultEnvelope; });
}

/** Unlock with fingerprint / face. Returns the vault's data key. */
export async function bioUnlockKey(): Promise<CryptoKey> {
  const env = (await get(KEY)) as VaultEnvelope;
  if (!env?.bio) throw new Error('Fingerprint / face unlock is off');
  const secret = await prfSecret(b64.decode(env.bio.credId), b64.decode(env.bio.salt));
  const key = await prfKey(secret);
  const raw = await subtle().decrypt({ name: 'AES-GCM', iv: b64.decode(env.bio.wrapIv) }, key, b64.decode(env.bio.wrappedDek));
  return subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
