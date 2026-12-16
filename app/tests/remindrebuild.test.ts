// Rebuilding items from reminders scheduled before a loss. Fictitious names and amounts.
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { rebuildFromReminders, parseMoney, type SeenReminder } from '../src/lib/remindrebuild';
import { ensurePushKey, sealPush, takeKeptPushes } from '../src/lib/pushkeep';
import { set } from 'idb-keyval';

const at = (day: number, hh: number, mm = 0) => +new Date(2026, 11, day, hh, mm);
let n = 0;
const r = (title: string, body: string, when: number): SeenReminder => ({ tag: String(++n), title, body, at: when });

describe('rebuild from earlier reminders', () => {
  const seen: SeenReminder[] = [];
  for (let d = 16; d <= 29; d++) {
    seen.push(r('💊 Time for Testamol 500', 'After breakfast', at(d, 9, 0)));
    seen.push(r('💊 Time for Testamol 500', 'At bedtime', at(d, 22, 30)));
    seen.push(r('💊 Time for Vitamin T', '08:00', at(d, 8)));
    seen.push(r('Your Navras brief is ready', 'Today’s dues, trips, medicines and birthdays in one view.', at(d, 8)));
  }
  seen.push(r('💊 Time for Weekly Tab', 'Tap to mark as taken', at(19, 10)), r('💊 Time for Weekly Tab', 'Tap to mark as taken', at(26, 10)));
  seen.push(r('Test Realty Rent', 'AED 5,000 · due in 3 days', at(28, 8)), r('Test Realty Rent', 'AED 5,000 · due in 1 day', at(30, 8)));
  seen.push(r('Test Bank ••1234', '₹12,500 · due today', at(20, 8)));
  seen.push(r('Testflix renews in 2 days', '$9.99 · manage it in the app if not needed', at(22, 8)));
  seen.push(r("Asha T's birthday is tomorrow", 'Time to plan a wish or a gift', at(24, 8)));
  seen.push(r('Pay maid', 'Every month', at(1 + 0, 9)), r('Call plumber', 'Reminder', at(18, 11, 15)));
  seen.push(r('Test Home EMI in 3 days', '₹20,000 · keep the balance in your account', at(17, 8)));
  seen.push(r('Tomorrow: Concert at 20:00', '2 tickets · Arena', at(18, 8)), r('✈ Leave for the airport now · TS123 at 10:00', 'x', at(19, 6)), r('Today: Offsite', 'All day', at(20, 8)));
  seen.push(r('Tomorrow: Call plumber', '18 Dec at 11:15 · arrange what you need today', at(17, 11, 15)));

  const b = rebuildFromReminders(seen);
  it('medicines come back with names, meal slots, clock times and weekdays', () => {
    const t = b.medicines.find(m => m.name === 'Testamol 500')!;
    expect(t.slots).toEqual(expect.arrayContaining(['after_breakfast', 'bedtime']));
    expect(t.days).toBeUndefined();                      // every day
    expect(b.medicines.find(m => m.name === 'Vitamin T')!.times).toEqual(['08:00']);
    const w = b.medicines.find(m => m.name === 'Weekly Tab')!;
    expect(w.times).toEqual(['10:00']);
    expect(w.days).toEqual([new Date(2026, 11, 19).getDay()]);
    expect(b.medicines).toHaveLength(3);
  });
  it('dues, cards, subscriptions, EMIs and birthdays come back with amounts and dates', () => {
    expect(b.bills.find(x => x.payee === 'Test Realty Rent')).toMatchObject({ amount: 5000, currency: 'AED', dueDate: '2026-12-31', category: 'rent' });
    expect(b.cards[0]).toMatchObject({ institution: 'Test Bank', last4: '1234', outstanding: 12500, currency: 'INR', dueDate: '2026-12-20' });
    expect(b.subscriptions[0]).toMatchObject({ merchant: 'Testflix', amount: 9.99, currency: 'USD', renewsOn: '2026-12-24' });
    expect(b.bills.find(x => x.payee === 'Test Home EMI')).toMatchObject({ amount: 20000, dueDate: '2026-12-20', recurring: 'monthly', category: 'loan' });
    expect(b.people[0]).toMatchObject({ name: 'Asha T', birthday: '--12-25' });
  });
  it('your own reminders come back with time and repeat; trips, tickets, events and the brief are left to Gmail/Calendar', () => {
    expect(b.notes.find(x => x.title === 'Pay maid')).toMatchObject({ repeat: 'monthly', body: '' });
    expect(b.notes.find(x => x.title === 'Call plumber')).toMatchObject({ remindAt: '2026-12-18T11:15', repeat: 'none' });
    expect(b.notes.map(x => x.title)).not.toContain('Tomorrow: Call plumber');
    const all = JSON.stringify(b);
    for (const s of ['Concert', 'TS123', 'Offsite', 'brief']) expect(all).not.toContain(s);
  });
  it('nothing already in the vault is duplicated', () => {
    const again = rebuildFromReminders(seen, { medicines: b.medicines, bills: b.bills, notes: b.notes, cards: b.cards, people: b.people, subscriptions: b.subscriptions } as any);
    expect(Object.values(again).flat()).toHaveLength(0);
  });
  it('money in any format', () => {
    expect(parseMoney('₹1,23,456')).toEqual({ amount: 123456, currency: 'INR' });
    expect(parseMoney('AED 630')).toEqual({ amount: 630, currency: 'AED' });
  });
});

describe('copies of delivered reminders on the phone', () => {
  it('are sealed: unreadable without the private key, readable with it, removed once taken', async () => {
    const priv = await ensurePushKey();
    const sealed = await sealPush({ tag: '42', title: '💊 Time for Testamol 500', body: 'At bedtime', got: 1 });
    expect(JSON.stringify(sealed)).not.toContain('Testamol');
    await set('navras.push.42.1', sealed);
    const other = await ensurePushKey();                   // a different key can't open it
    await set('navras.push.42.2', sealed);
    expect(await takeKeptPushes(other)).toHaveLength(0);
    await set('navras.push.42.3', sealed);
    const got = await takeKeptPushes(priv);
    expect(got).toEqual([{ tag: '42', title: '💊 Time for Testamol 500', body: 'At bedtime', got: 1 }]);
    expect(await takeKeptPushes(priv)).toHaveLength(0);
  });
});
