// Fund-house transaction emails (CAMS / KFintech wording). Fictitious folio and amounts.
import { describe, it, expect } from 'vitest';
import { parseInvestmentEmail } from '../src/lib/ingest/invest';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { commit } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';

const BODY = `Dear Test Investor,
Thank you for your investment in Kotak Mutual fund!
Your purchase request in *Kotak Energy Opportunities Fund Regular Plan - Growth* for Rs.*49,997.50* has been processed at the NAV of *10.309* on *28-Sep-2026* for *4,849.888* Units.
Please find your Statement of Account in below given link. For security reasons, the link is protected by a Password and the Password to open the file is your PAN.`;

describe('a CAMS purchase confirmation', () => {
  it('is read: scheme, units, NAV, amount, date, folio', () => {
    const h = parseInvestmentEmail('Folio 1234567 - Processing of Purchase in Kotak Mutual Fund', BODY)!;
    expect(h).toMatchObject({ name: 'Kotak Energy Opportunities Fund Regular Plan - Growth', folio: '1234567', units: 4849.888, nav: 10.309, invested: 49997.5 });
    expect(h.transactions).toEqual([{ date: '2026-09-28', amount: -49997.5, units: 4849.888, kind: 'Purchase' }]);
  });
  it('arrives as an investment, not "couldn’t tell what this is", and adds to the holding you already have', async () => {
    const raw = ['From: KOTAK Mutual Fund <enq_k@camsonline.example>', 'To: me@example.com', 'Subject: Folio 1234567 - Processing of Purchase in Kotak Mutual Fund', 'Message-ID: <f1@cams.example>', 'Date: Tue, 29 Sep 2026 05:09:00 +0000', 'Content-Type: text/plain; charset=utf-8', '', BODY, ''].join('\r\n');
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    const all = [...r.items, ...r.autoCommit];
    expect(all.map(p => p.entity.type)).toEqual(['holding']);
    const v = emptyVault();
    v.holdings.push({ id: 'h', createdAt: '', source: { channel: 'email' }, assetClass: 'mutual_fund', name: 'Kotak Energy Opportunities Fund - Regular Growth', units: 1000, invested: 10000, transactions: [] } as any);
    commit(v, all[0]);
    expect(v.holdings).toHaveLength(1);
    expect(v.holdings[0].units).toBe(5849.888);
  });
});

import { planCycle, detectCycle } from '../src/lib/ingest/extract';
import { normalise } from '../src/lib/vault';

describe('monthly or yearly', () => {
  it('a plan sold for 12 months is yearly, even when the email says "monthly plan"', () => {
    expect(planCycle('Custom 12-month plan')).toBe('yearly');
    expect(detectCycle('Your monthly plan has been renewed. Plan: Custom 12-month plan. Total 630 AED')).toBe('yearly');
    expect(detectCycle('Your monthly plan has been renewed. Total 630 AED')).toBe('monthly');
    expect(planCycle('Get 12 months free warranty')).toBeUndefined();
  });
  it('a saved "monthly" 12-month plan is corrected: yearly, valid a year from the payment', () => {
    const v = emptyVault();
    v.subscriptions.push({ id: 's', createdAt: '', source: { channel: 'email' }, merchant: 'Virginmobile', plan: 'Custom 12-month plan', amount: 630, currency: 'AED', cycle: 'monthly', lastCharged: '2026-11-25', validTill: '2026-12-25', renewsOn: '2026-12-25', validEstimated: true, active: true } as any);
    expect(normalise(v).subscriptions[0]).toMatchObject({ cycle: 'yearly', validTill: '2027-11-25', renewsOn: '2027-11-25' });
  });
});

describe('the same fund transaction is counted once', () => {
  const raw = (id: string) => ['From: KOTAK Mutual Fund <enq_k@camsonline.example>', 'To: me@example.com', 'Subject: Folio 1234567 - Processing of Purchase in Kotak Mutual Fund', `Message-ID: <${id}@cams.example>`, 'Date: Tue, 29 Sep 2026 05:09:00 +0000', 'Content-Type: text/plain; charset=utf-8', '', BODY, ''].join('\r\n');
  const read = async (id: string) => { const r = await ingestRawEmail(raw(id), { channel: 'email', identity: {}, senders: [], seen: new Set() }); return [...r.items, ...r.autoCommit][0]; };
  const fund = (extra: any = {}) => ({ id: 'h', createdAt: '', source: { channel: 'email' }, assetClass: 'mutual_fund', name: 'Kotak Energy Opportunities Fund - Regular Growth', units: 1000, invested: 10000, transactions: [{ date: '2026-06-01', amount: -10000, units: 1000, kind: 'Purchase' }], ...extra } as any);

  it('the same confirmation read twice (or from two mailboxes) adds its units once', async () => {
    const v = emptyVault(); v.holdings.push(fund());
    commit(v, await read('a'));
    commit(v, await read('b'));      // a different message id: forwarded copy / second account
    commit(v, await read('a'));
    expect(v.holdings[0].units).toBe(5849.888);
    expect(v.holdings[0].invested).toBe(59997.5);
    expect(v.holdings[0].transactions).toHaveLength(2);
  });
  it('a first purchase that creates the holding is not doubled by a re-read', async () => {
    const v = emptyVault();
    commit(v, await read('a')); commit(v, await read('a'));
    expect(v.holdings).toHaveLength(1);
    expect(v.holdings[0].units).toBe(4849.888);
  });
  it('a confirmation the statement already covers is recorded but not added again', async () => {
    const v = emptyVault(); v.holdings.push(fund({ units: 5849.888, invested: 59997.5, asOf: '2026-10-31', transactions: [] }));
    commit(v, await read('a'));
    expect(v.holdings[0].units).toBe(5849.888);
    expect(v.holdings[0].invested).toBe(59997.5);
    expect(v.holdings[0].transactions).toHaveLength(1);
  });
  it('a statement sets the units (correcting any drift) and keeps later purchases on top', () => {
    const v = emptyVault();
    v.holdings.push(fund({ units: 9999, invested: 99999, transactions: [
      { date: '2026-06-01', amount: -10000, units: 1000, kind: 'Purchase' },
      { date: '2026-11-20', amount: -5000, units: 400, kind: 'Purchase' }] }));
    const stmt = { id: 's', createdAt: '', source: { channel: 'file' }, type: 'holding', section: 'investments', summary: '', confidence: 1, entity: { type: 'holding', data: {
      assetClass: 'mutual_fund', name: 'Kotak Energy Opportunities Fund - Regular Growth', folio: '1234567', units: 5849.888, invested: 59997.5, costUnknown: false, asOf: '2026-10-31',
      transactions: [{ date: '2026-06-01', amount: -10000, units: 1000, kind: 'Purchase' }, { date: '2026-09-28', amount: -49997.5, units: 4849.888, kind: 'Purchase' }] } } } as any;
    const ch: any = commit(v, stmt);
    const h = v.holdings[0];
    expect(h.units).toBe(6249.888);          // statement 5849.888 + the 20 Nov purchase
    expect(h.invested).toBe(64997.5);
    expect(h.transactions!.map(t => t.date)).toEqual(['2026-06-01', '2026-09-28', '2026-11-20']);
    expect(JSON.stringify(ch)).toMatch(/checked against statement.*9999 → 6249.888/);
    commit(v, stmt);                          // the same statement again changes nothing
    expect(h.units).toBe(6249.888);
    expect(h.transactions).toHaveLength(3);
  });
  it('holdings already inflated by repeats are repaired', () => {
    const v: any = emptyVault();
    const t = { date: '2026-09-28', amount: -49997.5, units: 4849.888, kind: 'Purchase' };
    v.holdings.push(fund({ units: 1000 + 3 * 4849.888, invested: 10000 + 3 * 49997.5, transactions: [{ date: '2026-06-01', amount: -10000, units: 1000, kind: 'Purchase' }, t, { ...t }, { ...t }] }));
    v.migrations = [];
    normalise(v);
    expect(v.holdings[0].units).toBe(5849.888);
    expect(v.holdings[0].invested).toBe(59997.5);
    expect(v.holdings[0].transactions).toHaveLength(2);
  });
});
