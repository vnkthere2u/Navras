// Copies of delivered reminders, sealed by the service worker to a key whose private half lives only
// inside the locked vault. Used to rebuild medicines and reminders if the vault's data is ever lost.
import { get, set, del, keys } from 'idb-keyval';

export const PUB_KEY = 'navras.pushkey.pub';
export interface SealedPush { eph: JsonWebKey; iv: number[]; ct: number[] }
export interface KeptPush { tag: string; title?: string; body?: string; got: number }

const algo = { name: 'ECDH', namedCurve: 'P-256' } as const;
const aes = async (shared: ArrayBuffer, use: KeyUsage) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', shared), 'AES-GCM', false, [use]);

/** In the service worker: seal one reminder to the vault's public key (nothing kept without one). */
export async function sealPush(p: KeptPush): Promise<SealedPush | undefined> {
  const pubJwk = (await get(PUB_KEY)) as JsonWebKey | undefined;
  if (!pubJwk) return undefined;
  const pub = await crypto.subtle.importKey('jwk', pubJwk, algo, false, []);
  const eph = (await crypto.subtle.generateKey(algo, true, ['deriveBits'])) as CryptoKeyPair;
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub } as any, eph.privateKey, 256);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(shared, 'encrypt'), new TextEncoder().encode(JSON.stringify(p))));
  return { eph: await crypto.subtle.exportKey('jwk', eph.publicKey), iv: [...iv], ct: [...ct] };
}

/** In the app: make sure a key pair exists (private half returned for the vault, public half stored for the worker). */
export async function ensurePushKey(privJwk?: JsonWebKey): Promise<JsonWebKey> {
  if (privJwk) {
    const { d: _d, key_ops: _k, ...pub } = privJwk as any;
    await set(PUB_KEY, { ...pub, key_ops: [] });
    return privJwk;
  }
  const kp = (await crypto.subtle.generateKey(algo, true, ['deriveBits'])) as CryptoKeyPair;
  await set(PUB_KEY, await crypto.subtle.exportKey('jwk', kp.publicKey));
  return crypto.subtle.exportKey('jwk', kp.privateKey);
}

/** In the app: open and remove every kept reminder copy (they move into the vault). */
export async function takeKeptPushes(privJwk: JsonWebKey): Promise<KeptPush[]> {
  const priv = await crypto.subtle.importKey('jwk', privJwk, algo, false, ['deriveBits']);
  const out: KeptPush[] = [];
  for (const k of (await keys()).map(String).filter(k => k.startsWith('navras.push.'))) {
    const s = (await get(k)) as SealedPush | undefined;
    try {
      if (s?.eph) {
        const eph = await crypto.subtle.importKey('jwk', s.eph, algo, false, []);
        const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: eph } as any, priv, 256);
        out.push(JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(s.iv) }, await aes(shared, 'decrypt'), new Uint8Array(s.ct)))));
      }
    } catch { /* sealed to an older key: unreadable, dropped */ }
    await del(k);
  }
  return out;
}
