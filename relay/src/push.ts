// Scheduled Web Push. The phone encrypts every reminder itself (RFC 8291, to its own push
// subscription keys) and uploads only { time, ciphertext }. At that minute the relay forwards the
// ciphertext to the browser's push service with a VAPID signature (RFC 8292). The relay never
// sees reminder text — only when to deliver an opaque blob.

import { sha256Hex, randomAlias, randomToken } from './crypto';
import { muteHash } from './sender';

export interface PushEnv {
  ALIASES: KVNamespace;
  BLOBS: R2Bucket;
  VAPID_PUBLIC: string;       // base64url raw P-256 public key (65 bytes)
  VAPID_PRIVATE_JWK: string;  // JSON JWK (secret)
  VAPID_SUBJECT?: string;
}

const PUSH_HOSTS = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)web\.push\.apple\.com$/];
const MAX_ITEMS = 150;
const MAX_AHEAD_MS = 15 * 864e5;

const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...(b instanceof Uint8Array ? b : new Uint8Array(b)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

const slot = (ms: number) => {
  const d = new Date(ms);
  const iso = d.toISOString(); // 2026-12-02T11:05:..
  return { hour: iso.slice(0, 13).replace(/[-T:]/g, ''), minute: iso.slice(14, 16) };
};

export async function registerDevice(env: PushEnv): Promise<{ deviceId: string; token: string }> {
  const deviceId = randomAlias(16);
  const token = randomToken();
  await env.ALIASES.put(`dev:${deviceId}`, JSON.stringify({ tokenHash: await sha256Hex(token), createdAt: new Date().toISOString() }));
  return { deviceId, token };
}

export async function authDevice(env: PushEnv, deviceId: string, req: Request): Promise<boolean> {
  const rec = await env.ALIASES.get<{ tokenHash: string }>(`dev:${deviceId}`, 'json');
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  return !!rec && !!token && (await sha256Hex(token)) === rec.tokenHash;
}

async function clearSchedule(env: PushEnv, deviceId: string) {
  const idx = await env.BLOBS.get(`pushidx/${deviceId}`);
  if (!idx) return;
  const keys = ((await idx.json<(string | { k: string })[]>()) ?? []).map(x => (typeof x === 'string' ? x : x.k));
  for (let i = 0; i < keys.length; i += 500) await env.BLOBS.delete(keys.slice(i, i + 500));
  await env.BLOBS.delete(`pushidx/${deviceId}`);
}

/** Delivery health per device, so the phone can see (and repair) what happened. */
export interface PushStat { lastPut?: number; scheduled?: number; lastSent?: number; lastStatus?: number; gone?: number; sent?: number; failed?: number }
async function stat(env: PushEnv & { BLOBS: R2Bucket }, deviceId: string): Promise<PushStat> {
  const o = await env.BLOBS.get(`pushstat/${deviceId}`);
  return o ? ((await o.json<PushStat>()) ?? {}) : {};
}
async function setStat(env: PushEnv & { BLOBS: R2Bucket }, deviceId: string, patch: Partial<PushStat>) {
  await env.BLOBS.put(`pushstat/${deviceId}`, JSON.stringify({ ...(await stat(env, deviceId)), ...patch }));
}
export async function pushStatus(env: PushEnv & { BLOBS: R2Bucket }, deviceId: string): Promise<PushStat & { pending: number }> {
  const idx = await env.BLOBS.get(`pushidx/${deviceId}`);
  const keys = idx ? ((await idx.json<(string | { k: string })[]>()) ?? []).map(x => (typeof x === 'string' ? x : x.k)) : [];
  const now = new Date();
  const cur = `${now.toISOString().slice(0, 13).replace(/[-T:]/g, '')}/${now.toISOString().slice(14, 16)}`;
  return { ...(await stat(env, deviceId)), pending: keys.filter(k => k.slice(5, 18) >= cur).length };
}

/** Replace a device's whole schedule. */
export async function putSchedule(env: PushEnv & { BLOBS: R2Bucket }, deviceId: string, body: { endpoint: string; items: { id: string; at: number; body: string; urgent?: boolean; ttl?: number; h?: string }[]; watch?: { aliases?: string[]; body?: string } }): Promise<number> {
  let host: string;
  try { const u = new URL(body.endpoint); if (u.protocol !== 'https:') throw 0; host = u.hostname; } catch { throw new Error('bad_endpoint'); }
  if (!PUSH_HOSTS.some(re => re.test(host))) throw new Error('unsupported_push_service');
  const now = Date.now();
  const items = (body.items ?? []).filter(i => i.at > now - 60e3 && i.at < now + MAX_AHEAD_MS && typeof i.body === 'string' && i.body.length < 6000).slice(0, MAX_ITEMS);
  // Only reminders that are new or changed are written (each has a fingerprint from the phone); the
  // ones already stored stay; the ones gone are deleted (deletes are free). Keeps storage writes low.
  const prevIdx = await (await env.BLOBS.get(`pushidx/${deviceId}`))?.json<(string | { k: string; h?: string; e?: string })[]>().catch(() => []) ?? [];
  const prev = new Map(prevIdx.map(x => (typeof x === 'string' ? [x, { k: x }] : [x.k, x])) as [string, { k: string; h?: string; e?: string }][]);
  const next: { k: string; h?: string; e: string }[] = [];
  for (const it of items) {
    const s = slot(it.at);
    const key = `push/${s.hour}/${s.minute}/${deviceId}/${String(it.id).replace(/[^\w-]/g, '').slice(0, 40)}`;
    const h = typeof it.h === 'string' ? it.h.slice(0, 64) : undefined;
    const old = prev.get(key);
    if (h && old?.h === h && old.e === body.endpoint) { next.push({ k: key, h, e: body.endpoint }); continue; }
    // ttl: how long the push service keeps it if the phone is offline (default 1 h, max 24 h).
    const ttl = Math.max(60, Math.min(86400, Math.round(it.ttl ?? 3600)));
    // The job also rides in the metadata (when small enough), so sending needs no read.
    const meta = body.endpoint.length + it.body.length < 1900 ? { e: body.endpoint, b: it.body, u: it.urgent ? '1' : '', t: String(ttl) } : undefined;
    await env.BLOBS.put(key, JSON.stringify({ endpoint: body.endpoint, body: it.body, at: it.at, urgent: !!it.urgent, ttl }), meta ? { customMetadata: meta } : undefined);
    next.push({ k: key, h, e: body.endpoint });
  }
  const keep = new Set(next.map(x => x.k));
  const gone = [...prev.keys()].filter(k => !keep.has(k));
  for (let i = 0; i < gone.length; i += 500) await env.BLOBS.delete(gone.slice(i, i + 500));
  const changed = gone.length || next.length !== prev.size || next.some(x => prev.get(x.k)?.h !== x.h || !x.h);
  if (changed) await env.BLOBS.put(`pushidx/${deviceId}`, JSON.stringify(next));
  if (body.watch) await setWatch(env, deviceId, body.endpoint, body.watch);
  if (changed) await setStat(env, deviceId, { lastPut: now, scheduled: next.length, gone: undefined });
  return next.length;
}

export async function deleteDevice(env: PushEnv, deviceId: string) {
  await clearSchedule(env, deviceId);
  await setWatch(env, deviceId, '', undefined).catch(() => {});
  await env.BLOBS.delete(`pushstat/${deviceId}`);
  await env.ALIASES.delete(`dev:${deviceId}`);
  await env.BLOBS.delete(`erase/device/${deviceId}`).catch(() => {});
}

const te = new TextEncoder();
const concat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}
/** RFC 8291 aes128gcm (same as the app's encryptPush) — used only for owner system alerts. */
export async function encryptPush(payload: string, uaPublic: Uint8Array, auth: Uint8Array): Promise<Uint8Array> {
  const as = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', as.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as any, as.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(te.encode(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return concat(header, asPublic, ct);
}

async function deliver(env: PushEnv, endpoint: string, body: Uint8Array): Promise<Response> {
  return fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `vapid t=${await vapidJwt(env, new URL(endpoint).origin)}, k=${env.VAPID_PUBLIC}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
    body
  });
}

export async function pushToSubscription(env: PushEnv, sub: { endpoint: string; p256dh: string; auth: string }, msg: object): Promise<number> {
  const body = await encryptPush(JSON.stringify(msg), fromB64(sub.p256dh), fromB64(sub.auth));
  return (await deliver(env, sub.endpoint, body)).status;
}

let signingKey: CryptoKey | undefined;
async function vapidJwt(env: PushEnv, aud: string): Promise<string> {
  signingKey ??= await crypto.subtle.importKey('jwk', JSON.parse(env.VAPID_PRIVATE_JWK), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (o: object) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT ?? 'mailto:push@navras.org' })}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64u(sig)}`;
}

/** Called every minute by cron: deliver everything due (with a 10-minute catch-up window). */
/** Sends reminders that are due. Built for the free plan's 50 outside requests per run: the job rides
 *  in the object's metadata (no read per reminder), deletions go in one batch, and stats are written
 *  once per phone. Returns how many outside requests it used; what is left is sent next minute. */
export async function sendDue(env: PushEnv, budget = 40): Promise<number> {
  const now = Date.now();
  const hours = [...new Set([slot(now - 10 * 60e3).hour, slot(now).hour])];
  let used = 0;
  const done: string[] = [];
  const perDevice = new Map<string, { ok: number; bad: number; gone?: number; status?: number }>();
  const jwt = new Map<string, string>();
  outer: for (const hour of hours) {
    const list = await env.BLOBS.list({ prefix: `push/${hour}/`, limit: 1000, include: ['customMetadata'] } as any);
    used++;
    for (const o of list.objects) {
      const minute = o.key.split('/')[2];
      const due = Date.UTC(+hour.slice(0, 4), +hour.slice(4, 6) - 1, +hour.slice(6, 8), +hour.slice(8, 10), +minute);
      if (due > now) continue;
      if (used >= budget - 3) break outer;                // keep room for the batch delete and stats
      done.push(o.key);
      if (now - due > 60 * 60e3) continue;                 // stale
      const meta = (o as any).customMetadata ?? {};
      let job: { endpoint: string; body: string; urgent?: boolean; ttl?: number };
      if (meta.e && meta.b) job = { endpoint: meta.e, body: meta.b, urgent: meta.u === '1', ttl: Number(meta.t) || 3600 };
      else { const obj = await env.BLOBS.get(o.key); used++; if (!obj) continue; job = await obj.json<any>(); }
      const deviceId = o.key.split('/')[3];
      const d = perDevice.get(deviceId) ?? { ok: 0, bad: 0 };
      try {
        const aud = new URL(job.endpoint).origin;
        if (!jwt.has(aud)) jwt.set(aud, await vapidJwt(env, aud));
        const r = await fetch(job.endpoint, {
          method: 'POST',
          headers: { authorization: `vapid t=${jwt.get(aud)}, k=${env.VAPID_PUBLIC}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(job.ttl ?? 3600), urgency: 'high' },
          body: fromB64(job.body)
        });
        used++;
        d.status = r.status;
        if (r.status === 404 || r.status === 410) d.gone = now; else if (r.ok) d.ok++; else d.bad++;
      } catch { d.bad++; }
      perDevice.set(deviceId, d);
    }
  }
  if (done.length) { await env.BLOBS.delete(done); used++; }
  for (const [deviceId, d] of perDevice) {
    if (used >= budget) break;
    if (d.gone) { await clearSchedule(env, deviceId); used += 3; }   // the phone re-subscribes on its next check
    const st = await stat(env as any, deviceId);
    await setStat(env as any, deviceId, { lastStatus: d.status, ...(d.gone ? { gone: d.gone } : {}), ...(d.ok ? { lastSent: now, sent: (st.sent ?? 0) + d.ok } : {}), ...(d.bad ? { failed: (st.failed ?? 0) + d.bad } : {}) });
    used += 3;
  }
  return used;
}


// ---- "New email arrived" pushes ----
// The phone uploads, with its schedule, the list of its Navras addresses and one notification it
// has already encrypted to itself ("New email: open Navras"). When mail reaches one of those
// addresses the relay sends that same opaque blob to the phone. The relay never learns what the
// email says, only that one arrived.
interface Watch { endpoint: string; body: string; aliases: string[]; mute?: string[] }
const ALIAS_RE = /^[a-z0-9]{6,32}$/;

export async function setWatch(env: PushEnv, deviceId: string, endpoint: string, w?: { aliases?: string[]; body?: string; mute?: string[] }) {
  const prevObj = await env.BLOBS.get(`pushwatch/${deviceId}`);
  const prev = prevObj ? await prevObj.json<Watch>() : undefined;
  const aliases = w?.body && typeof w.body === 'string' && w.body.length < 4000 ? [...new Set((w.aliases ?? []).map(a => String(a).toLowerCase()).filter(a => ALIAS_RE.test(a)))].slice(0, 50) : [];
  const gone = (prev?.aliases ?? []).filter(a => !aliases.includes(a));
  for (const a of gone) {
    const list = (await env.ALIASES.get<string[]>(`watch:${a}`, 'json')) ?? [];
    const next = list.filter(d => d !== deviceId);
    next.length ? await env.ALIASES.put(`watch:${a}`, JSON.stringify(next)) : await env.ALIASES.delete(`watch:${a}`);
  }
  for (const a of aliases) {
    const list = (await env.ALIASES.get<string[]>(`watch:${a}`, 'json')) ?? [];
    if (!list.includes(deviceId)) await env.ALIASES.put(`watch:${a}`, JSON.stringify([...list, deviceId].slice(-10)));
  }
  const mute = Array.isArray(w?.mute) ? [...new Set(w!.mute.map(String).filter(h => /^[0-9a-f]{32}$/.test(h)))].slice(0, 2000) : [];
  // Rewritten only when what it says changes (the alert text is re-encrypted on every sync, so it isn't compared).
  const same = prev && prev.endpoint === endpoint && JSON.stringify(prev.aliases) === JSON.stringify(aliases) && JSON.stringify((prev as any).mute ?? []) === JSON.stringify(mute);
  if (aliases.length && !same) await env.BLOBS.put(`pushwatch/${deviceId}`, JSON.stringify({ endpoint, body: w!.body, aliases, mute }));
  else await env.BLOBS.delete(`pushwatch/${deviceId}`);
}

/** Mail arrived for `alias`: tell the phones watching it (at most once a minute per phone). */
export async function notifyWatchers(env: PushEnv, alias: string, sender?: { key?: string; ping?: boolean }): Promise<number> {
  const devs = (await env.ALIASES.get<string[]>(`watch:${alias}`, 'json')) ?? [];
  const h = sender?.key && !sender.ping ? await muteHash(alias, sender.key) : undefined;
  let n = 0;
  for (const dev of devs) {
    // At most one "new email" alert a minute per phone (noted in R2: KV allows few writes a day).
    const recent = await env.BLOBS.head(`pwt/${dev}`);
    if (recent && Date.now() - recent.uploaded.getTime() < 60e3) continue;
    const o = await env.BLOBS.get(`pushwatch/${dev}`);
    if (!o) continue;
    const w = await o.json<Watch>();
    if (h && w.mute?.includes(h)) continue;     // a sender this phone ignores: no ping
    try {
      const r = await fetch(w.endpoint, {
        method: 'POST',
        headers: { authorization: `vapid t=${await vapidJwt(env, new URL(w.endpoint).origin)}, k=${env.VAPID_PUBLIC}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '43200', urgency: 'high', topic: 'navras-mail' },
        body: fromB64(w.body)
      });
      if (r.status === 404 || r.status === 410) await setStat(env as any, dev, { gone: Date.now(), lastStatus: r.status });
      await setStat(env as any, dev, { lastMailPush: Date.now(), lastMailStatus: r.status } as any);
      if (r.ok) { n++; await env.BLOBS.put(`pwt/${dev}`, '1'); }
    } catch { /* best effort */ }
  }
  return n;
}
