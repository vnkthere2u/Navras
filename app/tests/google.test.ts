// Continue with Google: the phone reads Gmail itself (src/lib/googlemail.ts) with the same searches as
// the app's Gmail filter, and the calendar it builds is a trusted sync from the person's own account.
import { describe, it, expect } from 'vitest';
import { QUERIES, calendarIcs, calendarMail, listNew, fetchRaw } from '../src/lib/googlemail';
import { vi } from 'vitest';
import { gmailQuery, gmailPdfQuery, gmailOrdersQuery } from '../src/lib/filters';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { applyCalendars } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';

describe('Continue with Google', () => {
  it('collects exactly what the Gmail filter describes (promotions, social and forums never)', () => {
    expect(QUERIES()).toEqual([gmailQuery(), gmailPdfQuery(), gmailOrdersQuery()]);
    for (const q of QUERIES()) expect(q).toContain('-category:promotions');
  });
  it('a calendar sync from the connected Google account is accepted, even when the inbox was added under another address', async () => {
    const items = [{ id: 'e1', iCalUID: 'e1@google.com', status: 'confirmed', summary: 'Board call', start: { dateTime: '2026-12-20T10:00:00+04:00' }, end: { dateTime: '2026-12-20T11:00:00+04:00' } }];
    const raw = calendarMail('work.me@gmail.example', 'abc123xyz@navras.org', calendarIcs(items, '2026-12-14', '2027-04-13', 10), 'f'.repeat(64));
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    const v = emptyVault();
    v.mailboxes.push({ id: 'm', address: 'me@gmail.example', connected: { via: 'google', forwarding: 'accepted', filter: true, at: '', account: 'work.me@gmail.example' } } as any);
    applyCalendars(v, r);
    expect(v.events?.map(e => [e.title, e.start])).toEqual([['Board call', '2026-12-20T06:00:00.000Z']]);
  });
  it('lists new mail oldest first, skipping what was read, and fetches each one as sent', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      seen.push(String(u));
      if (/messages\?/.test(u)) return new Response(JSON.stringify({ messages: /filename/.test(decodeURIComponent(u)) ? [{ id: 'c' }] : [{ id: 'b' }, { id: 'a' }] }));
      if (/format=minimal/.test(u)) return new Response(JSON.stringify({ sizeEstimate: 1200 }));
      if (/format=raw/.test(u)) return new Response(JSON.stringify({ raw: btoa('Subject: hi\r\n\r\nbody').replace(/\+/g, '-').replace(/\//g, '_') }));
      return new Response('{}', { status: 404 });
    });
    const { ids, complete } = await listNew('tok', 1_800_000_000, new Set(['a']));
    expect(ids).toEqual(['c', 'b']);
    expect(complete).toBe(true);
    expect(new TextDecoder().decode((await fetchRaw('tok', 'b'))!)).toContain('Subject: hi');
    expect(seen.every(u => u.startsWith('https://gmail.googleapis.com/'))).toBe(true);
    vi.unstubAllGlobals();
  });
});
