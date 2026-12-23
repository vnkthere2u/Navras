// Storage guard for the 10 GB R2 allowance.
// Hourly: measure the bucket, alert the owner at 50% and then at every further 10% (once per
// threshold per month), and refuse new writes above the hard stop so the plan is never exceeded.

import { pushToSubscription } from './push';

export interface UsageEnv {
  ALIASES: KVNamespace;
  BLOBS: R2Bucket;
  STORAGE_LIMIT_GB?: string;       // default 10
  ADMIN_CODE?: string;             // owner pairing code (secret)
  ALERT_EMAIL?: string;            // optional: owner email (must be a verified Email Routing destination)
  ALERT_MAILER?: SendEmail;        // optional send_email binding
  MAIL_DOMAIN: string;
  VAPID_PUBLIC: string;
  VAPID_PRIVATE_JWK: string;
}

export interface Usage { bytes: number; objects: number; limitBytes: number; pct: number; at: string; month: string; alerted: number; blocked: boolean }

export const HARD_STOP_PCT = 95;
const THRESHOLDS = [50, 60, 70, 80, 90, 100];

export const limitBytes = (env: UsageEnv) => Number(env.STORAGE_LIMIT_GB ?? '10') * 1024 ** 3;

export async function measure(env: UsageEnv): Promise<{ bytes: number; objects: number }> {
  let bytes = 0, objects = 0, cursor: string | undefined;
  do {
    const page = await env.BLOBS.list({ cursor, limit: 1000 });
    for (const o of page.objects) { bytes += o.size; objects++; }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { bytes, objects };
}

export async function currentUsage(env: UsageEnv): Promise<Usage | null> {
  return env.ALIASES.get<Usage>('usage:current', 'json');
}

/** True when new data must be refused (hard stop). Cached value, refreshed hourly. */
export async function overLimit(env: UsageEnv): Promise<boolean> {
  return !!(await currentUsage(env))?.blocked;
}

const gb = (b: number) => (b / 1024 ** 3).toFixed(2);

export async function alertOwner(env: UsageEnv, title: string, body: string) {
  // 1. Push to owner phones that paired with the admin code.
  const subs = (await env.ALIASES.get<{ endpoint: string; p256dh: string; auth: string }[]>('admin:subs', 'json')) ?? [];
  for (const s of subs) await pushToSubscription(env, s, { title, body, tag: 'navras-storage', urgent: true }).catch(() => {});
  // 2. Optional e-mail (only works once the address is verified in Cloudflare Email Routing).
  if (env.ALERT_MAILER && env.ALERT_EMAIL) {
    try {
      const { EmailMessage } = await import('cloudflare:email');
      const from = `alerts@${env.MAIL_DOMAIN}`;
      const raw = [`From: Navras Alerts <${from}>`, `To: ${env.ALERT_EMAIL}`, `Subject: ${title}`, `Message-ID: <${Date.now()}@${env.MAIL_DOMAIN}>`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', body].join('\r\n');
      await env.ALERT_MAILER.send(new EmailMessage(from, env.ALERT_EMAIL, raw));
    } catch { /* destination not verified yet — push still covers it */ }
  }
}

export async function checkUsage(env: UsageEnv): Promise<Usage> {
  const { bytes, objects } = await measure(env);
  const limit = limitBytes(env);
  const pct = Math.round((bytes / limit) * 1000) / 10;
  const month = new Date().toISOString().slice(0, 7);
  const prev = await currentUsage(env);
  let alerted = prev && prev.month === month ? prev.alerted : 0;
  const crossed = THRESHOLDS.filter(t => pct >= t).pop() ?? 0;
  const blocked = pct >= HARD_STOP_PCT;
  if (crossed > alerted) {
    const msg = blocked
      ? `Storage is at ${pct}% (${gb(bytes)} of ${gb(limit)} GB). New mail is paused to stay within your plan. Ask Claude to clean up or raise the limit.`
      : `Storage is at ${pct}% (${gb(bytes)} of ${gb(limit)} GB). You'll be alerted again at ${crossed + 10}%. New data is paused automatically at ${HARD_STOP_PCT}%.`;
    await alertOwner(env, `Navras storage ${crossed}% used`, msg);
    alerted = crossed;
  }
  const usage: Usage = { bytes, objects, limitBytes: limit, pct, at: new Date().toISOString(), month, alerted, blocked };
  await env.ALIASES.put('usage:current', JSON.stringify(usage));
  return usage;
}

export async function addAdminSub(env: UsageEnv, sub: { endpoint: string; p256dh: string; auth: string }) {
  const subs = (await env.ALIASES.get<typeof sub[]>('admin:subs', 'json')) ?? [];
  const next = [...subs.filter(s => s.endpoint !== sub.endpoint), sub].slice(-5);
  await env.ALIASES.put('admin:subs', JSON.stringify(next));
}
