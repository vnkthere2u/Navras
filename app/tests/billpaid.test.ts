import { describe, it, expect } from 'vitest';
import { billPaid } from '../src/lib/ingest/extract';

describe('bill paid detection', () => {
  it('a new statement mentioning last payment stays unpaid', () => {
    expect(billPaid('LT Electricity Consumption Bill', 'Net Amount 2370.00 Due Date 14/12/26\nLast Payment Received Rs 2100 on 10/11/26\nThank you for your payment', '2026-12-14', '2026-12-04T10:00:00Z')).toBe(false);
    expect(billPaid('Your statement', 'Thank you for your payment of Rs 500. Total due 3000', '2026-12-20', '2026-12-04T10:00:00Z')).toBe(false);
  });
  it('a real payment confirmation is paid', () => {
    expect(billPaid('Payment received - thank you', 'We have received Rs 2370', undefined, '2026-12-05T10:00:00Z')).toBe(true);
    expect(billPaid('CESC', 'Your payment has been paid successfully. Amount 2370', undefined, '2026-12-05T10:00:00Z')).toBe(true);
  });
});
