// The Google Apps Script behind "Connect Gmail" (gmail-connect/Code.js), loaded as-is.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { gmailQuery, gmailPdfQuery, gmailOrdersQuery } from '../src/lib/filters';
import { parseMime } from '../src/lib/ingest/mime';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';

const code = readFileSync(new URL('../../gmail-connect/Code.js', import.meta.url), 'utf8');
const gs: any = {};
runInNewContext(code + '\n;Object.assign(__out, { QUERIES, ALWAYS, validAddress_, buildWrapper_ });', { __out: gs });

const ORIGINAL = [
  'From: "Power Co" <billing@power.example>',
  'To: someone@gmail.example',
  'Subject: Your electricity bill is ready',
  'Date: Mon, 07 Dec 2026 09:00:00 +0000',
  'Message-ID: <bill-123@power.example>',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Dear customer, your electricity bill for consumer no 1234567 is ready.',
  'Amount due: Rs. 2,310.00',
  'Due date: 15 Dec 2026',
  ''
].join('\r\n');
const wrap = () => gs.buildWrapper_('abc123xyz@navras.org', Buffer.from(ORIGINAL).toString('base64'), '18c0ffee');

describe('Navras Connect script', () => {
  it('searches exactly what the Gmail filter forwards', () => {
    expect(gs.QUERIES).toEqual([gmailQuery(), gmailPdfQuery(), gmailOrdersQuery()]);
    expect(gs.ALWAYS).toMatch(/-in:sent/);
  });
  it('only ever sends to a navras.org address', () => {
    expect(gs.validAddress_('AbC123xyz@Navras.org ')).toBe('abc123xyz@navras.org');
    for (const bad of ['me@gmail.com', 'x@navras.org.evil.com', 'a@navras.org,b@evil.com', 'x@sub.navras.org', '', 'ab@navras.org']) expect(gs.validAddress_(bad)).toBe('');
  });
  it('the wrapped mail reaches Navras as the original: sender, subject, message ID', async () => {
    const mails = await parseMime(wrap());
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ from: 'Power Co <billing@power.example>', subject: 'Your electricity bill is ready', messageId: '<bill-123@power.example>' });
  });
  it('and is read as the bill it is', async () => {
    const r = await ingestRawEmail(wrap(), { channel: 'email', identity: {}, senders: [], seen: new Set<string>(), mailboxId: 'm1' });
    const b = [...r.items, ...r.autoCommit].find(p => p.entity.type === 'bill');
    expect(b?.entity.data).toMatchObject({ amount: 2310, dueDate: '2026-12-15' });
  });
});
