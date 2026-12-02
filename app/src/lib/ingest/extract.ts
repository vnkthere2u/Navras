// Sender-agnostic extraction: classify an email into a section and pull structured fields
// using language-level heuristics that work for any bank, biller, airline or merchant.

import type { SectionId, EntityType } from '../types';

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11
};

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return undefined;
  return `${y}-${pad(m + 1)}-${pad(d)}`;
};
const fixYear = (y: number) => (y < 100 ? 2000 + y : y);

/** Parse the first date in a string. Indian ordering (DD/MM) is assumed for numeric dates. */
export function parseDate(s: string): string | undefined {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})/))) return iso(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/\b(\d{1,2})[\s\-/.]*([A-Za-z]{3,9})[\s\-/.,']*(\d{2,4})\b/))) {
    const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo !== undefined) return iso(fixYear(+m[3]), mo, +m[1]);
  }
  if ((m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/))) {
    const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo !== undefined) return iso(+m[3], mo, +m[2]);
  }
  if ((m = s.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b/))) return iso(fixYear(+m[3]), +m[2] - 1, +m[1]);
  return undefined;
}

const AMOUNT = /(?:₹|rs\.?|inr|r\$)\s*([0-9][0-9,]*(?:\.\d{1,2})?)|([0-9][0-9,]*\.\d{2})\s*(?:₹|inr)?/i;

export function parseAmount(s: string): number | undefined {
  const m = s.match(AMOUNT);
  const raw = m?.[1] ?? m?.[2];
  if (!raw) return undefined;
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/** Find a value that follows one of the labels within a short window (same line or next line). */
function afterLabel<T>(text: string, labels: RegExp[], parse: (s: string) => T | undefined, window = 90): T | undefined {
  for (const label of labels) {
    const re = new RegExp(label.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const v = parse(text.slice(m.index + m[0].length, m.index + m[0].length + window));
      if (v !== undefined) return v;
    }
  }
  return undefined;
}

export const labeled = {
  totalDue: (t: string) => afterLabel(t, [/total\s+(amount\s+)?(due|payable|outstanding)/, /amount\s+(due|payable)/, /closing\s+balance/, /bill\s+amount/, /net\s+payable/, /premium\s+(amount|due)/, /total\s+amount/], parseAmount),
  minDue: (t: string) => afterLabel(t, [/min(imum)?\.?\s+(amount\s+)?due/, /minimum\s+payment/], parseAmount),
  dueDate: (t: string) => afterLabel(t, [/(payment\s+)?due\s+(date|by|on)/, /pay\s+by/, /last\s+date(\s+of\s+payment)?/, /renew(s|al)?\s+(date|on)/, /next\s+(billing|payment|renewal)\s+date/], parseDate),
  statementDate: (t: string) => afterLabel(t, [/statement\s+date/, /bill\s+date/, /invoice\s+date/], parseDate),
  creditLimit: (t: string) => afterLabel(t, [/(total\s+)?credit\s+limit/], parseAmount),
  amountPaid: (t: string) => afterLabel(t, [/amount\s+(paid|charged|debited)/, /you\s+(paid|were\s+charged)/, /total\s+(paid|charged)/, /order\s+total/, /grand\s+total/, /^total/m], parseAmount)
};

export function findLast4(t: string): string | undefined {
  return t.match(/(?:(?:[x*•]{2,}[\s-]*)+|ending\s+(?:in|with)?\s*|card\s+no\.?\s*[:\-]?\s*(?:\d{4,6}[\s*x•-]*)?)(\d{4})\b/i)?.[1];
}
export function findPnr(t: string): string | undefined {
  return t.match(/\b(?:PNR|booking\s+(?:ref(?:erence)?|id|code)|confirmation\s+(?:no|number|code))\s*[:#\-]?\s*([A-Z0-9]{5,10})\b/i)?.[1]?.toUpperCase();
}
export function findFlight(t: string): { number: string; from?: string; to?: string } | undefined {
  const num = t.match(/\b(6E|AI|UK|SG|QP|IX|I5|G8|EK|QR|EY|SQ|LH|BA|AF|KL|TK|UA|AA|DL|[A-Z]{2})[\s-]?(\d{2,4})\b/);
  if (!num) return undefined;
  const route = t.match(/\b([A-Z]{3})\s*(?:→|->|–|-|to)\s*([A-Z]{3})\b/);
  return { number: `${num[1]}${num[2]}`, from: route?.[1], to: route?.[2] };
}

// ---------- Classification ----------

const SIGNALS: Record<Exclude<SectionId, 'today' | 'people' | 'notes'>, RegExp[]> = {
  money: [/credit\s+card/i, /card\s+statement/i, /total\s+amount\s+due/i, /minimum\s+amount\s+due/i, /credit\s+limit/i, /account\s+statement/i, /reward\s+points/i],
  investments: [/consolidated\s+account\s+statement/i, /\bCAS\b/, /folio/i, /\bNAV\b/, /contract\s+note/i, /demat/i, /holding\s+statement/i, /\bSIP\b/, /mutual\s+fund/i, /units\s+allotted/i, /\bISIN\b/i],
  subscriptions: [/subscription/i, /renew(al|ed|s)?/i, /membership/i, /google\s+play/i, /app\s+store|apple\s+(services|media)/i, /your\s+plan/i, /recurring/i, /auto[\s-]?renew/i, /billing\s+cycle/i],
  travel: [/e-?ticket/i, /\bPNR\b/, /boarding\s+pass/i, /itinerary/i, /flight/i, /booking\s+confirm/i, /hotel/i, /web\s+check-?in/i, /IRCTC/i, /reservation/i, /departure/i],
  bills: [/\bbill\b/i, /invoice/i, /premium/i, /\bEMI\b/i, /electricity/i, /broadband|fibre|fiber/i, /postpaid/i, /insurance/i, /\brent\b/i, /property\s+tax/i, /gas\s+connection/i, /water\s+bill/i, /school\s+fee/i],
  health: [/appointment/i, /lab\s+report/i, /prescription/i, /pharmacy/i, /diagnostic/i, /consultation/i, /vaccin/i]
};

export function classify(subject: string, text: string): { section: SectionId; scores: Record<string, number> } {
  const scores: Record<string, number> = {};
  const head = text.slice(0, 4000);
  for (const [sec, res] of Object.entries(SIGNALS)) {
    scores[sec] = res.reduce((s, re) => s + (re.test(subject) ? 3 : 0) + (re.test(head) ? 1 : 0), 0);
  }
  // Disambiguation: a card statement mentions "bill"/"premium" often; an OTT receipt mentions "plan".
  if (scores.money >= 4) scores.bills -= 2;
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return { section: (best && best[1] > 0 ? best[0] : 'notes') as SectionId, scores };
}

export function senderName(from: string | undefined): string {
  if (!from) return 'Unknown';
  const name = from.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  if (name && !/no-?reply|alerts?|info|notification/i.test(name)) return name;
  const domain = from.match(/@([^>\s]+)/)?.[1] ?? from;
  const core = domain.split('.').filter(p => !/^(mail|email|e|alerts?|info|noreply|notify|com|co|in|net|org|bank|nse|bse)$/i.test(p))[0] ?? domain;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

export function senderDomain(from: string | undefined): string {
  return (from?.match(/@([^>\s]+)/)?.[1] ?? from ?? 'unknown').toLowerCase();
}

export interface Extracted {
  section: SectionId;
  confidence: number;
  summary: string;
  entity: { type: EntityType; data: any };
}

/** Build a draft entity from free text. JSON-LD (handled upstream) takes precedence. */
export function extractGeneric(from: string | undefined, subject: string, text: string, receivedAt?: string): Extracted {
  const { section, scores } = classify(subject, text);
  const best = scores[section] ?? 0;
  const confidence = Math.min(0.95, 0.25 + best * 0.08);
  const who = senderName(from);
  const all = `${subject}\n${text}`;

  if (section === 'money') {
    const data = {
      kind: 'credit_card', institution: who, last4: findLast4(all),
      outstanding: labeled.totalDue(all), minDue: labeled.minDue(all),
      dueDate: labeled.dueDate(all), statementDate: labeled.statementDate(all), limit: labeled.creditLimit(all)
    };
    return { section, confidence, entity: { type: 'card', data }, summary: `${who} card${data.last4 ? ' ••' + data.last4 : ''} statement` };
  }
  if (section === 'subscriptions') {
    const store = /google\s*play/i.test(all) ? 'google_play' : /app\s*store|apple/i.test(all) ? 'app_store' : 'direct';
    const merchant = store !== 'direct' ? (all.match(/(?:subscription to|subscribed to|renewal of|for)\s+([A-Z][\w+ .&'-]{2,40}?)(?:\s+(?:has|is|will|on|at|for|\(|-)|[.,\n])/)?.[1] ?? who) : who;
    const cycle = /annual|yearly|per\s+year|\/yr|12\s+months/i.test(all) ? 'yearly' : /quarter|3\s+months/i.test(all) ? 'quarterly' : /week/i.test(all) ? 'weekly' : /month|\/mo/i.test(all) ? 'monthly' : 'unknown';
    const data = { merchant: merchant.trim(), amount: labeled.amountPaid(all) ?? parseAmount(all), cycle, lastCharged: receivedAt?.slice(0, 10), renewsOn: labeled.dueDate(all), store, active: !/cancel(l)?ed|expired/i.test(subject) };
    return { section, confidence, entity: { type: 'subscription', data }, summary: `${data.merchant} subscription` };
  }
  if (section === 'travel') {
    const fl = findFlight(all);
    const start = afterLabel(all, [/depart(ure|s)?/, /journey\s+date/, /date\s+of\s+(travel|journey)/, /check-?in/, /travel\s+date/], parseDate) ?? parseDate(all);
    const train = /IRCTC|train\s+no/i.test(all);
    const data = {
      mode: train ? 'train' : /hotel|check-?in date|stay/i.test(all) && !fl ? 'hotel' : 'flight',
      title: fl?.from && fl?.to ? `${fl.from} → ${fl.to}` : subject.slice(0, 60),
      carrier: who, number: train ? all.match(/train\s+no\.?\s*[:\-]?\s*(\d{5})/i)?.[1] : fl?.number,
      pnr: findPnr(all), from: fl?.from, to: fl?.to, start
    };
    return { section, confidence, entity: { type: 'trip', data }, summary: `${data.title}${data.pnr ? ' · PNR ' + data.pnr : ''}` };
  }
  if (section === 'investments') {
    const data = { assetClass: 'mutual_fund', name: subject.slice(0, 80), platform: who, units: 0, invested: 0 };
    return { section, confidence: Math.min(confidence, 0.6), entity: { type: 'holding', data }, summary: `${who} investment statement — open PDF to import holdings` };
  }
  if (section === 'health') {
    const data = { title: subject, body: text.slice(0, 600), remindAt: labeled.dueDate(all) ?? parseDate(all), color: 'rose' };
    return { section, confidence, entity: { type: 'note', data }, summary: subject };
  }
  if (section === 'bills') {
    const category = /insurance|premium|policy/i.test(all) ? 'insurance' : /\bEMI\b|loan/i.test(all) ? 'loan' : /\brent\b/i.test(all) ? 'rent' : /tax/i.test(all) ? 'tax' : /school|tuition|fee/i.test(all) ? 'education' : /electric|water|gas|broadband|postpaid|mobile|dth|fibre|fiber/i.test(all) ? 'utility' : 'other';
    const data = { payee: who, category, amount: labeled.totalDue(all) ?? labeled.amountPaid(all), dueDate: labeled.dueDate(all), paid: /payment\s+(received|successful)|thank\s+you\s+for\s+(your\s+)?payment/i.test(all), reference: all.match(/(?:account|consumer|policy|customer|CA)\s*(?:no|number|id)\.?\s*[:\-]?\s*([A-Z0-9\-/]{5,20})/i)?.[1] };
    return { section, confidence, entity: { type: 'bill', data }, summary: `${who}${data.amount ? ' · ₹' + data.amount.toLocaleString('en-IN') : ''}` };
  }
  return { section: 'notes', confidence: 0.2, entity: { type: 'note', data: { title: subject || 'Email', body: text.slice(0, 800) } }, summary: subject || 'Unclassified email' };
}
