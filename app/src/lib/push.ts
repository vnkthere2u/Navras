// Locked-screen reminders via Web Push.
// Each reminder is encrypted ON THIS PHONE to the browser's own push keys (RFC 8291, aes128gcm),
// then uploaded with only its delivery time. The relay forwards the opaque bytes at that minute.

import type { VaultData } from './types';
import { planNotifications } from './notify';
import { sha256Hex } from './crypto';

const te = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;
const b64u = (b: ArrayBuffer | Uint8Array) => {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await subtle().importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, bytes * 8));
}

/** RFC 8291 message encryption for a push subscription (uaPublic = p256dh, 65 bytes; auth = 16 bytes). */
export async function encryptPush(payload: string, uaPublic: Uint8Array, auth: Uint8Array): Promise<Uint8Array> {
  const as = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await subtle().exportKey('raw', as.publicKey));
  const uaKey = await subtle().importKey('raw', uaPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle().importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, concat(te.encode(payload), new Uint8Array([2])) as BufferSource));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return concat(header, asPublic, ct);
}

const base = (url: string) => url.replace(/\/$/, '');

export function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function subscription(relayUrl: string, create: boolean): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) {
    const { publicKey } = await (await fetch(`${base(relayUrl)}/v1/push/vapid`)).json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(publicKey) as BufferSource });
  }
  return sub;
}

/** Ask permission, subscribe, register this device with the relay. */
export async function enablePush(relayUrl: string): Promise<{ deviceId: string; token: string; endpoint: string }> {
  if (!pushSupported()) throw new Error('This browser can’t receive push reminders. On iPhone, add Navras to the Home Screen first.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for Navras. Allow them in your browser’s site settings.');
  const sub = await subscription(relayUrl, true);
  if (!sub) throw new Error('Could not subscribe to push');
  const r = await fetch(`${base(relayUrl)}/v1/devices`, { method: 'POST' });
  if (!r.ok) throw new Error(`Relay refused device (${r.status})`);
  const { deviceId, token } = await r.json();
  return { deviceId, token, endpoint: sub.endpoint };
}

export async function disablePush(relayUrl: string, deviceId: string, token: string) {
  const sub = await subscription(relayUrl, false);
  await sub?.unsubscribe().catch(() => {});
  await fetch(`${base(relayUrl)}/v1/devices/${deviceId}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }).catch(() => {});
}

let lastHash = '';

/** Encrypt the next 14 days of reminders and replace the device's schedule on the relay. */
export async function syncPushSchedule(v: VaultData, extra: { id: string; at: Date; title: string; body: string }[] = [], force = false): Promise<number> {
  const push = v.push;
  if (!push?.enabled || !v.settings.relayUrl) return 0;
  const sub = await subscription(v.settings.relayUrl, false);
  if (!sub) return 0;
  const plan = [...planNotifications(v, 14, 140).map(p => ({ id: String(p.id), at: p.at, title: p.title, body: p.body })), ...extra];
  // Addresses to be told about: "new email arrived" pushes for every inbox in this vault.
  const aliases = v.mailboxes.filter(m => m.status !== 'revoked' && !m.sample && v.settings.newMailAlerts !== false).map(m => m.alias.split('@')[0].toLowerCase()).sort();
  // Senders you ignored, as salted hashes per address, so the relay can skip the "new email"
  // ping for them without ever storing who they are.
  const ignored = v.senders.filter(s => s.decision === 'ignore').map(s => s.sender.toLowerCase());
  const mute: string[] = [];
  for (const a of aliases) for (const k of ignored) mute.push((await sha256Hex(`navras-mute|${a}|${k}`)).slice(0, 32));
  const hash = JSON.stringify(plan.map(p => [p.id, +p.at, p.title, p.body])) + sub.endpoint + aliases.join(',') + mute.join('');
  if (!force && hash === lastHash) return plan.length;
  const p256dh = new Uint8Array(sub.getKey('p256dh')!);
  const auth = new Uint8Array(sub.getKey('auth')!);
  const items = [];
  for (const p of plan) {
    const urgent = p.title.startsWith('💊');
    const body = await encryptPush(JSON.stringify({ title: p.title, body: p.body, tag: p.id, urgent }), p256dh, auth);
    // If the phone is offline when it's due, keep it waiting until it reconnects:
    // medicines 3 h, flight alerts 3 h, everything else (brief, dues, renewals) 12 h.
    const ttl = urgent || p.title.startsWith('✈') ? 3 * 3600 : 12 * 3600;
    // A fingerprint of what the reminder says and when: the relay rewrites only reminders that changed.
    const h = (await sha256Hex(JSON.stringify([p.id, +p.at, p.title, p.body, urgent, ttl, sub.endpoint]))).slice(0, 32);
    items.push({ id: p.id, at: +p.at, body: b64u(body), urgent, ttl, h });
  }
  const r = await fetch(`${base(v.settings.relayUrl)}/v1/push/${push.deviceId}/schedule`, {
    method: 'PUT', headers: { authorization: `Bearer ${push.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint, items, watch: { aliases, mute, body: b64u(await encryptPush(JSON.stringify({ title: '📬 New email for Navras', body: 'Open Navras to see what changed.', tag: 'navras-mail', kind: 'mail' }), p256dh, auth)) } })
  });
  if (!r.ok) throw new Error(`Reminder sync failed (${r.status})`);
  lastHash = hash;
  return items.length;
}

export interface PushHealth { pending: number; lastPut?: number; lastSent?: number; lastStatus?: number; gone?: number; sent?: number; failed?: number }

/**
 * Check delivery health with the relay and repair it: a push subscription that the phone's push
 * service has expired (or a device the relay no longer knows) is renewed and the schedule re-sent.
 * Returns the health after any repair, plus what was done.
 */
export async function checkAndRepairPush(v: VaultData, save: (push: NonNullable<VaultData['push']>) => Promise<void>): Promise<{ health?: PushHealth; repaired?: string }> {
  const push = v.push;
  if (!push?.enabled || !v.settings.relayUrl || !pushSupported()) return {};
  if (Notification.permission !== 'granted') return { repaired: 'Notifications are blocked for Navras in the browser settings' };
  const relay = v.settings.relayUrl;
  const status = async (p: { deviceId: string; token: string }) => fetch(`${base(relay)}/v1/push/${p.deviceId}/status`, { headers: { authorization: `Bearer ${p.token}` } });
  let r = await status(push);
  let current = { ...push };
  let repaired: string | undefined;
  if (r.status === 401 || r.status === 404) {
    // The relay forgot this device: register again with a fresh subscription.
    const reg = await navigator.serviceWorker.ready;
    await (await reg.pushManager.getSubscription())?.unsubscribe().catch(() => {});
    const fresh = await enablePush(relay);
    current = { ...push, deviceId: fresh.deviceId, token: fresh.token, endpoint: fresh.endpoint };
    await save(current);
    repaired = 'Registered this phone again';
  } else if (r.ok) {
    const h = (await r.json()) as PushHealth;
    const sub = await subscription(relay, false);
    if (h.gone || !sub || sub.endpoint !== push.endpoint) {
      const reg = await navigator.serviceWorker.ready;
      await sub?.unsubscribe().catch(() => {});
      const { publicKey } = await (await fetch(`${base(relay)}/v1/push/vapid`)).json();
      const n = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(publicKey) as BufferSource });
      current = { ...push, endpoint: n.endpoint };
      await save(current);
      repaired = 'Renewed the push subscription';
    } else if (h.pending > 0 || !planNotifications(v, 14, 140).length) {
      return { health: h };
    }
  } else return { repaired: `Relay error ${r.status}` };
  await syncPushSchedule({ ...v, push: current }, [], true);
  r = await status(current);
  return { health: r.ok ? ((await r.json()) as PushHealth) : undefined, repaired: repaired ?? 'Re-sent the reminder schedule' };
}

/** Owner only: receive server alerts (storage) on this phone. Shares this browser's push keys with the relay. */
export async function subscribeOwnerAlerts(relayUrl: string, code: string): Promise<void> {
  if (!pushSupported()) throw new Error('This browser can’t receive push notifications');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Allow notifications for Navras first');
  const sub = await subscription(relayUrl, true);
  if (!sub) throw new Error('Could not subscribe to push');
  const r = await fetch(`${base(relayUrl)}/v1/admin/subscribe`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-code': code },
    body: JSON.stringify({ endpoint: sub.endpoint, p256dh: b64u(sub.getKey('p256dh')!), auth: b64u(sub.getKey('auth')!) })
  });
  if (r.status === 401) throw new Error('Wrong owner code');
  if (!r.ok) throw new Error(`Relay error ${r.status}`);
}

export async function fetchUsage(relayUrl: string, code: string, refresh = false) {
  const r = await fetch(`${base(relayUrl)}/v1/admin/usage`, { method: refresh ? 'POST' : 'GET', headers: { 'x-admin-code': code } });
  if (r.status === 401) throw new Error('Wrong owner code');
  if (!r.ok) throw new Error(`Relay error ${r.status}`);
  return (await r.json()) as { bytes: number; limitBytes: number; pct: number; at: string; blocked: boolean; alerted: number };
}
