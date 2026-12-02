// End-to-end against a running relay: RELAY_URL=http://127.0.0.1:8787 npx vitest run test/e2e.test.ts
import { describe, it, expect } from 'vitest';
import { registerAlias, pullInbox, ackItem, revokeAlias } from '../../app/src/lib/relay';
import { ingestRawEmail } from '../../app/src/lib/ingest/pipeline';
import { sampleEmails } from '../../app/src/lib/demo';

const RELAY = process.env.RELAY_URL;

describe.skipIf(!RELAY)('relay e2e', () => {
  it('two mailboxes → encrypted relay → phone decrypts → pipeline (OTP destroyed, dedup across inboxes)', async () => {
    const a = await registerAlias(RELAY!);
    const b = await registerAlias(RELAY!);
    expect(a.alias).not.toBe(b.alias);
    const send = (to: string, raw: string) =>
      fetch(`${RELAY}/cdn-cgi/handler/email?from=${encodeURIComponent('sender@example.com')}&to=${encodeURIComponent(to)}`, { method: 'POST', body: raw });
    const s = Object.fromEntries(sampleEmails().map(x => [x.label, x.raw]));
    for (const raw of [s['Card statement (unknown bank)'], s['OTP email (must be destroyed)'], s['Flight e-ticket (schema.org)']]) expect((await send(a.alias, raw)).ok).toBe(true);
    expect((await send(b.alias, s['Card statement (unknown bank)'])).ok).toBe(true);

    // Unauthorised access is refused.
    expect((await fetch(`${RELAY}/v1/inbox/${a.alias}`, { headers: { authorization: 'Bearer nope' } })).status).toBe(401);
    // Stored objects are ciphertext only.
    const listed = await (await fetch(`${RELAY}/v1/inbox/${a.alias}`, { headers: { authorization: `Bearer ${a.token}` } })).json() as any;
    const blob = await (await fetch(`${RELAY}/v1/inbox/${a.alias}/${listed.items[0].id}`, { headers: { authorization: `Bearer ${a.token}` } })).text();
    expect(blob).not.toMatch(/Kotak|Amount Due|statement/i);

    const seen = new Set<string>();
    const results = [];
    for (const [mb, id] of [[a, 'mA'], [b, 'mB']] as const) {
      for (const it of await pullInbox(RELAY!, mb.alias, mb.token, mb.privateJwk)) {
        results.push(await ingestRawEmail(it.raw, { channel: 'email', identity: {}, senders: [], seen, mailboxId: id }));
        await ackItem(RELAY!, mb.alias, mb.token, it.id);
      }
    }
    expect(results.reduce((n, r) => n + r.blocked.length, 0)).toBe(1);
    expect(results.reduce((n, r) => n + r.duplicates, 0)).toBe(1);
    const sections = results.flatMap(r => r.items.map(i => i.section)).sort();
    expect(sections).toEqual(['money', 'travel']);
    expect((await pullInbox(RELAY!, a.alias, a.token, a.privateJwk)).length).toBe(0);
    await revokeAlias(RELAY!, a.alias, a.token);
    await revokeAlias(RELAY!, b.alias, b.token);
    expect((await send(a.alias, s['Card statement (unknown bank)'])).ok).toBe(false);
  }, 30000);
});
