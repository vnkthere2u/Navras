// Voice input in Tell Navras: spoken corrections, commands, and the recogniser wrapper.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { resolveSpoken, voiceCommand, searchTerms, normalizeSpeech } from '../src/lib/ingest/spoken';
import { parseQuick } from '../src/lib/ingest/quick';

const now = new Date(2026, 11, 9, 10, 0); // Wed 9 Dec 2026
const said = (s: string) => parseQuick(resolveSpoken(s, now).text, now);

describe('spoken instructions with corrections', () => {
  it('time corrections ("no, make it 6")', () => {
    expect(said('Remind me to call mom tomorrow at 5 p.m. No, make it 6')[0].data).toMatchObject({ title: 'Call mom', remindAt: '2026-12-10T18:00' });
    expect(said('remind me to submit report tomorrow at 9 a.m. oops at 10 30 a.m.')[0].data).toMatchObject({ title: 'Submit report', remindAt: '2026-12-10T10:30' });
    expect(said('call the plumber on Monday, change the time to 4 pm')[0].data).toMatchObject({ title: 'Call the plumber', remindAt: '2026-12-14T16:00' });
  });
  it('date corrections, with or without punctuation', () => {
    expect(said('Doctor appointment on Friday at 11 a.m. Actually Saturday')[0].data).toMatchObject({ title: 'Doctor appointment', remindAt: '2026-12-12T11:00' });
    expect(said('remind me to book tickets on 20 December no 22 December')[0].data).toMatchObject({ title: 'Book tickets', remindAt: '2026-12-22' });
    expect(said('pay gas bill 1200 tomorrow make it day after tomorrow')[0].data).toMatchObject({ payee: 'Gas', amount: 1200, dueDate: '2026-12-11' });
    expect(said('Credit card bill 18,500 due on the ninth, no, the twelfth')[0].data).toMatchObject({ payee: 'Credit card', amount: 18500, dueDate: '2026-12-12' });
  });
  it('amount and repeat corrections', () => {
    expect(said('Pay rent 25,000 on 5th every month. Sorry, 27,000')[0].data).toMatchObject({ payee: 'Rent', amount: 27000, dueDate: '2027-01-05', recurring: 'monthly' });
    expect(said('pay maid 5000 on 1st every month, no, just once')[0].data).toMatchObject({ payee: 'Maid', recurring: 'none' });
    expect(said('pay internet bill 999 on 3rd, change the amount to 1199')[0].data).toMatchObject({ amount: 1199, dueDate: '2027-01-03' });
  });
  it('word swaps keep the date and time', () => {
    expect(said('Call mom at 6 pm tomorrow, not mom but dad')[0].data).toMatchObject({ title: 'Call dad', remindAt: '2026-12-10T18:00' });
    expect(said('Call mom at 6 pm tomorrow. I mean dad, not mom')[0].data).toMatchObject({ title: 'Call dad', remindAt: '2026-12-10T18:00' });
  });
  it('several items, scratch that, start over', () => {
    const two = said('Pay electricity bill 2400 by 15th next item remind me to buy milk tomorrow morning');
    expect(two).toHaveLength(2);
    expect(two[1].data).toMatchObject({ title: 'Buy milk', remindAt: '2026-12-10T09:00' });
    expect(said('Buy milk tomorrow scratch that buy eggs today evening').map(i => i.data.title)).toEqual(['Buy eggs']);
    expect(said('Pay school fees 45000 by 10 April. Start over. Remind me to water plants every day at 7 a.m.').map(i => i.data.title)).toEqual(['Water plants']);
    expect(said('no wait remind me to call dad at 8 pm')[0].data.title).toBe('Call dad');
  });
  it('spoken numbers, times and ordinals', () => {
    expect(normalizeSpeech('rent 25 thousand on the fifth of every month')).toBe('rent 25000 on 5th of every month');
    expect(normalizeSpeech('premium 1.5 lakh')).toBe('premium 150000');
    expect(normalizeSpeech('call at seven thirty p.m.')).toBe('call at 7:30 pm');
    expect(normalizeSpeech('at half past nine')).toBe('at 9:30');
    expect(normalizeSpeech('500 rupees')).toBe('₹500');
    expect(said('remind me to call Rahul at seven thirty pm today')[0].data).toMatchObject({ title: 'Call Rahul', remindAt: '2026-12-09T19:30' });
    expect(said('Remind me to pay insurance premium 1.5 lakh by 20th March')[0].data).toMatchObject({ payee: 'Insurance premium', amount: 150000, dueDate: '2027-03-20', category: 'other' });
  });
  it('plain sentences are left alone', () => {
    expect(resolveSpoken('Note locker key is in the study drawer', now).text).toBe('Note locker key is in the study drawer');
    expect(resolveSpoken('Remind me to wait for the courier tomorrow', now).text).toBe('Remind me to wait for the courier tomorrow');
    expect(resolveSpoken('no sugar in tea note', now).text).toBe('no sugar in tea note');
  });
});

describe('voice commands and search', () => {
  it('save / stop at the end', () => {
    expect(voiceCommand('pay rent 25000 on 5th save it')).toEqual({ said: 'pay rent 25000 on 5th', command: 'save' });
    expect(voiceCommand('call mom tomorrow. Okay, save.')).toEqual({ said: 'call mom tomorrow', command: 'save' });
    expect(voiceCommand('call mom tomorrow that\'s all')).toEqual({ said: 'call mom tomorrow', command: 'stop' });
    expect(voiceCommand('save the receipts in the drawer').command).toBeUndefined();
  });
  it('spoken searches', () => {
    expect(searchTerms('find my passport')).toEqual({ query: 'passport', explicit: true });
    expect(searchTerms('where is my PNR?')).toEqual({ query: 'PNR', explicit: true });
    expect(searchTerms('passport')).toEqual({ query: 'passport', explicit: false });
  });
});

describe('typed instructions (same reader)', () => {
  it('times, day parts and months no longer leak into titles', () => {
    const p = (s: string) => parseQuick(s, now)[0].data;
    expect(p('Buy medicines tomorrow morning')).toMatchObject({ title: 'Buy medicines', remindAt: '2026-12-10T09:00' });
    expect(p('Call Rahul at 6:30 pm')).toMatchObject({ title: 'Call Rahul' });
    expect(p('Pay rent 25000 on the 5th every month')).toMatchObject({ payee: 'Rent' });
    expect(p('Credit card bill 18,500 due 9th')).toMatchObject({ payee: 'Credit card', amount: 18500 });
    expect(p('Pay home loan EMI 32000 on 7th')).toMatchObject({ category: 'loan' });
    expect(p('Pay health premium 12000 by 20th March')).toMatchObject({ payee: 'Health premium', category: 'other', dueDate: '2027-03-20' });
  });
});

// A stand-in for the browser's recogniser.
class FakeRec {
  static last: FakeRec; static count = 0;
  lang = ''; continuous = false; interimResults = false; maxAlternatives = 1; processLocally = false;
  onresult?: (e: any) => void; onend?: () => void; onerror?: (e: any) => void;
  started = false;
  constructor() { FakeRec.last = this; FakeRec.count++; }
  start() { this.started = true; }
  stop() { this.onend?.(); }
  abort() {}
  emit(parts: [string, boolean][]) { this.onresult?.({ results: parts.map(([t, f]) => Object.assign([{ transcript: t }], { isFinal: f })) }); }
}

describe('recogniser wrapper', () => {
  beforeEach(() => { vi.resetModules(); FakeRec.count = 0; (globalThis as any).window = globalThis; (globalThis as any).webkitSpeechRecognition = FakeRec; });
  it('shows words live, keeps going after pauses, and stops on request', async () => {
    const v = await import('../src/lib/voice');
    expect(v.startVoice()).toBe(true);
    const first = FakeRec.last;
    expect(first.continuous && first.interimResults).toBe(true);
    first.emit([['remind me to call', false]]);
    expect(v.useVoice.getState()).toMatchObject({ status: 'listening', finals: '', interim: 'remind me to call' });
    first.emit([['remind me to call mom', true]]);
    first.onend?.(); // Chrome ends a session after a pause
    expect(FakeRec.count).toBe(2);
    FakeRec.last.emit([['at 5 pm', true], ['no make it', false]]);
    expect(v.useVoice.getState()).toMatchObject({ finals: 'remind me to call mom at 5 pm', interim: 'no make it' });
    v.stopVoice();
    expect(v.useVoice.getState()).toMatchObject({ status: 'idle', finals: 'remind me to call mom at 5 pm no make it' });
    v.resetVoice();
    expect(v.useVoice.getState().finals).toBe('');
  });
  it('Android repeating the phrase so far is not doubled', async () => {
    const v = await import('../src/lib/voice');
    v.startVoice();
    FakeRec.last.emit([['pay rent', true], ['pay rent 25000', true], ['pay rent 25000 on 5th', true]]);
    expect(v.useVoice.getState().finals).toBe('pay rent 25000 on 5th');
    v.resetVoice();
  });
  it('a blocked microphone is reported', async () => {
    const v = await import('../src/lib/voice');
    v.startVoice();
    FakeRec.last.onerror?.({ error: 'not-allowed' });
    expect(v.useVoice.getState()).toMatchObject({ status: 'error' });
    expect(v.useVoice.getState().error).toMatch(/Microphone access is blocked/);
  });
  it('without speech recognition it says so', async () => {
    delete (globalThis as any).webkitSpeechRecognition;
    const v = await import('../src/lib/voice');
    expect(v.startVoice()).toBe(false);
    expect(v.useVoice.getState().error).toMatch(/isn’t available/);
  });
});
