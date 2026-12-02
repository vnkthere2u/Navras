import { it, expect, vi } from 'vitest';
vi.mock('../src/push', () => ({ pushToSubscription: vi.fn(async () => 201) }));
import { checkUsage, overLimit } from '../src/usage';
import { pushToSubscription } from '../src/push';

function fakeEnv(limitGb: string) {
  const kv = new Map<string, string>();
  const objects: { key: string; size: number }[] = [];
  return {
    objects,
    env: {
      ALIASES: { get: async (k: string, t?: string) => { const v = kv.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, put: async (k: string, v: string) => { kv.set(k, v); } } as any,
      BLOBS: { list: async () => ({ objects, truncated: false }) } as any,
      STORAGE_LIMIT_GB: limitGb, MAIL_DOMAIN: 'navras.org', VAPID_PUBLIC: '', VAPID_PRIVATE_JWK: '{}'
    }
  };
}

it('alerts at 50% then each +10%, once per threshold, and pauses at 95%', async () => {
  const { env, objects } = fakeEnv(String(100 / 1024 ** 3)); // limit = 100 bytes
  await env.ALIASES.put('admin:subs', JSON.stringify([{ endpoint: 'https://fcm.googleapis.com/x', p256dh: 'a', auth: 'b' }]));
  const fill = (n: number) => { objects.length = 0; objects.push({ key: 'k', size: n }); };
  const sent = () => (pushToSubscription as any).mock.calls.map((c: any[]) => c[2].title);
  fill(40); await checkUsage(env as any); expect(sent()).toEqual([]);
  fill(50); await checkUsage(env as any); expect(sent()).toEqual(['Navras storage 50% used']);
  fill(55); await checkUsage(env as any); expect(sent()).toHaveLength(1);
  fill(61); await checkUsage(env as any); expect(sent().at(-1)).toBe('Navras storage 60% used');
  fill(83); await checkUsage(env as any); expect(sent().at(-1)).toBe('Navras storage 80% used');
  expect(await overLimit(env as any)).toBe(false);
  fill(96); const u = await checkUsage(env as any);
  expect(u.blocked).toBe(true); expect(sent().at(-1)).toBe('Navras storage 90% used');
  expect(await overLimit(env as any)).toBe(true);
});
