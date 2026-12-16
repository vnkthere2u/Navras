// Erase leaves nothing working on the server: every address and the reminder registration is deleted
// with an erase-only key (works without the passcode); offline, it is finished at the next start.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { ensureEraseKeys, eraseOnServer, retryErase } from '../src/lib/erase';
import { emptyVault } from '../src/lib/vault';

describe('erase', () => {
  it('registers erase-only keys, then deletes every address and the reminders; offline it retries', async () => {
    const registered: any[] = [], erased: any[] = [];
    let online = true;
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body ?? '{}'));
      if (String(u).endsWith('/v1/erase-key')) { registered.push({ ...b, auth: (init.headers as any).authorization }); return new Response('{"ok":true}'); }
      if (String(u).endsWith('/v1/erase')) { if (!online) throw new Error('offline'); erased.push(...b.items); return new Response('{"erased":2}'); }
      return new Response('{}', { status: 404 });
    });
    const v = emptyVault();
    v.settings.relayUrl = 'https://relay.example';
    v.mailboxes.push({ id: 'm', alias: 'abcdef1234@navras.org', relayToken: 'mailtoken', status: 'live' } as any);
    v.push = { enabled: true, deviceId: 'dev1234567', token: 'pushtoken' };
    await ensureEraseKeys(v);
    await ensureEraseKeys(v);                       // nothing registered twice
    expect(registered.map(r => [r.type, r.id, r.auth])).toEqual([['alias', 'abcdef1234', 'Bearer mailtoken'], ['device', 'dev1234567', 'Bearer pushtoken']]);
    expect(registered.every(r => /^[0-9a-f]{64}$/.test(r.hash))).toBe(true);
    online = false;
    await eraseOnServer();                          // offline: nothing reached yet
    expect(erased).toEqual([]);
    online = true;
    await retryErase();                             // next start
    expect(erased.map(e => [e.type, e.id])).toEqual([['alias', 'abcdef1234'], ['device', 'dev1234567']]);
    expect(erased.every(e => typeof e.key === 'string' && e.key.length >= 20)).toBe(true);
    erased.length = 0;
    await retryErase();
    expect(erased).toEqual([]);                     // done, not repeated
    vi.unstubAllGlobals();
  });
});
