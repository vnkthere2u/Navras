// Relay side of Navras Knowledge: nothing is published until two different people's phones learned it,
// and only label words for company senders are accepted.
import { describe, it, expect } from 'vitest';
import { share, lookup } from '../../relay/src/knowledge';

function fakeR2() {
  const m = new Map<string, string>();
  return { m, BLOBS: {
    get: async (k: string) => (m.has(k) ? { json: async () => JSON.parse(m.get(k)!), text: async () => m.get(k)! } : null),
    put: async (k: string, v: string) => { m.set(k, v); }
  } as any };
}
const item = { v: 1, domain: 'testbank.example', sender: 'estatements@testbank.example', kind: 'card_statement', company: 'Testbank UAE', anchors: { total_due: 'total amount due', due_date: 'payment due date' } };

describe('shared formats', () => {
  it('a format (already cross-checked on the phone) is published at once; more phones rank it', async () => {
    const env = fakeR2();
    await share(env, 'alias1', { items: [item] });
    const key = [...env.m.keys()].find(k => k.startsWith('know/b/'))!;
    let pub = JSON.parse(env.m.get(key)!);
    expect(pub.v).toBe(2);
    expect(pub.domains['testbank.example'].tpl.card_statement).toEqual({ company: 'Testbank UAE', anchors: { total_due: ['total amount due'], due_date: ['payment due date'] } });
    await share(env, 'alias2', { items: [{ ...item, anchors: { total_due: 'total due' } }] });
    await share(env, 'alias3', { items: [{ ...item, anchors: { total_due: 'total due' } }] });
    pub = JSON.parse(env.m.get(key)!);
    expect(pub.domains['testbank.example'].tpl.card_statement.anchors.total_due).toEqual(['total due', 'total amount due']);
    expect(pub.domains['testbank.example'].senders['estatements@testbank.example'].card_statement).toBe(3);
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('testbank.example')))].map(b => b.toString(16).padStart(2, '0')).join('');
    expect((await lookup(env, h)).knowledge).toBeTruthy();
  });
  it('rejects personal senders, values and odd fields', async () => {
    const env = fakeR2();
    for (const a of ['a1', 'a2']) await share(env, a, { items: [
      { ...item, domain: 'gmail.com', sender: 'asha@gmail.com' },
      { ...item, anchors: { total_due: 'total amount due 6787', due_date: 'Payment Due', password: 'x y z' } },
      { ...item, sender: 'x@other.example' },
      { ...item, kind: 'personal' }
    ] });
    expect([...env.m.keys()].some(k => k.includes('gmail'))).toBe(false);
    const d = JSON.parse(env.m.get('know/d/testbank.example.json')!);
    expect(d.tpl.card_statement).toBeUndefined();           // a label with a figure, odd fields: nothing kept
    expect(Object.keys(d.senders)).toEqual(['estatements@testbank.example']);
  });
});
