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
import { senderKey, ALWAYS_PING } from './sender';
import { MODELS, readWithEngine, readDocument, readFile, reviewDoc, needsDeep, buildPrompt } from './engine';
import { budget, room, charge, cost } from './budget';
import { guarded, QuotaError, type Need } from './opsguard';
import { alertOwner } from './usage';
import * as G from './google';
import * as K from './knowledge';
import { pushStatus, registerDevice, authDevice, putSchedule, deleteDevice, sendDue, notifyWatchers } from './push';
import { checkUsage, currentUsage, overLimit, addAdminSub, HARD_STOP_PCT } from './usage';

export interface Env {
  ALIASES: KVNamespace;
  BLOBS: R2Bucket;
  MAIL_DOMAIN: string;
  MAX_MAIL_BYTES: string;
  RETENTION_DAYS: string;
  VAPID_PUBLIC: string;
  VAPID_PRIVATE_JWK: string;
  STORAGE_LIMIT_GB?: string;
  ADMIN_CODE?: string;
  ALERT_EMAIL?: string;
  ALERT_MAILER?: SendEmail;
  AI?: Ai;
  ENGINE_DAILY_PER_ADDRESS?: string;
  ENGINE_DEFAULT?: string;          // "deep" (24B) or "fast" (8B)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  TOKEN_KEY?: string;
  ENGINE_DAILY_TOTAL?: string;
}

interface AliasRecord { pub: JsonWebKey; tokenHash: string; createdAt: string }

import { buildTicker, type Ticker } from './ticker';
import { handleSync } from './sync';
import { rollPrev } from './amfi';
const AMFI_URL = 'https://www.amfiindia.com/spages/NAVAll.txt';
const AMFI_KEY = 'market/amfi/NAVAll.txt';
const AMFI_PREV_KEY = 'market/amfi/prev.txt';
const EQ_KEY = 'market/equity/latest.csv';
const FX_KEY = 'market/fx/latest.json';
const TICKER_KEY = 'market/ticker.json';

/** Refresh the ticker snapshot (all prices together). */
async function refreshTicker(env: Env): Promise<string> {
  const old = await env.BLOBS.get(TICKER_KEY);
  const snap = await buildTicker(old ? await old.json<Ticker>() : undefined);
  const body = JSON.stringify(snap);
  await env.BLOBS.put(TICKER_KEY, body, { httpMetadata: { contentType: 'application/json' } });
  return body;
}
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; navras-relay/0.2)' };

/** BSE end-of-day bhavcopy (includes ISIN) → compact "ISIN,SYMBOL,CLOSE,DATE,PREV" CSV (PREV = previous close, for the day's change). */
async function refreshEquity(env: Env): Promise<string> {
  for (let back = 0; back < 8; back++) {
    const d = new Date(Date.now() + 5.5 * 3600e3 - back * 864e5); // IST calendar day
    const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
    const url = `https://www.bseindia.com/download/BhavCopy/Equity/BhavCopy_BSE_CM_0_0_0_${ymd}_F_0000.CSV`;
    const r = await fetch(url, { headers: { ...UA, referer: 'https://www.bseindia.com/' } }).catch(() => undefined);
    if (!r?.ok) continue;
    const text = await r.text();
    const lines = text.split(/\r?\n/);
    const head = lines[0].split(',').map(s => s.trim());
    const iIsin = head.indexOf('ISIN'), iSym = head.indexOf('TckrSymb'), iClose = head.indexOf('ClsPric'), iDate = head.indexOf('TradDt'), iPrev = head.indexOf('PrvsClsgPric');
    if (iIsin < 0 || iClose < 0) continue;
    const out = ['ISIN,SYMBOL,CLOSE,DATE,PREV'];
    for (const l of lines.slice(1)) {
      const c = l.split(',');
      if (/^IN[A-Z0-9]{10}$/.test(c[iIsin] ?? '') && Number(c[iClose]) > 0) out.push(`${c[iIsin]},${c[iSym] ?? ''},${c[iClose]},${c[iDate] ?? ymd},${iPrev >= 0 ? c[iPrev] ?? '' : ''}`);
    }
    if (out.length < 100) continue;
    const csv = out.join('\n');
    await env.BLOBS.put(EQ_KEY, csv, { httpMetadata: { contentType: 'text/csv' }, customMetadata: { source: url } });
    return csv;
  }
  throw new Error('No BSE bhavcopy in the last 8 days');
}

/** Open Gmail's forwarding confirmation link and submit its "Confirm" form. */
const CONFIRMED = /confirmation success|successfully (?:confirmed|verified)|has been (?:confirmed|verified)|you have (?:confirmed|verified)|can now (?:forward|send)|forwarding (?:was|has been) (?:confirmed|verified)/i;
const titleOf = (html: string) => (html.match(/<title[^>]*>([^<]{0,80})/i)?.[1] ?? '').trim();

/** Press "Confirm" on Gmail's verification page. Success only when Google's reply says so: a page
 *  that merely loads (sign-in wall, expired link, error page) is NOT a confirmation. */
async function confirmGmailForwarding(u: URL): Promise<{ ok: boolean; step: string; status?: number; title?: string }> {
  const H = { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36', 'accept-language': 'en' };
  const page = await fetch(u.toString(), { headers: H, redirect: 'follow' }).catch(() => undefined);
  if (!page) return { ok: false, step: 'open' };
  const html = await page.text();
  if (CONFIRMED.test(html)) return { ok: true, step: 'already', status: page.status, title: titleOf(html) };
  const form = html.match(/<form[^>]*method=["']?post["']?[^>]*>([\s\S]*?)<\/form>/i) ?? html.match(/<form[^>]*>([\s\S]*?)<\/form>/i);
  if (!form) return { ok: false, step: 'no_form', status: page.status, title: titleOf(html) };
  const action = form[0].match(/action=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&');
  const body = new URLSearchParams();
  for (const inp of form[1].matchAll(/<input[^>]*>/gi)) {
    const name = inp[0].match(/name=["']([^"']+)["']/i)?.[1];
    const value = inp[0].match(/value=["']([^"']*)["']/i)?.[1] ?? '';
    if (name) body.set(name, value.replace(/&amp;/g, '&'));
  }
  const target = new URL(action ?? u.toString(), page.url || u.toString());
  if (!/(^|\.)google\.com$/.test(target.hostname)) return { ok: false, step: 'bad_action' };
  const r = await fetch(target.toString(), { method: 'POST', headers: { ...H, 'content-type': 'application/x-www-form-urlencoded', referer: page.url || u.toString() }, body, redirect: 'follow' }).catch(() => undefined);
  if (!r) return { ok: false, step: 'post_failed' };
  const out = await r.text();
  return { ok: r.ok && CONFIRMED.test(out), step: 'posted', status: r.status, title: titleOf(out) };
}

/** Per-address delivery counter (no content, no sender): lets the phone tell "Gmail never forwarded" apart from "arrived". */
async function aliasStat(env: Env, alias: string, ev: { rejected?: string }) {
  const key = `aliasstat/${alias}`;
  const cur = await env.BLOBS.get(key).then(o => (o ? o.json<{ received: number; last?: string; rejected?: number; lastRejected?: string; reason?: string }>() : { received: 0 })).catch(() => ({ received: 0 } as any));
  const now = new Date().toISOString();
  const next = ev.rejected ? { ...cur, rejected: (cur.rejected ?? 0) + 1, lastRejected: now, reason: ev.rejected } : { ...cur, received: (cur.received ?? 0) + 1, last: now };
  await env.BLOBS.put(key, JSON.stringify(next));
}

/** Daily FX reference rates with INR as base. */
async function refreshFx(env: Env): Promise<string> {
  const r = await fetch('https://open.er-api.com/v6/latest/INR', { headers: UA });
  if (!r.ok) throw new Error(`FX ${r.status}`);
  const j = await r.json<{ result: string; rates: Record<string, number>; time_last_update_utc: string }>();
  if (j.result !== 'success') throw new Error('FX source error');
  const body = JSON.stringify({ base: 'INR', rates: j.rates, time: new Date(j.time_last_update_utc).toISOString() });
  await env.BLOBS.put(FX_KEY, body, { httpMetadata: { contentType: 'application/json' } });
  return body;
}

async function cachedOr(env: Env, key: string, maxAgeH: number, refresh: (e: Env) => Promise<string>): Promise<string> {
  const obj = await env.BLOBS.get(key);
  if (obj && Date.now() - obj.uploaded.getTime() < maxAgeH * 3600e3) return obj.text();
  try { return await refresh(env); } catch { return obj ? obj.text() : ''; }
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'access-control-allow-headers': 'authorization,content-type,x-base-rev',
  'access-control-expose-headers': 'x-rev',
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

/** Knowledge lookups per address per day (kept in memory: a cap against scraping, at no storage cost). */
const lookups = new Map<string, { day: string; n: number }>();
function lookupCapped(alias: string, cap = 300): boolean {
  const day = new Date().toISOString().slice(0, 10), cur = lookups.get(alias);
  const n = cur && cur.day === day ? cur.n + 1 : 1;
  lookups.set(alias, { day, n });
  if (lookups.size > 5000) lookups.clear();
  return n > cap;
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
  // Keep each scheme's previous NAV (the one before its latest), so phones can show a true
  // one-day change even if they were not opened yesterday. Same public file for everyone.
  const old = await env.BLOBS.get(AMFI_KEY).then(o => o?.text()).catch(() => undefined);
  const oldPrev = await env.BLOBS.get(AMFI_PREV_KEY).then(o => o?.text()).catch(() => undefined);
  if (old) await env.BLOBS.put(AMFI_PREV_KEY, rollPrev(old, text, oldPrev ?? ''), { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
  await env.BLOBS.put(AMFI_KEY, text, { httpMetadata: { contentType: 'text/plain; charset=utf-8' }, customMetadata: { fetchedAt: new Date().toISOString() } });
  return text;
}

/** Owner alert when the month's free R2 operations pass 50 / 70 / 90 %. */
const opsAlert = (env: Env) => async (pct: number, t: { a: number; b: number }) => {
  await alertOwner(env as any, `Navras: ${pct}% of the free monthly storage operations used`, `Writes ${t.a.toLocaleString('en')} of 1,000,000 · reads ${t.b.toLocaleString('en')} of 10,000,000 this month. ${pct >= 90 ? 'Navras now refuses non-essential writes until the 1st so it never leaves the free tier.' : pct >= 70 ? 'Diagnostics and bookkeeping writes are now skipped.' : 'Nothing changes yet.'}`);
};
/** How much a route's storage use matters when the month runs short (opsguard.ts). */
function needOf(parts: string[]): Need {
  if (parts[1] === 'erase' || parts[1] === 'erase-key' || (parts[1] === 'aliases' && parts.length === 3)) return 'essential';   // erasing is never blocked
  if (parts[1] === 'diag' || parts[1] === 'usage') return 'optional';
  return 'normal';
}

export default {
  async fetch(req: Request, rawEnv: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const p0 = new URL(req.url).pathname.split('/').filter(Boolean);
    const env: Env = { ...rawEnv, BLOBS: guarded(rawEnv.BLOBS, needOf(p0), opsAlert(rawEnv)) };
    try { return await handle(req, env); }
    catch (e) {
      // Past the free monthly allowance: refused instead of billed. The phone keeps its data and retries.
      if (e instanceof QuotaError) return json({ error: p0[1] === 'read' || p0[1] === 'read-file' || p0[1] === 'read-doc' || p0[1] === 'review-doc' ? 'engine_busy' : 'free_tier_limit' }, p0[1]?.startsWith('read') ? 503 : 507);
      throw e;
    }
  },

  async email(message: ForwardableEmailMessage, rawEnv: Env, ctx: ExecutionContext): Promise<void> {
    // Mail to a Navras address is stored (sealed) like any write: refused past the free monthly allowance.
    const env: Env = { ...rawEnv, BLOBS: guarded(rawEnv.BLOBS, 'normal', opsAlert(rawEnv)) };
    try { await handleEmail(message, env, ctx); }
    catch (e) { if (e instanceof QuotaError) { message.setReject('Navras is at its monthly limit; please resend in a few days'); return; } throw e; }
  },

  async scheduled(controller: ScheduledController, rawEnv: Env): Promise<void> {
    // Reminder delivery is essential (it only reads and deletes, which stay cheap); the rest is normal.
    const env: Env = { ...rawEnv, BLOBS: guarded(rawEnv.BLOBS, 'normal', opsAlert(rawEnv)) };
    const essential: Env = { ...rawEnv, BLOBS: guarded(rawEnv.BLOBS, 'essential', opsAlert(rawEnv)) };
    await runScheduled(controller, env, essential).catch(e => { if (!(e instanceof QuotaError)) throw e; });
  }
} satisfies ExportedHandler<Env>;

async function handle(req: Request, env: Env): Promise<Response> {
  {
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

    // Erase-only keys: a phone can register, for each of its addresses and its reminder registration, a
    // key whose only power is deleting it (kept outside the phone's locked data, so "Erase" works even
    // when the passcode is forgotten). Stored as a hash in R2.
    //   POST /v1/erase-key {type: 'alias'|'device', id, hash}   (authorised by that item's own token)
    //   POST /v1/erase {items: [{type, id, key}]}               (the key itself is the authority)
    if (parts[1] === 'erase-key' && req.method === 'POST') {
      const b = await req.json<any>().catch(() => ({}));
      const id = String(b.id ?? '').split('@')[0].toLowerCase(), hash = String(b.hash ?? '');
      if (!/^[a-z0-9]{6,40}$/.test(id) || !/^[0-9a-f]{64}$/.test(hash) || (b.type !== 'alias' && b.type !== 'device')) return json({ error: 'bad_request' }, 400);
      const ok = b.type === 'alias' ? await authorise(env, id, req) : await authDevice(env as any, id, req);
      if (!ok) return json({ error: 'unauthorised' }, 401);
      await env.BLOBS.put(`erase/${b.type}/${id}`, hash);
      return json({ ok: true });
    }
    if (parts[1] === 'erase' && req.method === 'POST') {
      const b = await req.json<any>().catch(() => ({}));
      let done = 0;
      for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 12)) {
        const id = String(it?.id ?? '').split('@')[0].toLowerCase(), type = it?.type;
        if (!/^[a-z0-9]{6,40}$/.test(id) || (type !== 'alias' && type !== 'device') || typeof it?.key !== 'string') continue;
        const want = await (await env.BLOBS.get(`erase/${type}/${id}`))?.text();
        if (!want || want !== (await sha256Hex(it.key))) continue;
        if (type === 'alias') {
          await deleteAllForAlias(env, id);
          await G.disconnect(env as any, id).catch(() => {});      // revoked at Google too
          await env.ALIASES.delete(`alias:${id}`);
          await env.BLOBS.delete(`aliasstat/${id}`);
        } else {
          await deleteDevice(env as any, id);
        }
        await env.BLOBS.delete(`erase/${type}/${id}`);
        done++;
      }
      return json({ erased: done });
    }

    // DELETE /v1/aliases/:alias
    if (req.method === 'DELETE' && parts[1] === 'aliases' && parts[2]) {
      const alias = decodeURIComponent(parts[2]).split('@')[0].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      await deleteAllForAlias(env, alias);
      await G.disconnect(env as any, alias).catch(() => {});     // an inbox removed stops its Gmail collection too
      await env.ALIASES.delete(`alias:${alias}`);
      await env.BLOBS.delete([`aliasstat/${alias}`, `erase/alias/${alias}`]);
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
        const st = await env.BLOBS.get(`aliasstat/${alias}`);
        return json({ items: list.objects.map(o => ({ id: o.key.split('/').pop(), size: o.size, at: o.uploaded })), stats: st ? await st.json() : { received: 0 } });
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

    // GET /v1/market/amfi-prev — each scheme's previous NAV ("code;nav;date"), public, identical for everyone.
    if (req.method === 'GET' && parts[1] === 'market' && parts[2] === 'amfi-prev') {
      const obj = await env.BLOBS.get(AMFI_PREV_KEY);
      return new Response(obj ? obj.body : '', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors } });
    }

    // ---- Owner: storage usage ----
    if (parts[1] === 'admin') {
      const code = req.headers.get('x-admin-code') ?? '';
      if (!env.ADMIN_CODE || code !== env.ADMIN_CODE) return json({ error: 'unauthorised' }, 401);
      if (parts[2] === 'usage' && req.method === 'GET') return json((await currentUsage(env)) ?? (await checkUsage(env)));
      if (parts[2] === 'usage' && req.method === 'POST') return json(await checkUsage(env));
      if (parts[2] === 'subscribe' && req.method === 'POST') {
        const b = await req.json<{ endpoint: string; p256dh: string; auth: string }>();
        if (!/^https:\/\//.test(b.endpoint ?? '') || !b.p256dh || !b.auth) return json({ error: 'bad_request' }, 400);
        await addAdminSub(env, b);
        return json({ ok: true });
      }
    }

    // ---- Push reminders ----
    if (parts[1] === 'push' && parts[2] === 'vapid' && req.method === 'GET') return json({ publicKey: env.VAPID_PUBLIC });
    if (parts[1] === 'devices' && req.method === 'POST' && parts.length === 2) {
      if (await rateLimited(env, req, 'device', 20)) return json({ error: 'rate_limited' }, 429);
      return json(await registerDevice(env), 201);
    }
    if (parts[1] === 'devices' && parts[2] && req.method === 'DELETE') {
      if (!(await authDevice(env, parts[2], req))) return json({ error: 'unauthorised' }, 401);
      await deleteDevice(env, parts[2]);
      return json({ ok: true });
    }
    if (parts[1] === 'push' && parts[2] && parts[3] === 'status' && req.method === 'GET') {
      if (!(await authDevice(env, parts[2], req))) return json({ error: 'unauthorised' }, 401);
      return json(await pushStatus(env, parts[2]));
    }
    if (parts[1] === 'push' && parts[2] && parts[3] === 'schedule' && req.method === 'PUT') {
      if (!(await authDevice(env, parts[2], req))) return json({ error: 'unauthorised' }, 401);
      if (await overLimit(env)) return json({ error: 'storage_full', message: `Server storage is above ${HARD_STOP_PCT}% — reminders paused` }, 507);
      try {
        const n = await putSchedule(env, parts[2], await req.json());
        return json({ ok: true, scheduled: n });
      } catch (e: any) {
        return json({ error: e.message ?? 'bad_request' }, 400);
      }
    }

    // Shared items: the phone uploads an already-encrypted package; the key never reaches the
    // server (it travels in the link's #fragment). Kept 30 days, max 20 MB.
    // /v1/sync/... — end-to-end encrypted copies for linking more devices (see sync.ts).
    const synced = await handleSync(req, env, parts, cors, { rateLimited: (b, n) => rateLimited(env, req, b, n), overLimit: () => overLimit(env) });
    if (synced) return synced;

    if (parts[1] === 'share' && req.method === 'POST' && !parts[2]) {
      if (await rateLimited(env, req, 'share', 30)) return json({ error: 'rate_limited' }, 429);
      if (await overLimit(env)) return json({ error: 'storage_full' }, 507);
      const body = await req.arrayBuffer();
      if (body.byteLength > 20e6) return json({ error: 'too_large' }, 413);
      if (body.byteLength < 20) return json({ error: 'empty' }, 400);
      const id = randomAlias(12) + randomAlias(8);
      const expires = Date.now() + 30 * 864e5;
      await env.BLOBS.put(`share/${id}`, body, { customMetadata: { expires: String(expires) } });
      return json({ id, expires }, 201);
    }
    if (parts[1] === 'share' && req.method === 'GET' && /^[a-z0-9]{10,40}$/.test(parts[2] ?? '')) {
      const obj = await env.BLOBS.get(`share/${parts[2]}`);
      if (!obj || Number(obj.customMetadata?.expires ?? 0) < Date.now()) return json({ error: 'not_found' }, 404);
      return new Response(obj.body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', ...cors } });
    }

    // POST /v1/gmail/confirm {link} — the phone asks the relay to press "Confirm" on Gmail's
    // forwarding-verification page (a browser can't, because of cross-site rules). The link comes
    // from the phone (which decrypted the verification mail); the relay never reads mail itself.
    if (req.method === 'POST' && parts[1] === 'gmail' && parts[2] === 'confirm') {
      if (await rateLimited(env, req, 'gconfirm', 10)) return json({ error: 'rate_limited' }, 429);
      const { link } = await req.json<{ link?: string }>().catch(() => ({ link: undefined }));
      let u: URL;
      try { u = new URL(link ?? ''); } catch { return json({ error: 'bad_link' }, 400); }
      if (u.protocol !== 'https:' || !/^(mail-settings|mail|isolated\.mail)\.google\.com$/.test(u.hostname)) return json({ error: 'bad_link' }, 400);
      const res = await confirmGmailForwarding(u);
      const logKey = 'diag/gconfirm.json';
      const prev = await env.BLOBS.get(logKey).then(o => (o ? o.json<any[]>() : [])).catch(() => []);
      await env.BLOBS.put(logKey, JSON.stringify([{ at: new Date().toISOString(), ...res }, ...(prev ?? [])].slice(0, 30))).catch(() => {});
      return json(res);
    }

    // GET /v1/assets/ocr/<file> — the on-phone text reader (Tesseract) for scanning IDs.
    // Public program files only; the photo itself is read on the phone and never sent here.
    if (req.method === 'GET' && parts[1] === 'assets' && parts[2] === 'ocr' && /^[\w.-]+$/.test(parts[3] ?? '')) {
      const obj = await env.BLOBS.get(`assets/ocr/${parts[3]}`);
      if (!obj) return json({ error: 'not_found' }, 404);
      const type = parts[3].endsWith('.wasm') ? 'application/wasm' : parts[3].endsWith('.gz') ? 'application/octet-stream' : 'text/javascript; charset=utf-8';
      return new Response(obj.body, { headers: { 'content-type': type, 'cache-control': 'public, max-age=31536000, immutable', ...cors } });
    }
    // GET /v1/market/equity — whole-market closing prices, identical for everyone.
    if (req.method === 'GET' && parts[1] === 'market' && parts[2] === 'equity') {
      const csv = await cachedOr(env, EQ_KEY, 20, refreshEquity);
      if (!csv) return json({ error: 'unavailable' }, 503);
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors } });
    }
    // GET /v1/market/ticker — reference prices (FX, indices, gold), refreshed together every 30 minutes.
    if (req.method === 'GET' && parts[1] === 'market' && parts[2] === 'ticker') {
      const body = await cachedOr(env, TICKER_KEY, 0.75, refreshTicker);
      if (!body) return json({ error: 'unavailable' }, 503);
      return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300', ...cors } });
    }
    // POST /v1/diag/mail/:alias — a phone's Gmail-reading steps (counts and status codes only, no mail
    // content), last 30 kept, so a silent failure can be seen. GET returns them to that same phone.
    if (parts[1] === 'diag' && parts[2] === 'mail' && parts[3]) {
      const alias = decodeURIComponent(parts[3]).toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      const key = `diag/${alias}`;
      const prev = await (await env.BLOBS.get(key))?.json<any[]>().catch(() => []) ?? [];
      if (req.method === 'GET') return json(prev);
      const b = await req.json<any>().catch(() => ({}));
      const ev = { at: new Date().toISOString(), step: String(b.step ?? '').slice(0, 30), status: Number(b.status) || 0, n: Number(b.n) || 0, note: String(b.note ?? '').replace(/[^\w .:/-]/g, '').slice(0, 80) };
      // A routine "checked, nothing new" is kept at most every 15 minutes (it came every minute while the
      // app was open); anything else — mail found, a failure — is always kept.
      const last = [...prev].reverse().find((x: any) => x.step === ev.step);
      if (ev.status === 200 && !ev.n && last && last.status === 200 && !last.n && Date.now() - Date.parse(last.at) < 15 * 60e3) return json({ ok: true });
      await env.BLOBS.put(key, JSON.stringify([...prev, ev].slice(-30)));
      return json({ ok: true });
    }
    // GET /v1/diag/static — the deploy checks static.<domain> serves app files (with CORS) before using it.
    if (parts[1] === 'diag' && parts[2] === 'static' && req.method === 'GET') {
      try {
        const f = url.searchParams.get('f') ?? 'probe.txt';
        if (!/^(probe\.txt|assets\/[\w.-]+\.(js|css|woff2))$/.test(f)) return json({ error: 'bad_path' }, 400);
        const r = await fetch(`https://static.${env.MAIL_DOMAIN}/${f}`, { headers: { origin: `https://${env.MAIL_DOMAIN}` }, cf: { cacheTtl: 0 } } as any);
        return json({ status: r.status, cors: r.headers.get('access-control-allow-origin'), type: r.headers.get('content-type'), body: (await r.text()).slice(0, 20) });
      } catch (e: any) { return json({ status: 0, error: String(e?.message ?? e).slice(0, 120) }); }
    }

    // Navras Knowledge (see knowledge.ts): company formats shared by phones (labels only), published at 2+ people.
    if (parts[1] === 'knowledge') {
      if (parts[2] === 'share' && parts[3] && req.method === 'POST') {
        const alias = decodeURIComponent(parts[3]).toLowerCase();
        if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
        return json({ ok: await K.share(env, alias, await req.json<any>().catch(() => ({}))) });
      }
      // GET /v1/knowledge/:alias/d/:sha256(domain) — one company's formats, for a signed-in phone, capped per day.
      if (parts[2] && parts[3] === 'd' && parts[4] && req.method === 'GET') {
        const alias = decodeURIComponent(parts[2]).toLowerCase();
        if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
        if (lookupCapped(alias)) return json({ error: 'rate_limited' }, 429);
        return json(await K.lookup(env, parts[4]));
      }
      // The old bulk download (every company in a bucket, no sign-in) is gone: it allowed copying everything learned.
      if (parts[2] && req.method === 'GET') return json({ error: 'gone' }, 410);
    }

    // Continue with Google (see google.ts).
    if (parts[1] === 'google') {
      if (parts[2] === 'config') return json({ enabled: G.enabled(env) });
      if (!G.enabled(env)) return json({ error: 'not_configured' }, 503);
      if (parts[2] === 'start' && req.method === 'GET') return G.start(env, url.searchParams.get('t') ?? '');
      if (parts[2] === 'callback' && req.method === 'GET') return G.callback(env, url);
      const alias = (parts[3] ?? '').toLowerCase();
      if (!alias || !(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      if (parts[2] === 'ticket' && req.method === 'POST') { const b = await req.json<any>().catch(() => ({})); return json({ url: await G.newTicket(env, alias, typeof b.hint === 'string' ? b.hint : undefined) }); }
      if (parts[2] === 'status' && req.method === 'GET') return json(await G.status(env, alias));
      if (parts[2] === 'disconnect' && req.method === 'POST') { await G.disconnect(env, alias); return json({ ok: true }); }
      // The pass is read by the app in the browser: it needs the same CORS headers as every other reply.
      if (parts[2] === 'token' && req.method === 'POST') { const r = await G.pass(env, alias); const out = new Response(r.body, r); Object.entries(cors).forEach(([k, v]) => out.headers.set(k, String(v))); return out; }
      return json({ error: 'not_found' }, 404);
    }

    // POST /v1/read  — Navras's engine reads one email for the phone that owns this address.
    // Auth: the address's own token. Read in memory only: nothing is stored or logged.
    if (req.method === 'POST' && parts[1] === 'read' && parts[2]) {
      const alias = parts[2].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      if (!env.AI) return json({ error: 'engine_unavailable' }, 503);
      const body = await req.json<any>().catch(() => null);
      if (!body || typeof body.text !== 'string') return json({ error: 'bad_request' }, 400);
      const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 6).map((a: any) => ({ name: String(a?.name ?? ''), text: typeof a?.text === 'string' ? a.text : '' })) : [];
      const inp = { from: body.from, subject: body.subject, date: body.date, text: body.text, attachments, hint: typeof body.hint === 'string' ? body.hint : undefined };
      const prompt = buildPrompt(inp);
      // The smaller model reads first; the larger re-reads only what doesn't hold up against the mail
      // (budget.ts keeps the day inside the free allowance; past it the mail waits for tomorrow).
      const b = await budget(env, alias);
      const mode = body.model === 'fast' || body.model === 'deep' ? body.model : (env.ENGINE_DEFAULT ?? 'hybrid');
      const first: keyof typeof MODELS = mode === 'deep' ? 'deep' : 'fast';
      if (!room(b, cost(first, prompt.length))) return json({ error: 'engine_busy' }, 503);
      const busy = (e: any) => /4006|daily free allocation|capacity|rate limit|429|overloaded/i.test(String(e?.message ?? e));
      let result: Record<string, unknown> | undefined;
      try { result = await readWithEngine(env.AI, inp, MODELS[first]); }
      catch (e: any) { return busy(e) ? json({ error: 'engine_busy' }, 503) : json({ error: 'engine_failed', detail: String(e?.message ?? e).slice(0, 200) }, 502); }
      await charge(env, alias, b, cost(first, prompt.length));
      let used: keyof typeof MODELS = first;
      const why = mode === 'hybrid' ? needsDeep(result, prompt, inp.subject) : undefined;
      if (why) {
        // Doubtful and no room for the larger model today: the mail waits rather than being filed on a weak reading.
        if (!room(b, cost('deep', prompt.length))) return json({ error: 'engine_busy' }, 503);
        try { result = (await readWithEngine(env.AI, inp, MODELS.deep)) ?? result; used = 'deep'; }
        catch (e: any) { if (busy(e)) return json({ error: 'engine_busy' }, 503); }
        await charge(env, alias, b, cost('deep', prompt.length));
      }
      if (result) result = { ...result, model: used, recheck: why };
      return result ? json({ result }) : json({ error: 'unreadable' }, 422);
    }

    // POST /v1/read-doc/:alias {kind: 'policy'|'id', text} — the engine reads a document the person
    // uploaded in the app. Same address token, same fair daily share as mail; nothing stored.
    if (req.method === 'POST' && parts[1] === 'read-doc' && parts[2]) {
      const alias = parts[2].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      if (!env.AI) return json({ error: 'engine_unavailable' }, 503);
      const b = await req.json<any>().catch(() => null);
      if (!b || (b.kind !== 'policy' && b.kind !== 'id') || typeof b.text !== 'string' || b.text.trim().length < 20) return json({ error: 'bad_request' }, 400);
      const bud = await budget(env, alias), units = cost('deep', Math.min(b.text.length, 9000));
      if (!room(bud, units)) return json({ error: 'engine_busy' }, 503);
      try {
        const result = await readDocument(env.AI, b.kind, b.text);
        await charge(env, alias, bud, units);
        return result ? json({ result }) : json({ error: 'unreadable' }, 422);
      } catch (e: any) {
        const msg = String(e?.message ?? e);
        return /4006|daily free allocation|capacity|rate limit|429|overloaded/i.test(msg) ? json({ error: 'engine_busy' }, 503) : json({ error: 'engine_failed' }, 502);
      }
    }

    // POST /v1/read-file/:alias {name, text} — any document the person shared or uploaded: what it is
    // and its details. Read with the larger model (files are few, and get filed straight away).
    if (req.method === 'POST' && parts[1] === 'read-file' && parts[2]) {
      const alias = parts[2].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      if (!env.AI) return json({ error: 'engine_unavailable' }, 503);
      const b = await req.json<any>().catch(() => null);
      if (!b || typeof b.text !== 'string' || b.text.trim().length < 20) return json({ error: 'bad_request' }, 400);
      const bud = await budget(env, alias), units = cost('deep', Math.min(b.text.length, 9000));
      if (!room(bud, units)) return json({ error: 'engine_busy' }, 503);
      try {
        const result = await readFile(env.AI, typeof b.name === 'string' ? b.name : 'document', b.text, MODELS.deep);
        await charge(env, alias, bud, units);
        return result ? json({ result }) : json({ error: 'unreadable' }, 422);
      } catch (e: any) {
        const msg = String(e?.message ?? e);
        return /4006|daily free allocation|capacity|rate limit|429|overloaded/i.test(msg) ? json({ error: 'engine_busy' }, 503) : json({ error: 'engine_failed' }, 502);
      }
    }

    // POST /v1/review-doc/:alias {type, fields, text} — check a document's reading before it is saved.
    if (req.method === 'POST' && parts[1] === 'review-doc' && parts[2]) {
      const alias = parts[2].toLowerCase();
      if (!(await authorise(env, alias, req))) return json({ error: 'unauthorised' }, 401);
      if (!env.AI) return json({ error: 'engine_unavailable' }, 503);
      const b = await req.json<any>().catch(() => null);
      if (!b || typeof b.text !== 'string' || b.text.trim().length < 20 || !b.fields || typeof b.fields !== 'object') return json({ error: 'bad_request' }, 400);
      const bud = await budget(env, alias), units = cost('deep', Math.min(b.text.length, 12000));
      if (!room(bud, units)) return json({ error: 'engine_busy' }, 503);
      try {
        const result = await reviewDoc(env.AI, String(b.type ?? 'document'), b.fields, b.text, MODELS.deep);
        await charge(env, alias, bud, units);
        return result ? json({ result }) : json({ error: 'unreadable' }, 422);
      } catch (e: any) {
        const msg = String(e?.message ?? e);
        return /4006|daily free allocation|capacity|rate limit|429|overloaded/i.test(msg) ? json({ error: 'engine_busy' }, 503) : json({ error: 'engine_failed' }, 502);
      }
    }

    // GET /v1/market/fx — INR-based reference rates.
    if (req.method === 'GET' && parts[1] === 'market' && parts[2] === 'fx') {
      const body = await cachedOr(env, FX_KEY, 20, refreshFx);
      if (!body) return json({ error: 'unavailable' }, 503);
      return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600', ...cors } });
    }

    return json({ error: 'not_found' }, 404);
  }
}

async function handleEmail(message: ForwardableEmailMessage, env: Env, ctx: ExecutionContext): Promise<void> {
  {
    const local = message.to.split('@')[0].toLowerCase().split('+')[0];
    const rec = await env.ALIASES.get<AliasRecord>(`alias:${local}`, 'json');
    if (!rec) { message.setReject('Unknown recipient'); return; }
    if (message.rawSize > Number(env.MAX_MAIL_BYTES)) { await aliasStat(env, local, { rejected: 'too_large' }); message.setReject('Message too large'); return; }
    if (await overLimit(env)) { await aliasStat(env, local, { rejected: 'storage_full' }); message.setReject('Mailbox storage full (owner notified)'); return; }
    // Read before sealing, kept only in memory: to skip the ping for senders the user ignored.
    const from = senderKey(message.headers.get('from'));
    const ping = ALWAYS_PING.test(message.headers.get('subject') ?? '');
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
    const sealed = await sealToPublicKey(rec.pub, raw);
    raw.fill(0);
    const id = `${Date.now()}-${randomAlias(6)}`;
    await env.BLOBS.put(`inbox/${local}/${id}`, JSON.stringify(sealed), { httpMetadata: { contentType: 'application/json' } });
    await aliasStat(env, local, {});
    // Navras Connect marks routine calendar syncs quiet (nothing new in the next 36 h): no ping for those.
    if (message.headers.get('x-navras-quiet') !== '1') ctx.waitUntil(notifyWatchers(env, local, { key: from, ping }).catch(() => 0));
  }
}

async function runScheduled(controller: ScheduledController, env: Env, essential: Env): Promise<void> {
    if (controller.cron === '* * * * *') {
      // Every 30 minutes: one ticker refresh for everyone.
      if (new Date(controller.scheduledTime).getUTCMinutes() % 30 === 3) await refreshTicker(env).catch(() => {});
      // Reminders first; "new email" checks for Gmail connections get what is left of this run's
      // 50 outside requests (free plan). The phone reads the mail itself.
      const used = await sendDue(essential, 40).catch(() => 40);
      await G.checkNewMail(env, controller.scheduledTime, alias => notifyWatchers(env, alias, { ping: true }), Math.max(0, 46 - used)).catch(() => {});
      return;
    }
    if (controller.cron === '17 * * * *') { await checkUsage(env); await G.sweepUnused(env, controller.scheduledTime).catch(() => {}); return; }
    // 8:00 pm IST on weekdays: the day's closing prices are out — refresh once for everyone.
    if (controller.cron === '30 14 * * 1-5') { await refreshEquity(env).catch(() => {}); await refreshFx(env).catch(() => {}); return; }
    await refreshAmfi(env).catch(() => { /* retry next night; last good copy keeps serving */ });
    await refreshEquity(env).catch(() => {});
    await refreshFx(env).catch(() => {});
    // Engine counters of earlier days go.
    { const keep = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10); let ec: string | undefined; do {
      const list = await env.BLOBS.list({ prefix: 'engine/', cursor: ec });
      const old = list.objects.filter(o => o.key.split('/')[1] < keep).map(o => o.key);
      if (old.length) await env.BLOBS.delete(old);
      ec = list.truncated ? list.cursor : undefined;
    } while (ec); }
    // Shared links expire after 30 days.
    let sc: string | undefined;
    do {
      const list = await env.BLOBS.list({ prefix: 'share/', cursor: sc, include: ['customMetadata'] } as any);
      const old = list.objects.filter(o => Number((o as any).customMetadata?.expires ?? 0) < Date.now()).map(o => o.key);
      if (old.length) await env.BLOBS.delete(old);
      sc = list.truncated ? list.cursor : undefined;
    } while (sc);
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
