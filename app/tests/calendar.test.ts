// Calendar: meeting invites (.ics) and the Google Calendar sync. Fictitious people and places.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { parseCalendar, applyCalendar, eventOccurrences, localParts } from '../src/lib/calendar';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { applyCalendars } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';
import { buildTimeline } from '../src/lib/timeline';
import { planNotifications } from '../src/lib/notify';
import { searchVault } from '../src/lib/search';

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T06:00:00Z')); });
afterAll(() => vi.useRealTimers());

const crlf = (s: string) => s.trim().split('\n').map(l => l.replace(/^\|/, ' ')).join('\r\n') + '\r\n';
// Outlook/Exchange style: Windows zone with its own rules, folded lines, quoted SENT-BY, escaped commas.
const invite = (o: { method?: string; seq?: number; start?: string; uid?: string; status?: string } = {}) => crlf(`
BEGIN:VCALENDAR
METHOD:${o.method ?? 'REQUEST'}
PRODID:Microsoft Exchange Server 2010
VERSION:2.0
BEGIN:VTIMEZONE
TZID:GMT Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0000
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T010000
TZOFFSETFROM:+0000
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
ORGANIZER;CN=Asha Rao;SENT-BY="mailto:assistant@example-bank.com":mailto:arao
| @example-bank.com
ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Test User <test.u
|ser@gmail.com>:mailto:test.user@gmail.com
DESCRIPTION:\\n\\nDisclaimer\\nThis e-mail is confidential\\, really.
UID:0400000082TESTUID${o.uid ?? 'A'}
SUMMARY;LANGUAGE=en-US:Meeting: Asha Rao (Example Bank) | Test User
DTSTART;TZID=GMT Standard Time:${o.start ?? '20261209T120000'}
DTEND;TZID=GMT Standard Time:${(o.start ?? '20261209T120000').replace(/T12/, 'T13')}
STATUS:${o.status ?? 'CONFIRMED'}
SEQUENCE:${o.seq ?? 1}
LOCATION;LANGUAGE=en-US:Palm Cafe\\, 1 Example Street\\, Abu Dhabi
BEGIN:VALARM
DESCRIPTION:REMINDER
TRIGGER;RELATED=START:-PT15M
ACTION:DISPLAY
END:VALARM
END:VEVENT
END:VCALENDAR`);

const src = { channel: 'email' as const, sender: 'Asha Rao <arao@example-bank.com>' };

describe('reading an Outlook invite', () => {
  const cal = parseCalendar(invite());
  const e = cal.events[0];
  it('UK winter time (GMT): 12:00 London is 12:00 UTC, i.e. 4:00 PM in Abu Dhabi', () => {
    expect(cal.method).toBe('REQUEST');
    expect(e.start).toBe('2026-12-09T12:00:00.000Z');
    expect(e.end).toBe('2026-12-09T13:00:00.000Z');
  });
  it('UK summer time (BST) is one hour ahead of UTC', () => {
    expect(parseCalendar(invite({ start: '20260615T120000' })).events[0].start).toBe('2026-06-15T11:00:00.000Z');
  });
  it('title, place, organiser, reminder and attendee are read', () => {
    expect(e.title).toBe('Meeting: Asha Rao (Example Bank) | Test User');
    expect(e.location).toBe('Palm Cafe, 1 Example Street, Abu Dhabi');
    expect(e.organizer).toBe('Asha Rao');
    expect(e.alarmMins).toBe(15);
    expect(e.attendees.map(a => [a.email, a.status])).toEqual([['test.user@gmail.com', 'needs-action']]);
  });
  it('a Windows zone without rules still works (Arabian Standard Time = UTC+4)', () => {
    const t = crlf(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x1\nSUMMARY:Call\nDTSTART;TZID=Arabian Standard Time:20261210T090000\nDURATION:PT30M\nEND:VEVENT\nEND:VCALENDAR`);
    const x = parseCalendar(t).events[0];
    expect([x.start, x.end]).toEqual(['2026-12-10T05:00:00.000Z', '2026-12-10T05:30:00.000Z']);
  });
  it('meeting links are found (Teams property or a Meet/Zoom link in the text)', () => {
    const t = crlf(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x2\nSUMMARY:Sync\nDTSTART:20261210T090000Z\nDESCRIPTION:Join: https://meet.google.com/abc-defg-hij\\nThanks\nEND:VEVENT\nEND:VCALENDAR`);
    expect(parseCalendar(t).events[0].link).toBe('https://meet.google.com/abc-defg-hij');
  });
});

describe('saving invites', () => {
  it('new → moved (higher SEQUENCE) → an older copy is ignored → cancelled', () => {
    const v = emptyVault();
    v.mailboxes.push({ address: 'test.user@gmail.com' } as any);
    expect(applyCalendar(v, parseCalendar(invite()), src, ['test.user@gmail.com'], false).map(c => c.kind)).toEqual(['new']);
    expect(v.events![0].response).toBe('needs-action');
    expect(applyCalendar(v, parseCalendar(invite({ seq: 2, start: '20261210T120000' })), src, [], false).map(c => c.kind)).toEqual(['changed']);
    applyCalendar(v, parseCalendar(invite({ seq: 1 })), src, [], false);
    expect(v.events![0].start).toBe('2026-12-10T12:00:00.000Z');
    expect(applyCalendar(v, parseCalendar(invite({ method: 'CANCEL', seq: 3, start: '20261210T120000', status: 'CANCELLED' })), src, [], false).map(c => c.kind)).toEqual(['cancelled']);
    expect(buildTimeline(v, 30).filter(i => i.eventId)).toEqual([]);
    expect(v.events).toHaveLength(1);
  });
  it('a reply to your own invite changes nothing', () => {
    const v = emptyVault();
    expect(applyCalendar(v, parseCalendar(invite({ method: 'REPLY' })), src, [], false)).toEqual([]);
    expect(v.events ?? []).toEqual([]);
  });
});

describe('an invite email', () => {
  const mail = (ics: string) => [
    'From: Asha Rao <arao@example-bank.com>', 'To: test.user@gmail.com', 'Subject: Meeting: Asha Rao (Example Bank) | Test User',
    'Message-ID: <inv-1@example-bank.com>', 'Date: Tue, 1 Dec 2026 16:57:53 +0000', 'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="b1"', '', '--b1', 'Content-Type: text/plain; charset=utf-8', '', 'When: 9 Dec 2026 12:00-13:00 (UTC+00:00) London. Where: Palm Cafe', '',
    '--b1', 'Content-Type: text/calendar; charset="utf-8"; method=REQUEST', 'Content-Transfer-Encoding: 7bit', '', ics, '--b1--', ''
  ].join('\r\n');
  it('goes to the calendar only, not to Review', async () => {
    const r = await ingestRawEmail(mail(invite()), { channel: 'email', identity: {}, senders: [], seen: new Set() });
    expect(r.items).toEqual([]);
    expect(r.calendars?.[0].cal.events[0].title).toContain('Asha Rao');
    const v = emptyVault();
    applyCalendars(v, r);
    expect(v.events).toHaveLength(1);
    expect(v.updates?.[0].title).toBe('New: Meeting: Asha Rao (Example Bank) | Test User');
  });
});

describe('on Today, the calendar, reminders and search', () => {
  const v = emptyVault();
  applyCalendar(v, parseCalendar(invite()), src, [], false);
  it('listed on its local day and time', () => {
    const it = buildTimeline(v, 14).find(i => i.eventId)!;
    const p = localParts('2026-12-09T12:00:00.000Z');
    expect([it.date, it.time, it.title]).toEqual([p.date, p.time, 'Meeting: Asha Rao (Example Bank) | Test User']);
    expect(it.detail).toBe('Meeting · Palm Cafe');
  });
  it('reminded 15 min before and a day before', () => {
    const n = planNotifications(v, 14).filter(x => /Asha/.test(x.title));
    expect(n.map(x => [x.title.split(':')[0], x.at.toISOString()])).toEqual([
      ['Tomorrow', '2026-12-08T12:00:00.000Z'], ['In 15 min', '2026-12-09T11:45:00.000Z']]);
  });
  it('found by search', () => {
    expect(searchVault(v, 'palm cafe').map(h => [h.kind, h.route])).toEqual([['Meeting', 'calendar']]);
  });
});

describe('Google Calendar sync (from your own connected Gmail only)', () => {
  const ics = (events: string) => crlf(`BEGIN:VCALENDAR\nMETHOD:PUBLISH\nX-NAVRAS-SYNC:2026-11-30/2027-03-31\nX-NAVRAS-ORIGIN:google\n${events}END:VCALENDAR`);
  const ev = (id: string, title: string, start: string, extra = '') => `BEGIN:VEVENT\nUID:${id}@google.com\nX-NAVRAS-KEY:${id}\nSUMMARY:${title}\nDTSTART:${start}\nDTEND:${start.replace(/T(\d\d)/, (_, h) => `T${String(+h + 1).padStart(2, '0')}`)}\n${extra}END:VEVENT\n`;
  const result = (text: string, sender: string) => ({ items: [], autoCommit: [], blocked: [], ignored: 0, duplicates: 0, log: [], calendars: [{ cal: parseCalendar(text), source: { channel: 'calendar' as const, sender } }] });
  const v = emptyVault();
  v.mailboxes.push({ id: 'm1', address: 'test.user@gmail.com', status: 'pending', itemCount: 0 } as any);
  it('first sync: one summary in Updates; birthdays go to People', () => {
    applyCalendars(v, result(ics(ev('e1', 'Dentist', '20261205T090000Z') + ev('e2', 'Team lunch', '20261207T080000Z') + ev('b1', "Ravi's birthday", '20261220', 'X-NAVRAS-TYPE:birthday\n').replace(/DTSTART:20261220\nDTEND:[^\n]*/, 'DTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261221')), 'Test User <test.user@gmail.com>'));
    expect(v.events!.map(e => e.title).sort()).toEqual(['Dentist', 'Team lunch']);
    expect(v.people.map(p => [p.name, p.birthday])).toEqual([['Ravi', '--12-20']]);
    expect(v.updates!.some(u => u.title === 'Google Calendar connected · 2 events added')).toBe(true);
    expect(v.mailboxes[0].calendarAt).toBeTruthy();
  });
  it('next sync: a deleted event is removed, a moved one changes', () => {
    applyCalendars(v, result(ics(ev('e2', 'Team lunch', '20261208T080000Z')), 'test.user@gmail.com'));
    expect(v.events!.find(e => e.key === 'e1')!.status).toBe('cancelled');
    expect(v.events!.find(e => e.key === 'e2')!.start).toBe('2026-12-08T08:00:00.000Z');
  });
  it('a "sync" sent from anyone else is ignored', () => {
    applyCalendars(v, result(ics(ev('x9', 'Fake meeting', '20261206T080000Z')), 'someone@else.com'));
    expect(v.events!.some(e => e.title === 'Fake meeting')).toBe(false);
  });
  it('the same meeting from an invite email and from Google is kept once', () => {
    const w = emptyVault();
    w.mailboxes.push({ id: 'm1', address: 'test.user@gmail.com' } as any);
    applyCalendar(w, parseCalendar(invite()), src, [], false);
    applyCalendars(w, result(ics(`BEGIN:VEVENT\nUID:0400000082TESTUIDA\nX-NAVRAS-KEY:g123\nSUMMARY:Meeting with Asha\nDTSTART:20261209T120000Z\nEND:VEVENT\n`), 'test.user@gmail.com'));
    expect(w.events!.map(e => [e.origin, e.title])).toEqual([['google', 'Meeting with Asha']]);
    applyCalendar(w, parseCalendar(invite({ seq: 5 })), src, [], false);
    expect(w.events).toHaveLength(1);
  });
});

describe('repeating invites', () => {
  it('weekly on Mon and Wed, one date skipped', () => {
    const t = crlf(`BEGIN:VCALENDAR\nMETHOD:REQUEST\nBEGIN:VEVENT\nUID:r1\nSUMMARY:Stand-up\nDTSTART:20261207T050000Z\nDTEND:20261207T051500Z\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6\nEXDATE:20261209T050000Z\nEND:VEVENT\nEND:VCALENDAR`);
    const v = emptyVault();
    applyCalendar(v, parseCalendar(t), src, [], false);
    expect(eventOccurrences(v.events![0], '2026-12-01', '2027-01-31').map(x => x.slice(0, 10))).toEqual(['2026-12-07', '2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23']);
  });
});

import { cleanNotes } from '../src/lib/calendar';
describe('invite details', () => {
  it('legal footers and dividers are dropped', () => {
    expect(cleanNotes('\n\nDisclaimer\n\nThis e-mail is confidential')).toBeUndefined();
    expect(cleanNotes('Agenda: Q1 hedging\n\n________________\nMicrosoft Teams meeting\nJoin')).toBe('Agenda: Q1 hedging');
  });
});
