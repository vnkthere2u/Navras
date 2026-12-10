import { describe, it, expect } from 'vitest';
import { shareableLearnings, readLearnings } from '../src/lib/learnings';
import { knownSender } from '../src/lib/ingest/knownSenders';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';

describe('sharing learnings', () => {
  it('keeps company domains and choices only', () => {
    const f = shareableLearnings([
      { sender: 'mail.anthropic.com', decision: 'track', section: 'subscriptions' },
      { sender: 'hdfcbank.net', decision: 'track', section: 'money', pdfPassword: 'SECRET1234', pdfPasswordPattern: 'NAME4+DDMM' },
      { sender: 'friend.person@gmail.com', decision: 'ignore' },
      { sender: 'gmail.com', decision: 'ignore' },
      { sender: 'promo.shop.example', decision: 'ignore' }
    ]);
    expect(f.senders).toEqual([
      { sender: 'hdfcbank.net', decision: 'track', section: 'money' },
      { sender: 'mail.anthropic.com', decision: 'track', section: 'subscriptions' },
      { sender: 'promo.shop.example', decision: 'ignore' }
    ]);
    expect(JSON.stringify(f)).not.toMatch(/SECRET|NAME4|friend|gmail/);
  });
  it('reads a shared file back and rejects junk', () => {
    expect(readLearnings(JSON.stringify({ kind: 'navras-learnings', v: 1, senders: [{ sender: 'X.example', decision: 'track', section: 'bills', extra: 1 }, { sender: 'a@b.com', decision: 'track' }, { sender: 'y.example', decision: 'maybe' }] })))
      .toEqual([{ sender: 'x.example', decision: 'track', section: 'bills' }]);
    expect(() => readLearnings('{"senders":[]}')).toThrow();
  });
});

describe('built-in senders', () => {
  const list = [{ sender: 'power.example', decision: 'track' as const, section: 'bills' as const }, { sender: 'spam.example', decision: 'ignore' as const }];
  it('match the domain and its subdomains, never a personal address', () => {
    expect(knownSender('billing.power.example', list)?.section).toBe('bills');
    expect(knownSender('power.example', list)?.decision).toBe('track');
    expect(knownSender('notpower.example', list)).toBeUndefined();
    expect(knownSender('someone@gmail.com', list)).toBeUndefined();
  });
  it('a user’s own choice wins over the built-in list', async () => {
    const raw = ['From: Power <billing@power.example>', 'To: a@navras.org', 'Subject: Electricity bill', 'Date: Mon, 07 Dec 2026 09:00:00 +0000', 'Message-ID: <k1@power.example>', '', 'Amount due: Rs. 2,310.00', 'Due date: 15 Dec 2026', ''].join('\r\n');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [{ sender: 'power.example', decision: 'ignore' }], seen: new Set<string>(), mailboxId: 'm1' });
    expect(r.ignored).toBe(1);
  });
});
