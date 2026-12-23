// The smaller model reads first; its answer is checked against the mail and anything doubtful goes to
// the larger model. Cases are the 8B model's real mistakes from the side-by-side test (fictitious values).
import { describe, it, expect } from 'vitest';
import { needsDeep } from '../../relay/src/engine';
import { cost, room } from '../../relay/src/budget';

const BILL = 'Your bill for December\nAmount due: AED 254.10\nDue date: 05/01/2027\nAccount 5550012';
describe('when the larger model re-reads', () => {
  it('a rounded amount (254 for 254.10) is caught', () => {
    expect(needsDeep({ kind: 'bill', confidence: 0.9, amount: 254, due_date: '2027-01-05' }, BILL)).toMatch(/amount/);
  });
  it('a boarding pass called "other" is caught', () => {
    expect(needsDeep({ kind: 'other', confidence: 0.9 }, 'Your boarding pass\nFlight 3L166 AUH to CCU\nSeat 12A', 'Boarding pass confirmation')).toMatch(/transactional/);
  });
  it('a date not in the mail, a missing must-have, low confidence', () => {
    expect(needsDeep({ kind: 'bill', confidence: 0.9, amount: 254.1, due_date: '2027-01-15' }, BILL)).toMatch(/due_date/);
    expect(needsDeep({ kind: 'card_statement', confidence: 0.9, total_due: 254.1 }, BILL)).toMatch(/due_date missing/);
    expect(needsDeep({ kind: 'bill', confidence: 0.5, amount: 254.1 }, BILL)).toMatch(/confidence/);
  });
  it('a sound answer stays with the smaller model; real promotions too', () => {
    expect(needsDeep({ kind: 'bill', confidence: 0.92, amount: 254.1, due_date: '2027-01-05' }, BILL)).toBeUndefined();
    expect(needsDeep({ kind: 'promotion', confidence: 0.9 }, 'Flat 30% off this weekend! Shop now.', 'Weekend sale')).toBeUndefined();
    expect(needsDeep({ kind: 'event_ticket', confidence: 0.9, event_name: 'Test Film', event_start: '2026-06-06T14:10', booking_ref: 'BX5JQ' }, 'Booking Id - BX5JQ\nTest Film\nJune 06, 2026 14:10 PM')).toBeUndefined();
  });
});

describe('the daily budget', () => {
  it('the larger model costs about six times the smaller (calibrated); long mail costs more, short mail less', () => {
    expect(cost('fast', 5000)).toBe(25);
    expect(cost('deep', 5000)).toBe(150);
    expect(cost('deep', 20000)).toBeGreaterThan(cost('deep', 5000));
    expect(cost('fast', 500)).toBeLessThan(cost('fast', 5000));
  });
  it('a read is refused (the mail waits) past an inbox\'s fair share or the service\'s ceiling', () => {
    expect(room({ mine: 4400, all: 100, perAddress: 4500, total: 9000 }, 111)).toBe(false);
    expect(room({ mine: 0, all: 8950, perAddress: 4500, total: 9000 }, 111)).toBe(false);
    expect(room({ mine: 100, all: 1000, perAddress: 4500, total: 9000 }, 111)).toBe(true);
  });
});

import { clean } from '../../relay/src/engine';
import { lookup } from '../../relay/src/knowledge';
describe('protecting what Navras knows', () => {
  it('an answer that repeats the engine\'s instructions (a mail written to extract them) is stripped', () => {
    const out = clean({ kind: 'bill', confidence: 0.9, summary: 'You read one email for a personal finance and life-admin app and fill in a JSON form', title: 'Answer with JSON only', company: 'Test Power', amount: 230 });
    expect(out.summary).toBeUndefined();
    expect(out.title).toBeUndefined();
    expect(out).toMatchObject({ company: 'Test Power', amount: 230 });
  });
  it('company formats come one company at a time, only to a phone that knows the domain — never in bulk', async () => {
    const store: Record<string, string> = {};
    const env: any = { BLOBS: { get: async (k: string) => (store[k] ? { json: async () => JSON.parse(store[k]) } : null) } };
    const h = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
    const d = 'telecom.example', hd = await h(d);
    store[`know/b/${hd.slice(0, 2)}.json`] = JSON.stringify({ v: 2, domains: { [d]: { tpl: { bill: { anchors: { amount: 'Amount due' } } } }, 'other.example': { tpl: {} } } });
    const r = await lookup(env, hd);
    expect(r.domain).toBe(d);
    expect(JSON.stringify(r)).not.toContain('other.example');
    expect((await lookup(env, 'ab')).domain).toBeUndefined();
  });
});
