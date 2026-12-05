// Cross-device sync. Each "space" holds one encrypted copy of a vault plus its encrypted files.
// The key never reaches the relay: it lives only on the paired devices (inside the pairing link's
// #fragment). The relay sees opaque bytes, a revision number and sizes.
import { sha256Hex, randomAlias, randomToken } from './crypto';
import type { Env } from './index';

const MAX_VAULT = 25e6, MAX_BLOB = 20e6, MAX_SPACE = 500e6;
type Space = { tokenHash: string; created: number; bytes?: number };

const ok = (body: unknown, status = 200, extra: Record<string, string> = {}, cors: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors, ...extra } });

async function auth(env: Env, id: string, req: Request): Promise<Space | null> {
  if (!/^[a-z0-9]{16,40}$/.test(id)) return null;
  const sp = await env.ALIASES.get<Space>(`sync:${id}`, 'json');
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!sp || !token) return null;
  return (await sha256Hex(token)) === sp.tokenHash ? sp : null;
}

async function spaceBytes(env: Env, id: string): Promise<number> {
  let total = 0, cursor: string | undefined;
  do {
    const l = await env.BLOBS.list({ prefix: `sync/${id}/`, cursor });
    for (const o of l.objects) total += o.size;
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  return total;
}

/** Routes under /v1/sync. Returns undefined when the path isn't a sync route. */
export async function handleSync(req: Request, env: Env, parts: string[], cors: Record<string, string>, limits: { rateLimited: (b: string, n: number) => Promise<boolean>; overLimit: () => Promise<boolean> }): Promise<Response | undefined> {
  if (parts[1] !== 'sync') return undefined;
  const J = (b: unknown, s = 200, e: Record<string, string> = {}) => ok(b, s, e, cors);

  // POST /v1/sync → a new space { id, token }
  if (req.method === 'POST' && !parts[2]) {
    if (await limits.rateLimited('sync-new', 10)) return J({ error: 'rate_limited' }, 429);
    const id = randomAlias(12) + randomAlias(8);
    const token = randomToken();
    await env.ALIASES.put(`sync:${id}`, JSON.stringify({ tokenHash: await sha256Hex(token), created: Date.now() } satisfies Space));
    return J({ id, token }, 201);
  }

  const id = parts[2] ?? '';
  const sp = await auth(env, id, req);
  if (!sp) return J({ error: 'unauthorised' }, 401);

  // GET /v1/sync/:id/vault  (header x-rev; ?have=<rev> → 204 when unchanged)
  if (parts[3] === 'vault' && req.method === 'GET') {
    const head = await env.BLOBS.head(`sync/${id}/vault`);
    if (!head) return J({ error: 'empty' }, 404);
    const rev = head.customMetadata?.rev ?? '0';
    if (new URL(req.url).searchParams.get('have') === rev) return new Response(null, { status: 204, headers: { 'x-rev': rev, 'access-control-expose-headers': 'x-rev', ...cors } });
    const obj = await env.BLOBS.get(`sync/${id}/vault`);
    if (!obj) return J({ error: 'empty' }, 404);
    return new Response(obj.body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-rev': rev, 'access-control-expose-headers': 'x-rev', ...cors } });
  }
  // PUT /v1/sync/:id/vault  (header x-base-rev: the rev this upload was merged on; 409 if someone was faster)
  if (parts[3] === 'vault' && req.method === 'PUT') {
    if (await limits.overLimit()) return J({ error: 'storage_full' }, 507);
    const body = await req.arrayBuffer();
    if (body.byteLength > MAX_VAULT) return J({ error: 'too_large' }, 413);
    if (body.byteLength < 20) return J({ error: 'empty' }, 400);
    const head = await env.BLOBS.head(`sync/${id}/vault`);
    const cur = Number(head?.customMetadata?.rev ?? 0);
    const base = Number(req.headers.get('x-base-rev') ?? -1);
    if (head && base !== cur) return J({ error: 'conflict', rev: String(cur) }, 409, { 'x-rev': String(cur), 'access-control-expose-headers': 'x-rev' });
    const rev = String(cur + 1);
    await env.BLOBS.put(`sync/${id}/vault`, body, { customMetadata: { rev, at: String(Date.now()) } });
    return J({ rev }, 200, { 'x-rev': rev, 'access-control-expose-headers': 'x-rev' });
  }
  // GET /v1/sync/:id/blobs → ids already uploaded
  if (parts[3] === 'blobs' && req.method === 'GET' && !parts[4]) {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const l = await env.BLOBS.list({ prefix: `sync/${id}/b/`, cursor });
      for (const o of l.objects) ids.push(o.key.slice(`sync/${id}/b/`.length));
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    return J({ ids });
  }
  const blobId = parts[4] ?? '';
  if (parts[3] === 'blobs' && /^[\w-]{6,64}$/.test(blobId)) {
    const key = `sync/${id}/b/${blobId}`;
    if (req.method === 'GET') {
      const obj = await env.BLOBS.get(key);
      if (!obj) return J({ error: 'not_found' }, 404);
      return new Response(obj.body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', ...cors } });
    }
    if (req.method === 'PUT') {
      if (await limits.overLimit()) return J({ error: 'storage_full' }, 507);
      const body = await req.arrayBuffer();
      if (body.byteLength > MAX_BLOB) return J({ error: 'too_large' }, 413);
      if (await spaceBytes(env, id) + body.byteLength > MAX_SPACE) return J({ error: 'space_full' }, 507);
      await env.BLOBS.put(key, body);
      return J({ ok: true });
    }
    if (req.method === 'DELETE') { await env.BLOBS.delete(key); return J({ ok: true }); }
  }
  // DELETE /v1/sync/:id → stop syncing and erase the copy
  if (req.method === 'DELETE' && !parts[3]) {
    let cursor: string | undefined;
    do {
      const l = await env.BLOBS.list({ prefix: `sync/${id}/`, cursor });
      if (l.objects.length) await env.BLOBS.delete(l.objects.map(o => o.key));
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    await env.ALIASES.delete(`sync:${id}`);
    return J({ ok: true });
  }
  return J({ error: 'not_found' }, 404);
}
