// The Google Apps Script behind "Connect Gmail" (gmail-connect/Code.js), loaded as-is.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { gmailQuery, gmailPdfQuery, gmailOrdersQuery } from '../src/lib/filters';
import { parseMime } from '../src/lib/ingest/mime';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';

const code = readFileSync(new URL('../../gmail-connect/Code.js', import.meta.url), 'utf8');
const gs: any = {};
runInNewContext(code + '\n;Object.assign(__out, { QUERIES, ALWAYS, validAddress_, buildWrapper_, calendarIcs_, calendarMail_ });', { __out: gs, Utilities: { base64Encode: (x: string) => Buffer.from(x, 'utf8').toString('base64'), Charset: { UTF_8: 'utf8' } } });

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

import { applyCalendars } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';

describe('Navras Connect: Google Calendar (read-only)', () => {
  // Calendar API v3 events, as Calendar.Events.list returns them (fictitious).
  const items = [
    { id: 'ev1', iCalUID: 'ev1@google.com', status: 'confirmed', summary: 'Quarterly review, Q1', location: 'Office; Floor 3', start: { dateTime: '2026-12-10T10:00:00+04:00' }, end: { dateTime: '2026-12-10T11:00:00+04:00' }, hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc', organizer: { email: 'boss@example.com', displayName: 'Priya' }, attendees: [{ email: 'me@gmail.example', self: true, responseStatus: 'needsAction' }], reminders: { useDefault: true } },
    { id: 'ev2', iCalUID: 'ev2@google.com', status: 'confirmed', summary: 'Declined thing', start: { dateTime: '2026-12-11T10:00:00Z' }, attendees: [{ self: true, responseStatus: 'declined' }] },
    { id: 'ev3', iCalUID: 'ev3@google.com', status: 'confirmed', summary: 'Home office', eventType: 'workingLocation', start: { date: '2026-12-12' }, end: { date: '2026-12-13' } },
    { id: 'bd1', iCalUID: 'bd1@google.com', status: 'confirmed', summary: "Meera's birthday", eventType: 'birthday', start: { date: '2026-12-20' }, end: { date: '2026-12-21' } },
    { id: 'ev4', iCalUID: 'ev4@google.com', status: 'confirmed', summary: 'Flight to Delhi', start: { date: '2026-12-24' }, end: { date: '2026-12-25' }, reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] } }
  ];
  const ics = () => gs.calendarIcs_(items, '2026-12-09', '2027-04-08', 10);
  it('becomes one calendar file; declined and working-location entries are left out', () => {
    const t = ics();
    expect(t).toMatch(/^BEGIN:VCALENDAR/);
    expect(t).toContain('X-NAVRAS-SYNC:2026-12-09/2027-04-08');
    expect(t).not.toContain('Declined thing');
    expect(t).not.toContain('Home office');
    expect(t).toContain('SUMMARY:Quarterly review\\, Q1');
    expect(t).toContain('DTSTART:20261210T060000Z');
  });
  it('reaches Navras through the relay and is saved, from your own Gmail only', async () => {
    const raw = 'From: Me <me@gmail.example>\r\n' + gs.calendarMail_('abc123xyz@navras.org', ics(), true);
    expect(raw).toContain('X-Navras-Quiet: 1');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    expect(r.items).toEqual([]);
    const v = emptyVault();
    v.mailboxes.push({ id: 'm', address: 'me@gmail.example', status: 'live', itemCount: 0 } as any);
    applyCalendars(v, r);
    const ev = v.events!.find(e => e.key === 'ev1')!;
    expect([ev.title, ev.location, ev.start, ev.link, ev.organizer, ev.response, ev.alarmMins]).toEqual(['Quarterly review, Q1', 'Office; Floor 3', '2026-12-10T06:00:00.000Z', 'https://meet.google.com/aaa-bbbb-ccc', 'Priya', 'needs-action', 10]);
    expect(v.events!.find(e => e.key === 'ev4')!.alarmMins).toBe(60);
    expect(v.people.map(p => [p.name, p.birthday])).toEqual([['Meera', '--12-20']]);
    const stranger = emptyVault();
    stranger.mailboxes.push({ id: 'm', address: 'someone.else@gmail.example' } as any);
    applyCalendars(stranger, r);
    expect(stranger.events ?? []).toEqual([]);
  });
});
