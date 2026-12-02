import { describe, it, expect } from 'vitest';
import { servicePeriod, extractGeneric } from '../src/lib/ingest/extract';

const STRIPE = `Receipt from Anthropic, PBC
Receipt #2817-4410
Amount paid AED 74.00
Date paid Nov 10, 2026
Payment method Visa - 4242
Receipt #2817-4410
Nov 10, 2026
Claude Pro   Nov 10–Dec 10, 2026   Qty 1   AED 74.00
Subtotal AED 74.00
Total AED 74.00
Amount paid AED 74.00
Questions? Visit our support site`;

describe('service period', () => {
  it('parses ranges', () => {
    expect(servicePeriod('Claude Pro Nov 10–Dec 10, 2026')).toEqual({ start: '2026-11-10', end: '2026-12-10', days: 30 });
    expect(servicePeriod('Plan Dec 15 - Jan 15, 2027')).toMatchObject({ start: '2026-12-15', end: '2027-01-15' });
    expect(servicePeriod('10 Nov – 10 Dec 2026')).toMatchObject({ start: '2026-11-10', end: '2026-12-10' });
    expect(servicePeriod('Period 01/01/2026 to 31/12/2026')).toMatchObject({ days: 364 });
  });
  it('reads the Stripe receipt as a monthly subscription valid till Dec 10', () => {
    const g = extractGeneric('Anthropic, PBC <invoice+statements@mail.anthropic.com>', 'Your receipt from Anthropic, PBC #2817-4410', STRIPE, '2026-11-10T08:00:00Z')!;
    expect(g.section).toBe('subscriptions');
    expect(g.entity.data).toMatchObject({ merchant: 'Anthropic, PBC', plan: 'Claude Pro', amount: 74, currency: 'AED', cycle: 'monthly', validTill: '2026-12-10', validEstimated: false });
  });
});
