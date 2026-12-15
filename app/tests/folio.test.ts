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
