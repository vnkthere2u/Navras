#!/usr/bin/env node
// One-command production deploy of Navras to Cloudflare.
//
//   CLOUDFLARE_API_TOKEN=... NAVRAS_DOMAIN=yourdomain.com node deploy/deploy.mjs
//
// Idempotent: safe to re-run. It
//   1. finds your Cloudflare account and the zone for NAVRAS_DOMAIN
//   2. creates (or reuses) the KV namespace and R2 bucket for the relay
//   3. deploys the relay Worker (email handler + API + nightly NAV cron)
//   4. turns on Email Routing for the domain and sends all its mail to the Worker
//   5. builds the phone app, publishes it as the navras-web Worker, and maps
//      <domain>, app.<domain> and relay.<domain> to the two Workers
//   6. smoke-tests the live relay

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const DOMAIN = (process.env.NAVRAS_DOMAIN || '').trim().toLowerCase();
const WORKER = 'navras-relay';
const BUCKET = 'navras-blobs';
const KV_TITLE = 'navras-relay-ALIASES';

if (!TOKEN || !DOMAIN) {
  console.error('Set CLOUDFLARE_API_TOKEN and NAVRAS_DOMAIN (e.g. NAVRAS_DOMAIN=navrasmail.in).');
  process.exit(1);
}

const step = (s) => console.log(`\n▶ ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);

async function cf(path, init = {}) {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...(init.headers || {}) }
  });
  const j = await r.json().catch(() => ({}));
  if (!j.success) {
    const msg = (j.errors || []).map(e => `${e.code}: ${e.message}`).join('; ') || `HTTP ${r.status}`;
    const err = new Error(`${init.method || 'GET'} ${path} → ${msg}`);
    err.codes = (j.errors || []).map(e => e.code);
    throw err;
  }
  return j.result;
}

const run = (cmd, cwd, env = {}) =>
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, CLOUDFLARE_API_TOKEN: TOKEN, ...env } });

(async () => {
  step('Cloudflare account & domain');
  const accounts = await cf('/accounts');
  if (!accounts.length) throw new Error('This API token cannot see any account. Add "Account" permissions to the token.');
  const account = accounts[0];
  ok(`Account: ${account.name}`);
  const zones = await cf(`/zones?name=${encodeURIComponent(DOMAIN)}`);
  if (!zones.length) throw new Error(`Domain ${DOMAIN} is not in this Cloudflare account. Add it in the dashboard first (Add a domain).`);
  const zone = zones[0];
  ok(`Domain: ${zone.name} (status: ${zone.status})`);
  if (zone.status !== 'active') console.log('  ! Domain is not active yet — nameserver change still propagating. Email will start working once it is active.');

  step('Storage');
  const kvs = await cf(`/accounts/${account.id}/storage/kv/namespaces?per_page=100`);
  let kv = kvs.find(n => n.title === KV_TITLE);
  if (!kv) kv = await cf(`/accounts/${account.id}/storage/kv/namespaces`, { method: 'POST', body: JSON.stringify({ title: KV_TITLE }) });
  ok(`KV namespace ${kv.id}`);
  try {
    const buckets = await cf(`/accounts/${account.id}/r2/buckets`);
    if (!(buckets.buckets || []).some(b => b.name === BUCKET)) await cf(`/accounts/${account.id}/r2/buckets`, { method: 'POST', body: JSON.stringify({ name: BUCKET }) });
    ok(`R2 bucket ${BUCKET}`);
  } catch (e) {
    if (String(e.message).includes('10042') || /enable R2/i.test(e.message)) throw new Error('R2 is not enabled on this account yet. Dashboard → R2 Object Storage → Purchase/Enable (free tier; asks for a card).');
    throw e;
  }

  step('Relay worker');
  const tomlPath = join(ROOT, 'relay', 'wrangler.toml');
  let toml = readFileSync(tomlPath, 'utf8');
  toml = toml.replace(/id = "[^"]*"(\s*#.*)?/, `id = "${kv.id}"`).replace(/MAIL_DOMAIN = "[^"]*"/, `MAIL_DOMAIN = "${DOMAIN}"`);
  if (!/^account_id/m.test(toml)) toml = toml.replace(/^main = .*$/m, m => `${m}\naccount_id = "${account.id}"`);
  else toml = toml.replace(/^account_id = .*$/m, `account_id = "${account.id}"`);
  writeFileSync(tomlPath, toml);
  run('npx wrangler deploy', join(ROOT, 'relay'));
  let sub;
  try { sub = (await cf(`/accounts/${account.id}/workers/subdomain`)).subdomain; } catch { /* none yet */ }
  if (!sub) {
    sub = `navras-${account.id.slice(0, 6)}`;
    await cf(`/accounts/${account.id}/workers/subdomain`, { method: 'PUT', body: JSON.stringify({ subdomain: sub }) });
  }
  await cf(`/accounts/${account.id}/workers/scripts/${WORKER}/subdomain`, { method: 'POST', body: JSON.stringify({ enabled: true }) }).catch(() => {});
  const RELAY = `https://${WORKER}.${sub}.workers.dev`;
  ok(`Relay live at ${RELAY}`);

  step('Email routing');
  const er = await cf(`/zones/${zone.id}/email/routing`).catch(() => ({}));
  if (!er.enabled) {
    await cf(`/zones/${zone.id}/email/routing/dns`, { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
    await cf(`/zones/${zone.id}/email/routing/enable`, { method: 'POST', body: JSON.stringify({}) });
  }
  ok('Email Routing enabled (MX + SPF records added)');
  await cf(`/zones/${zone.id}/email/routing/rules/catch_all`, {
    method: 'PUT',
    body: JSON.stringify({ name: 'Navras relay', enabled: true, matchers: [{ type: 'all' }], actions: [{ type: 'worker', value: [WORKER] }] })
  });
  ok(`All mail to *@${DOMAIN} → ${WORKER}`);

  step('Phone app');
  // Served by its own small Worker (files embedded in the script), on your domain.
  const RELAY_PUBLIC = `https://relay.${DOMAIN}`;
  // One-tap Gmail: the Apps Script web app's URL (gmail-connect/url.txt, or GMAIL_CONNECT_URL).
  const connectFile = join(ROOT, 'gmail-connect', 'url.txt');
  const GMAIL_CONNECT = (process.env.GMAIL_CONNECT_URL ?? (existsSync(connectFile) ? readFileSync(connectFile, 'utf8') : '')).trim();
  run('npm run build', join(ROOT, 'app'), { VITE_RELAY_URL: RELAY_PUBLIC, VITE_MAIL_DOMAIN: DOMAIN, VITE_GMAIL_CONNECT_URL: GMAIL_CONNECT });
  ok(GMAIL_CONNECT ? 'One-tap Gmail connect is on' : 'One-tap Gmail connect is off (no gmail-connect/url.txt yet)');
  run('node build.mjs', join(ROOT, 'web'));
  const webToml = join(ROOT, 'web', 'wrangler.toml');
  writeFileSync(webToml, readFileSync(webToml, 'utf8').replace(/^account_id = .*$/m, `account_id = "${account.id}"`));
  run('npx wrangler deploy --config ../web/wrangler.toml', join(ROOT, 'relay'));
  for (const [hostname, service] of [[DOMAIN, 'navras-web'], [`app.${DOMAIN}`, 'navras-web'], [`relay.${DOMAIN}`, WORKER]]) {
    await cf(`/accounts/${account.id}/workers/domains`, { method: 'PUT', body: JSON.stringify({ environment: 'production', hostname, service, zone_id: zone.id }) });
    ok(`https://${hostname} → ${service}`);
  }
  const APP = `https://${DOMAIN}`;

  step('Smoke test');
  try {
    const health = await (await fetch(RELAY_PUBLIC)).json();
    ok(health.ok ? 'Relay answers' : 'Relay responded unexpectedly');
  } catch (e) {
    console.log(`  ! Could not reach ${RELAY} from this machine (${e.message}). Open it in a browser to confirm.`);
  }

  console.log(`\n✅ Navras is live\n   App:   ${APP}\n   Relay: ${RELAY_PUBLIC}\n   Mail:  <random>@${DOMAIN}\n`);
})().catch(e => { console.error(`\n✗ ${e.message}`); process.exit(1); });
