// Understands short instructions typed in the app or shared from WhatsApp, e.g.
//   "Pay maid 5000 on 1st every month"   → bill, ₹5,000, due the 1st, monthly
//   "Remind me to call mom tomorrow 6pm" → reminder, tomorrow 18:00
//   "Electricity bill 2340 due 15 Dec"   → bill
//   "Passport renewal by 20 March"       → note with a deadline
//   "Note: wifi password is on the router" → note
// Everything runs on the phone.

import type { SectionId, Repeat } from '../types';
import { parseDate } from './extract';
import { parseMoney } from '../money';
import { endAfter } from '../repeat';

export interface QuickItem { section: SectionId; type: 'bill' | 'note'; summary: string; data: Record<string, any>; missing?: string[] }

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Dates people type: today, tomorrow, day after, next friday, on 1st, 15 Dec, 15/12, in 3 days. */
export function quickDate(t: string, now = new Date()): string | undefined {
  const s = t.toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n: number) => { const d = new Date(base); d.setDate(d.getDate() + n); return isoOf(d); };
  if (/\bday after tomorrow\b/.test(s)) return plus(2);
  if (/\btomorrow\b|\btmrw\b|\bkal\b/.test(s)) return plus(1);
  if (/\btoday\b|\btonight\b|\baaj\b/.test(s)) return plus(0);
  const inN = s.match(/\bin (\d{1,3}) (day|week|month)s?\b/);
  if (inN) return inN[2] === 'day' ? plus(+inN[1]) : inN[2] === 'week' ? plus(7 * +inN[1]) : (() => { const d = new Date(base); d.setMonth(d.getMonth() + +inN[1]); return isoOf(d); })();
  const wd = s.match(/\b(?:next |this |on )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*day\b/);
  if (wd) { const target = DAYS.findIndex(d => d.startsWith(wd[1])); let diff = (target - base.getDay() + 7) % 7; if (diff === 0 || /next/.test(wd[0])) diff = diff || 7; return plus(diff); }
  const full = parseDate(t);
  if (full) return full;
  // "15 Dec" / "Dec 15" without a year → the next such date.
  const mon = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (mon) {
    const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(mon[2] ?? mon[3]);
    const day = +(mon[1] ?? mon[4]);
    let d = new Date(base.getFullYear(), m, day);
    if (d < base) d = new Date(base.getFullYear() + 1, m, day);
    return isoOf(d);
  }
  const dm = s.match(/\b(\d{1,2})[/.-](\d{1,2})\b(?![/.-]\d)/);
  if (dm) { let d = new Date(base.getFullYear(), +dm[2] - 1, +dm[1]); if (d < base) d = new Date(base.getFullYear() + 1, +dm[2] - 1, +dm[1]); return isoOf(d); }
  // "on 1st" / "by the 5th" → that day this month, or next month if passed.
  const nth = s.match(/\b(?:on|by|before|every|due)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b|\b(\d{1,2})(?:st|nd|rd|th)\b/);
  if (nth) { const day = +(nth[1] ?? nth[2]); let d = new Date(base.getFullYear(), base.getMonth(), day); if (d < base) d = new Date(base.getFullYear(), base.getMonth() + 1, day); return isoOf(d); }
  return undefined;
}

/** "6pm", "6:30 pm", "18:30", "at 7" (7 = morning before noon is assumed only with am). */
export function quickTime(t: string): string | undefined {
  const s = t.toLowerCase();
  const ap = s.match(/\b(\d{1,2})(?::|\.)?(\d{2})?\s*(am|pm)\b/);
  if (ap) { let h = +ap[1] % 12; if (ap[3] === 'pm') h += 12; return `${pad(h)}:${ap[2] ?? '00'}`; }
  const hm = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (hm) return `${pad(+hm[1])}:${hm[2]}`;
  const at = s.match(/\bat (\d{1,2})\b/);
  if (at) { const h = +at[1]; return `${pad(h < 8 ? h + 12 : h)}:00`; }
  if (/\bmorning\b/.test(s)) return '09:00';
  if (/\bevening\b|\btonight\b/.test(s)) return '19:00';
  if (/\bafternoon\b/.test(s)) return '15:00';
  if (/\b(?:tomorrow|today|tmrw|kal|aaj|at|this|on\s+\w+day)\s+night\b/.test(s)) return '21:00';
  return undefined;
}

const recurrence = (s: string): Repeat =>
  /every\s+(?:3\s+months|quarter)|quarterly/i.test(s) ? 'quarterly' : /every\s+6\s+months|half[\s-]?yearly/i.test(s) ? 'half-yearly'
  : /every\s+month|monthly|each\s+month|har\s+mahine/i.test(s) ? 'monthly' : /every\s+year|yearly|annual/i.test(s) ? 'yearly'
  : /every\s+week|weekly|every\s+(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*day|every\s+weekend/i.test(s) ? 'weekly' : /every\s*day|daily|every\s+morning|every\s+night/i.test(s) ? 'daily' : 'none';

const STRIP = /\b(?:remind(?:\s+me)?(?:\s+to)?|please|pls|navras|(?:on|by|before|due|at)(?=\s+(?:the\s+)?(?:\d|tomorrow|today|tonight|next|this|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))|every\s+(?:month|year|week|quarter|day|\d+\s+months)|monthly|yearly|quarterly|weekly|daily|half[\s-]?yearly|(?:today|tomorrow|tmrw|kal|aaj)\s+(?:morning|evening|afternoon|night)|in\s+the\s+(?:morning|evening|afternoon)|day after tomorrow|today|tomorrow|tonight|next|this|in \d+ (?:days?|weeks?|months?)|(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*day|\d{1,2}(?::|\.)\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:am|pm)|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)|(?:rs\.?|inr|₹|aed|usd|\$)\s?[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s?(?:rs|inr|aed|usd|rupees)|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\b/gi;
// "till March 2027", "until 31 Dec", "for 6 months", "for 10 times": where a repeat stops.
const UNTIL = /\b(?:till|until|upto|up\s+to|ending|ends?\s+(?:on|in)?)\s+([^,;]+?)\s*$|\bfor\s+(\d{1,3})\s+(?:months?|times|weeks?|quarters?|years?|days?)\b/i;
function untilOf(line: string, start: string | undefined, rec: Repeat, now: Date): string | undefined {
  const m = line.match(UNTIL);
  if (!m) return undefined;
  if (m[2] && start && rec !== 'none') return endAfter(start, rec, +m[2]);
  if (!m[1]) return undefined;
  const my = m[1].match(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})$/i);
  if (my) { const mi = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(my[1].toLowerCase().slice(0, 3)); return isoOf(new Date(+my[2], mi + 1, 0)); }
  return quickDate(m[1], now);
}

const tidy = (s: string) => s.replace(UNTIL, ' ').replace(STRIP, ' ').replace(/\b(?:of\s+every|of\s+each|from|starting)\b/gi, ' ').replace(/^\s*(?:to|for)\s+/i, '').replace(/\s+(?:of|on|from|every|each)\s*$/i, '').replace(/^\s*(?:note|todo|track|add)\s*[:\-]?\s*/i, '').replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '').trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function parseQuick(input: string, now = new Date(), currency = 'INR'): QuickItem[] {
  const lines = input.split(/\r?\n|;\s*/).map(l => l.trim()).filter(l => l.length > 1);
  return lines.map(line => {
    const date = quickDate(line.replace(UNTIL, ' '), now);
    const time = quickTime(line);
    const money = parseMoney(line, currency) ?? (/\b(pay|bill|emi|rent|fee|salary|due)\b/i.test(line) ? (() => {
      // A 19xx/20xx number is a year only right after a month or "in"/"year" ("15 March 2027", "in 2027").
      for (const m of line.matchAll(/\b(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{2,7}(?:\.\d{1,2})?)\b(?!\s*(?:am|pm|st|nd|rd|th|:|[/.-]\d))/gi)) {
        const n = m[1].replace(/,/g, '');
        const year = /^(19|20)\d\d$/.test(n) && /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?$|\b(?:in|year|of)\s+$/i.test(line.slice(0, m.index));
        if (!year) return { amount: +n, currency };
      }
      return undefined;
    })() : undefined);
    const rec = recurrence(line);
    // Dates inside "till …" / "until …" are the end, not the start.
    const isBill = !!money && /\b(pay|bill|emi|rent|fee|fees|premium|due|maid|cook|driver|society|maintenance|electricity|water|gas|internet|wifi|recharge)\b/i.test(line);
    if (isBill) {
      const digits = String(Math.trunc(money!.amount)).split('').join(',?');
      const payee = cap(tidy(line.replace(/\b(pay|bill|for)\b/gi, ' ').replace(new RegExp(`(?:₹|rs\\.?|inr)?\\s?(?<![\\d,])${digits}(?:\\.\\d+)?\\b`, 'i'), ' '))) || 'Payment';
      return { section: 'bills', type: 'bill', summary: `${payee} · ${money!.currency === 'INR' ? '₹' : money!.currency + ' '}${money!.amount}`, data: { payee, amount: money!.amount, currency: money!.currency, dueDate: date, recurring: rec, until: untilOf(line, date, rec, now), category: /electric|water|gas|internet|wifi|recharge/i.test(line) ? 'utility' : /rent/i.test(line) ? 'rent' : /\bemi\b|\bloan\b/i.test(line) ? 'loan' : 'other', paid: false }, missing: date ? [] : ['dueDate'] };
    }
    const title = cap(tidy(line)) || line;
    const deadline = /\b(by|before|deadline|expires?|renew)\b/i.test(line) && !time;
    const data: Record<string, any> = { title, body: line, color: 'plain' };
    if (date && deadline) data.expiry = date;
    if (date || time) data.remindAt = time ? `${date ?? isoOf(now)}T${time}` : date;
    if (rec !== 'none') { data.repeat = rec; data.remindAt ??= isoOf(now); data.until = untilOf(line, data.remindAt.slice(0, 10), rec, now); }
    return { section: 'notes', type: 'note', summary: data.remindAt ? `Reminder: ${title}` : `Note: ${title}`, data };
  });
}
