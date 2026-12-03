import { describe, it, expect } from 'vitest';
import { parseQuick, quickDate } from '../src/lib/ingest/quick';

const now = new Date(2026, 11, 3, 10, 0); // Thu 3 Dec 2026

describe('quick instructions', () => {
  it('bills', () => {
    expect(parseQuick('Pay maid 5000 on 1st every month', now)[0]).toMatchObject({ type: 'bill', data: { payee: 'Maid', amount: 5000, dueDate: '2027-01-01', recurring: 'monthly' } });
    expect(parseQuick('Electricity bill ₹2,340 due 15 Dec', now)[0]).toMatchObject({ type: 'bill', data: { amount: 2340, dueDate: '2026-12-15', category: 'utility' } });
    expect(parseQuick('Rent 25000 by 5th', now)[0]).toMatchObject({ type: 'bill', data: { payee: 'Rent', amount: 25000, dueDate: '2026-12-05', category: 'rent' } });
  });
  it('reminders and notes', () => {
    expect(parseQuick('Remind me to call mom tomorrow 6pm', now)[0]).toMatchObject({ type: 'note', data: { title: 'Call mom', remindAt: '2026-12-04T18:00' } });
    expect(parseQuick('Doctor appointment next friday at 11am', now)[0].data.remindAt).toBe('2026-12-04T11:00');
    expect(parseQuick('Passport renewal by 20 March', now)[0]).toMatchObject({ data: { title: 'Passport renewal', expiry: '2027-03-20' } });
    expect(parseQuick('Note: wifi password is on the router', now)[0]).toMatchObject({ type: 'note', data: { title: 'Wifi password is on the router' } });
  });
  it('several lines at once', () => {
    expect(parseQuick('Pay cook 4000 on 1st\nBuy milk tomorrow morning', now).map(x => x.type)).toEqual(['bill', 'note']);
  });
  it('dates', () => {
    expect(quickDate('in 3 days', now)).toBe('2026-12-06');
    expect(quickDate('day after tomorrow', now)).toBe('2026-12-05');
  });
});

describe('rotating examples all make sense', () => {
  it('every example is understood as a bill, reminder or note', async () => {
    const { EXAMPLES } = await import('../src/components/QuickTell');
    for (const e of EXAMPLES) {
      const [it] = parseQuick(e, now);
      expect(it, e).toBeTruthy();
      if (/^pay|bill/i.test(e)) expect(it.type, e).toBe('bill');
      else expect(it.data.title?.length, e).toBeGreaterThan(2);
    }
  });
});
