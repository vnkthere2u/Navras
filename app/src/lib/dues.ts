// One answer to "which bills are due, when, and for how much", used by every screen
// (Today tiles, Today's "Due 7d", the timeline, the calendar, the Bills list) and by reminders,
// so they can never disagree.
//
// Rules
//  • An unpaid bill is due on its own due date, for its own amount.
//  • A paid repeating bill shows its next cycle ("expected") — unless a newer bill from the same
//    payee has already arrived: that newer bill is the next cycle, with its real amount.
//  • Same payee = same consumer/reference number, or the same name once "Ltd", "Limited",
//    "Bill", "Electricity"… are set aside ("CESC Ltd" = "CESC Limited" = "CESC").
//  • An expected amount is last cycle's; for bills whose amount varies (power, water, phone…) it
//    is marked as an estimate.

import type { Bill, Subscription } from './types';
import { addDays } from './format';
import { nextOccurrence, occurrences } from './repeat';

const norm = (x?: string) => (x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const NOISE = /\b(?:the|ltd|limited|pvt|private|co|company|corp|corporation|inc|llc|llp|plc|pbc|gmbh|india|bill|bills|payment|electricity|electric|power|supply|services?|utility|online)\b/gi;

/** The payee as a key: "CESC Limited — Electricity" and "CESC Ltd" are the same. */
export function payeeKey(payee?: string): string {
  const head = (payee ?? '').split(/\s[—–-]\s/)[0];
  const core = norm(head.replace(NOISE, ' '));
  return core || norm(payee);
}

/** Same payee and account: when both bills carry a consumer/reference number it decides
 *  (two Airtel numbers stay apart); otherwise the payee names decide. */
export const samePayee = (a: Pick<Bill, 'payee' | 'reference'>, b: Pick<Bill, 'payee' | 'reference'>) =>
  a.reference && b.reference ? norm(a.reference) === norm(b.reference) : payeeKey(a.payee) === payeeKey(b.payee);

/** Bills whose amount changes every cycle. */
export const variableAmount = (b: Bill) =>
  b.category === 'utility' || /electric|power|cesc|bescom|tata power|adani|msedcl|tneb|water|gas|broadband|internet|wifi|fibre|fiber|postpaid|mobile|phone|dth|credit card/i.test(b.payee);

/** A newer bill from the same payee (the next cycle that actually arrived). */
export function newerBill(b: Bill, bills: Bill[]): Bill | undefined {
  if (!b.dueDate) return undefined;
  return bills.find(x => x !== b && x.id !== b.id && samePayee(x, b) &&
    // a later due date, or — when the email had no due date — received after this one
    (x.dueDate ? x.dueDate > b.dueDate! : !!x.createdAt && !!b.createdAt && x.createdAt > b.createdAt));
}

export interface BillDue {
  bill: Bill;
  date: string;
  amount?: number;
  currency: string;
  /** Next cycle of a paid repeating bill — no bill for it has arrived yet. */
  expected: boolean;
  /** Amount is last cycle's and these bills vary. */
  estimate: boolean;
}

/**
 * Bill dues between `from` and `to` (inclusive). Unpaid bills are included however late
 * (`overdueFrom` limits how far back), expected cycles only from `today` on.
 */
export function billDues(bills: Bill[], from: string, to: string, today = from, overdueFrom?: string): BillDue[] {
  const out: BillDue[] = [];
  for (const b of bills) {
    if (!b.dueDate) continue;
    const cur = b.currency ?? 'INR';
    if (!b.paid) {
      if (b.dueDate <= to && b.dueDate >= (overdueFrom ?? '0000')) out.push({ bill: b, date: b.dueDate, amount: b.amount, currency: cur, expected: false, estimate: false });
      continue;
    }
    if (!b.recurring || b.recurring === 'none' || newerBill(b, bills)) continue;
    const start = addDays(b.dueDate, 1) > today ? addDays(b.dueDate, 1) : today;
    const nx = nextOccurrence(b.dueDate, b.recurring, start > from ? start : from, b.until);
    if (nx && nx <= to) out.push({ bill: b, date: nx, amount: b.amount, currency: cur, expected: true, estimate: variableAmount(b) });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

/** Every due date of a bill between from and to, for the calendar: repeats stop where a newer bill takes over. */
export function billCalendar(b: Bill, bills: Bill[], from: string, to: string): string[] {
  if (!b.dueDate) return [];
  const rep = b.recurring && b.recurring !== 'none' ? b.recurring : undefined;
  const next = newerBill(b, bills);
  const until = [b.until, next ? addDays(next.dueDate ?? next.createdAt.slice(0, 10), -1) : undefined].filter((x): x is string => !!x).sort()[0];
  return occurrences(b.dueDate, rep, from, to, 60, until);
}

// ---- Subscriptions ----
export const SUB_PER_MONTH: Record<Subscription['cycle'], number> = { weekly: 4.33, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, unknown: 1 } as Record<Subscription['cycle'], number>;
export const subUntil = (s: Subscription) => s.validTill ?? s.renewsOn;
/** Active and not past its end date: what counts toward "per month" everywhere. */
export const liveSubscription = (s: Subscription, today: string) => s.active && (!subUntil(s) || subUntil(s)! >= today);
