/* Typed loosely: WebCrypto BufferSource generics are stricter than needed for this test. */
import { it, expect } from 'vitest';
import { encryptPush } from '../src/lib/push';
import { wish, whatsappLink } from '../src/lib/wishes';
import { medDueOn, planNotifications } from '../src/lib/notify';
import { emptyVault } from '../src/lib/vault';

const te = new TextEncoder();
async function hkdf(salt: any, ikm: any, info: any, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}

it('RFC 8291: what the phone encrypts, the browser (user agent) can decrypt', async () => {
  // Simulate the browser's push subscription keys.
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptPush(JSON.stringify({ title: '💊 Time for Metformin' }), uaPublic, auth);
  // Decrypt per RFC 8291 §3-4.
  const salt = body.slice(0, 16), rs = new DataView(body.buffer).getUint32(16), idlen = body[20];
  expect(rs).toBe(4096); expect(idlen).toBe(65);
  const asPublic = body.slice(21, 86), ct = body.slice(86);
  const asKey = await crypto.subtle.importKey("raw", asPublic as any, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const info = new Uint8Array([...te.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(auth, ecdh, info, 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey("raw", cek as any, 'AES-GCM', false, ['decrypt']);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as any }, key, ct as any));
  expect(pt[pt.length - 1]).toBe(2);
  expect(JSON.parse(new TextDecoder().decode(pt.slice(0, -1))).title).toContain('Metformin');
});

it('medicines respect chosen weekdays', () => {
  const m = { startDate: '2026-01-01', days: [1, 3, 5] };
  expect(medDueOn(m, '2026-12-07')).toBe(true);   // Monday
  expect(medDueOn(m, '2026-12-08')).toBe(false);  // Tuesday
  expect(medDueOn({ startDate: '2026-01-01' }, '2026-12-08')).toBe(true);
  const v = emptyVault();
  v.medicines = [{ id: 'x', name: 'Vit D', times: ['09:00'], days: [0], startDate: '2026-01-01', taken: {}, createdAt: '', source: { channel: 'manual' } }];
  const meds = planNotifications(v, 14, 200).filter(p => p.title.includes('Vit D'));
  expect(meds.every(p => p.at.getDay() === 0)).toBe(true);
  expect(meds.length).toBeGreaterThanOrEqual(1);
});

it('wishes are short, personal and relation-aware', () => {
  const w = wish({ name: 'Riya Kapoor', relation: 'Sister', occasion: 'birthday', years: 30, from: 'Aarav Kapoor' });
  expect(w).toMatch(/^Happy 30th birthday, Riya!/);
  expect(w).toMatch(/— Aarav$/);
  expect(w.length).toBeLessThan(200);
  expect(wish({ name: 'Maa', relation: 'Mother', occasion: 'birthday' })).toMatch(/blessings|love/);
  expect(wish({ name: 'Neha & Rahul', occasion: 'anniversary', years: 10 })).toMatch(/10th anniversary/);
  expect(whatsappLink('hi', '98100 12345')).toBe('https://wa.me/919810012345?text=hi');
});
