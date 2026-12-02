// Live smoke test: LIVE_RELAY=https://relay.navras.org npx vitest run test/live.test.ts
import { it, expect } from 'vitest';
import { registerAlias, pullInbox, revokeAlias } from '../../app/src/lib/relay';
const R = process.env.LIVE_RELAY;
it.skipIf(!R)('live relay: register → list → auth → revoke', async () => {
  const a = await registerAlias(R!);
  expect(a.alias).toMatch(/@navras\.org$/);
  expect(await pullInbox(R!, a.alias, a.token, a.privateJwk)).toEqual([]);
  expect((await fetch(`${R}/v1/inbox/${a.alias}`, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
  await revokeAlias(R!, a.alias, a.token);
  expect((await fetch(`${R}/v1/inbox/${a.alias}`, { headers: { authorization: `Bearer ${a.token}` } })).status).toBe(401);
}, 30000);
