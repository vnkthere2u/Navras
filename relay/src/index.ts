// Navras relay — Cloudflare Worker.
//
//  • email():     receives forwarded mail at <alias>@MAIL_DOMAIN, encrypts it to that alias's
//                 public key (ECIES P-256/HKDF/AES-GCM) and stores only ciphertext in R2.
//  • fetch():     tiny API for the phone: register alias, list/get/ack ciphertext, revoke alias,
//                 and a public AMFI NAV mirror (served whole, so the server can't infer holdings).
//  • scheduled(): nightly NAV refresh + retention sweep.
//
// The relay never logs, inspects or persists plaintext. It has no user accounts.

import { sealToPublicKey, sha256Hex, randomAlias, randomToken } from './crypto';

export interface Env {
  ALIASES: KVNamespace;
  BLOBS: R2Bucket;
  MAIL_DOMAIN: string;
  MAX_MAIL_BYTES: string;
  RETENTION_DAYS: string;
}

interface AliasRecord { pub: JsonWebKey; tokenHash: string; createdAt: string }

const AMFI_URL = 'https://www.amfiindia.com/spages/NAVAll.txt';
const AMFI_KEY = 'market/amfi/NAVAll.txt';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-max-age': '86400'
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors, ...extra } });

function validJwk(k: any): k is JsonWebKey {
  return k && k.kty === 'EC' && k.crv === 'P-256' && typeof k.x === 'string' && typeof k.y === 'string' && !k.d;
}

async function authorise(env: Env, alias: string, req: Request): Promise<AliasRecord | null> {
  const rec = await env.ALIASES.get<AliasRecord>(`alias:${alias}`, 'json');
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!rec || !token) return null;
  return (await sha256Hex(token)) === rec.tokenHash ? rec : null;
}

async function rateLimited(env: Env, req: Request, bucket: string, limit: number): Promise<boolean> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  const key = `rl:${bucket}:${await sha256Hex(ip)}:${new Date().toISOString().slice(0, 13)}`;
  const n = Number((await env.ALIASES.get(key)) ?? 0);
  if (n >= limit) return true;
  await env.ALIASES.put(key, String(n + 1), { expirationTtl: 3700 });
  return false;
}

async function deleteAllForAlias(env: Env, alias: string) {
  let cursor: string | undefined;
  do {
    const list = await env.BLOBS.list({ prefix: `inbox/${alias}/`, cursor });
    if (list.objects.length) await env.BLOBS.delete(list.objects.map(o => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

async function refreshAmfi(env: Env): Promise<string> {
  const r = await fetch(AMFI_URL, { headers: { 'user-agent': 'navras-relay/0.1' } });
  if (!r.ok) throw new Error(`AMFI ${r.status}`);
  const text = await r.text();
  if (!text.includes('Scheme Code')) throw new Error('AMFI format changed');
  await env.BLOBS.put(AMFI_KEY, text, { httpMetadata: { contentType: 'text/plain; charset=utf-8' }, customMetadata: { fetchedAt: new Date().toISOString() } });
  return text;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean); // ['v1', ...]
    if (parts[0] !== 'v1') return json({ ok: true, service: 'navras-relay' });

    // POST /v1/aliases  { publicKey }
    if (req.method === 'POST' && parts[1] === 'aliases' && parts.length === 2) {
      if (await rateLimited(env, req, 'alias', 20)) return json({ error: 'rate_limited' }, 429);
      const body = await req.json<{ publicKey?: unknown }>().catch(() => ({} as { publicKey?: unknown }));
      if (!validJwk(body.publicKey)) return json({ error: 'invalid_public_key' }, 400);
      let local = '';
      for (let i = 0; i < 5; i++) {
        local = randomAlias(10);
        if (!(await env.ALIASES.get(`alias:${local}`))) break;
      }
      const token = randomToken();
      const rec: AliasRecord = { pub: body.publicKey, tokenHash: await sha256Hex(token), createdAt: new Date().toISOString() };
      await env.ALIASES.put(`alias:${local}`, JSON.stringify(rec));
      return json({ alias: `${local}@${env.MAIL_DOMAIN}`, token }, 201);
    }

    // DELETE /v1/aliases/:alias
    if (req.method === 'DELETE' && parts[1] === 'aliases' && parts[2]) {
      const alias = decodeURIComponent(parts[2]).split('@')[0].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      await deleteAllForAlias(env, alias);
      await env.ALIASES.delete(`alias:${alias}`);
      return json({ ok: true });
    }

    // /v1/inbox/:alias[/:id]
    if (parts[1] === 'inbox' && parts[2]) {
      const alias = decodeURIComponent(parts[2]).split('@')[0].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      const id = parts[3] ? decodeURIComponent(parts[3]) : undefined;
      if (id && !/^[\w-]+$/.test(id)) return json({ error: 'bad_id' }, 400);
      if (req.method === 'GET' && !id) {
        const list = await env.BLOBS.list({ prefix: `inbox/${alias}/`, limit: 200 });
        return json({ items: list.objects.map(o => ({ id: o.key.split('/').pop(), size: o.size, at: o.uploaded })) });
      }
      if (req.method === 'GET' && id) {
        const obj = await env.BLOBS.get(`inbox/${alias}/${id}`);
        if (!obj) return json({ error: 'not_found' }, 404);
        return new Response(obj.body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
      }
      if (req.method === 'DELETE' && id) {
        await env.BLOBS.delete(`inbox/${alias}/${id}`);
        return json({ ok: true });
      }
    }

    // GET /v1/market/amfi — public, identical for everyone.
    if (req.method === 'GET' && parts[1] === 'market' && parts[2] === 'amfi') {
      const obj = await env.BLOBS.get(AMFI_KEY);
      const text = obj ? await obj.text() : await refreshAmfi(env).catch(() => '');
      if (!text) return json({ error: 'unavailable' }, 503);
      return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors } });
    }

    return json({ error: 'not_found' }, 404);
  },

  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const local = message.to.split('@')[0].toLowerCase().split('+')[0];
    const rec = await env.ALIASES.get<AliasRecord>(`alias:${local}`, 'json');
    if (!rec) { message.setReject('Unknown recipient'); return; }
    if (message.rawSize > Number(env.MAX_MAIL_BYTES)) { message.setReject('Message too large'); return; }
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
    const sealed = await sealToPublicKey(rec.pub, raw);
    raw.fill(0);
    const id = `${Date.now()}-${randomAlias(6)}`;
    await env.BLOBS.put(`inbox/${local}/${id}`, JSON.stringify(sealed), { httpMetadata: { contentType: 'application/json' } });
  },

  async scheduled(_: ScheduledController, env: Env): Promise<void> {
    await refreshAmfi(env).catch(() => { /* retry next night; last good copy keeps serving */ });
    // Retention sweep: ciphertext the phone never collected is deleted after RETENTION_DAYS.
    const cutoff = Date.now() - Number(env.RETENTION_DAYS) * 864e5;
    let cursor: string | undefined;
    do {
      const list = await env.BLOBS.list({ prefix: 'inbox/', cursor });
      const old = list.objects.filter(o => o.uploaded.getTime() < cutoff).map(o => o.key);
      if (old.length) await env.BLOBS.delete(old);
      cursor = list.truncated ? list.cursor : undefined;
    } while (cursor);
  }
} satisfies ExportedHandler<Env>;
