// Rebuild items from reminders that were already scheduled before the vault's data was lost.
// Each reminder's wording comes from planNotifications (notify.ts); this reads it back. Trips,
// tickets, calendar events and orders are skipped: Gmail and Calendar bring those back in full.
import type { VaultData, Medicine, Note, Bill, Card, Subscription, Person, MealSlot, Repeat } from './types';
import { SLOT_LABEL } from './meds';
import { REPEAT_LABEL } from './repeat';
import { randomId } from './crypto';

export interface SeenReminder { tag: string; title: string; body: string; at: number }
export interface Rebuilt { medicines: Medicine[]; notes: Note[]; bills: Bill[]; cards: Card[]; subscriptions: Subscription[]; people: Person[] }

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const localTime = (ms: number) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const plusDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return localDate(+d); };
const daysOut = (s: string) => (/today/i.test(s) ? 0 : /tomorrow/i.test(s) ? 1 : Number(s.match(/in (\d+) days?/i)?.[1] ?? 0));
const src = { channel: 'manual' as const, sender: 'Recovered from your reminders' };
const base = () => ({ id: randomId(), createdAt: new Date().toISOString(), source: { ...src } });

const SYMBOL: Record<string, string> = { '₹': 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP', 'AED': 'AED', 'SAR': 'SAR', 'QAR': 'QAR', 'OMR': 'OMR', 'KWD': 'KWD', 'BHD': 'BHD', 'S$': 'SGD', 'US$': 'USD', 'INR': 'INR', 'USD': 'USD' };
/** "₹12,500" / "AED 1,234.50" / "$9.99" → amount and currency. */
export function parseMoney(s: string): { amount?: number; currency?: string } {
  const m = s.match(/^\s*([A-Z]{3}|US\$|S\$|[₹$€£])?\s*([\d,]+(?:\.\d+)?)\s*([A-Z]{3})?/);
  if (!m) return {};
  const amount = Number(m[2].replace(/,/g, ''));
  const cur = m[1] ?? m[3];
  return { amount: Number.isFinite(amount) ? amount : undefined, currency: cur ? SYMBOL[cur] ?? cur : undefined };
}

/** How often dates repeat (daily, weekly, monthly…) from at least two occurrences. */
function repeatOf(dates: string[]): Repeat | undefined {
  const u = [...new Set(dates)].sort();
  if (u.length < 2) return undefined;
  const gaps = u.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(u[i])) / 864e5));
  const g = Math.min(...gaps);
  if (g === 1) return 'daily';
  if (g === 7) return 'weekly';
  if (g >= 28 && g <= 31) return 'monthly';
  if (g >= 89 && g <= 92) return 'quarterly';
  if (g >= 364 && g <= 366) return 'yearly';
  return undefined;
}

const SKIP = [/^Your Navras brief/, /^1-minute sweep/, /^✈/, /^🚆/, /^📦/, /^Web check-in/, /^In \d+ (?:hours?|min|h)\b/, /^In 2 hours:/, /^Now: /, /^Today: /, /^Tomorrow \d{2}:\d{2}:/, /^Cycle reminder$/, /^📬/, /^Restoring your reminders/];
const isTicketOrEvent = (r: SeenReminder) => /^Tomorrow: /.test(r.title) && (/\btickets?\b/i.test(r.body) || /^All day/.test(r.body) || /^\d{1,2}:\d{2}/.test(r.body));
const isNoteLead = (r: SeenReminder) => /· (arrange what you need today|coming up)$/.test(r.body) && (/^Tomorrow: /.test(r.title) || / in \d+ days$/.test(r.title));

export function rebuildFromReminders(seen: SeenReminder[], have: Partial<VaultData> = {}): Rebuilt {
  const out: Rebuilt = { medicines: [], notes: [], bills: [], cards: [], subscriptions: [], people: [] };
  const groups = new Map<string, SeenReminder[]>();
  const byTag = new Map<string, SeenReminder>();
  for (const r of seen) if (r.title && !byTag.has(r.tag)) byTag.set(r.tag, r);
  const add = (k: string, r: SeenReminder) => { const g = groups.get(k) ?? []; g.push(r); groups.set(k, g); };
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const has = (list: unknown[] | undefined, name: string, field: string) => (list ?? []).some((x: any) => norm(String(x?.[field] ?? '')) === norm(name));

  for (const r of byTag.values()) {
    const t = r.title.trim(), b = (r.body ?? '').trim();
    if (SKIP.some(re => re.test(t)) || isTicketOrEvent(r) || isNoteLead(r)) continue;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^💊 Time for (.+)$/))) add(`med|${m[1]}`, r);
    else if ((m = t.match(/^(.+)'s (birthday|anniversary) is (today|tomorrow)$/))) add(`person|${m[1]}|${m[2]}|${m[3]}`, r);
    else if ((m = t.match(/^(.+) (renews|expires) (tomorrow|in 2 days)$/)) && / · manage it in the app/.test(b)) add(`sub|${m[1]}|${m[2]}`, r);
    else if ((m = b.match(/^(.+?) · (due today|due in \d+ days?)$/))) add(`due|${t}`, r);
    else if ((m = t.match(/^(.+) EMI (?:in (\d+) days?|due today)$/))) add(`emi|${m[1]}`, r);
    else if ((m = t.match(/^(.+): deadline in (\d+) days?$/))) add(`dl|${m[1]}`, r);
    else if ((m = t.match(/^(.+?) (matures|policy renews|expires) (?:in \d+ days?|today)$/))) add(`exp|${m[1]}|${m[2]}`, r);
    else add(`note|${t}`, r);
  }

  for (const [k, list] of groups) {
    const [kind, name, x, y] = k.split('|');
    const first = list.reduce((a, r) => (r.at < a.at ? r : a));
    if (kind === 'med') {
      if (has(have.medicines, name, 'name')) continue;
      const slots = new Set<MealSlot>(), times = new Set<string>(), days = new Set<number>(), dates = new Set<string>();
      for (const r of list) {
        const slot = (Object.entries(SLOT_LABEL) as [MealSlot, string][]).find(([, l]) => l === r.body)?.[0];
        if (slot) slots.add(slot); else times.add(localTime(r.at));
        days.add(new Date(r.at).getDay()); dates.add(localDate(r.at));
      }
      const span = [...dates].sort();
      const longEnough = span.length && (Date.parse(span[span.length - 1]) - Date.parse(span[0])) / 864e5 >= 6;
      out.medicines.push({ ...base(), name, times: [...times].sort(), slots: slots.size ? [...slots] : undefined, days: longEnough && days.size < 7 ? [...days].sort() : undefined, startDate: localDate(Date.now()), taken: {} } as Medicine);
    } else if (kind === 'person') {
      if (has(have.people, name, 'name') || out.people.some(p => p.name === name)) continue;
      const date = plusDays(localDate(first.at), y === 'tomorrow' ? 1 : 0);
      out.people.push({ ...base(), name, relation: x === 'anniversary' ? 'Anniversary' : '', [x === 'anniversary' ? 'anniversary' : 'birthday']: `--${date.slice(5)}` } as Person);
    } else if (kind === 'sub') {
      if (has(have.subscriptions, name, 'merchant') || out.subscriptions.some(s => s.merchant === name)) continue;
      const lead = /tomorrow/.test(first.title) ? 1 : 2;
      const until = plusDays(localDate(first.at), lead);
      const money = parseMoney(first.body);
      out.subscriptions.push({ ...base(), merchant: name, amount: money.amount, currency: money.currency, cycle: 'unknown', active: true, autoRenew: x === 'renews', renewsOn: x === 'renews' ? until : undefined, validTill: until } as Subscription);
    } else if (kind === 'due' || kind === 'emi') {
      const dues = list.map(r => plusDays(localDate(r.at), daysOut(kind === 'emi' ? r.title : r.body))).sort();
      const money = parseMoney(first.body.split(' · ')[0]);
      const card = kind === 'due' ? name.match(/^(.+?) ••(\d{0,4})$/) : null;
      if (card) {
        if (has(have.cards, card[1], 'institution')) continue;
        out.cards.push({ ...base(), kind: 'credit_card', institution: card[1], last4: card[2] || undefined, outstanding: money.amount, currency: money.currency, dueDate: dues[0] } as Card);
      } else {
        const payee = kind === 'emi' ? `${name} EMI` : name;
        if (has(have.bills, payee, 'payee')) continue;
        out.bills.push({ ...base(), payee, amount: money.amount, currency: money.currency, category: kind === 'emi' ? 'loan' : /rent/i.test(payee) ? 'rent' : 'other', dueDate: dues[0], recurring: kind === 'emi' ? 'monthly' : repeatOf([...new Set(dues)]) ?? 'none' } as Bill);
      }
    } else if (kind === 'dl' || kind === 'exp') {
      const title = kind === 'dl' ? name : `${name} ${x}`;
      if (has(have.notes, title, 'title')) continue;
      const when = kind === 'dl' ? (first.body.match(/Due (\d{4}-\d{2}-\d{2})/)?.[1] ?? plusDays(localDate(first.at), daysOut(first.title))) : plusDays(localDate(first.at), daysOut(first.title));
      out.notes.push({ ...base(), title, body: first.body, expiry: when, remindAt: undefined } as Note);
    } else if (kind === 'note') {
      if (has(have.notes, name, 'title')) continue;
      const dates = list.map(r => localDate(r.at));
      const fromBody = (Object.entries(REPEAT_LABEL) as [Repeat, string][]).find(([, l]) => l === first.body)?.[0];
      const repeat = fromBody && fromBody !== 'none' ? fromBody : repeatOf(dates);
      const body = first.body === 'Reminder' || Object.values(REPEAT_LABEL).includes(first.body) ? '' : first.body;
      out.notes.push({ ...base(), title: name, body, remindAt: `${localDate(first.at)}T${localTime(first.at)}`, repeat: repeat ?? 'none' } as Note);
    }
  }
  return out;
}
