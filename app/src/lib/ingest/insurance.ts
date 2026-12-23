// Insurance mail → the Insurance tab, never a stack of "paid bills".
//
// A purchase sends many mails: proposal saved, payment received, KYC submitted, one "policy issued" mail
// per insured person with that person's policy schedule PDF, reminders. What matters is the policies:
// each schedule PDF is read (Navras's policy reader, reviewed by the engine, every value checked against
// the PDF) and filed as its own policy, with the PDF attached. A payment confirmation marks the policy
// paid (or, with no schedule yet, records the policy from what the mail says). Proposal / KYC / reminder
// mails add nothing and are filed away. Only a real premium-due notice (a future due date, not paid)
// stays a bill.

import type { Policy } from '../types';
import type { EngineResult } from '../engine';
import { readPolicyChecked } from './policy';
import { reviewReading, type ReviewHooks } from './review';
import { groundPolicy, mergeReadings } from '../docgrounding';
import type { FileReader, FileResult } from './router';

/** Mail about insurance (not just any mail with a "privacy policy" link). */
export const INSURANCE = /\b(insurance|insurer|assurance|premium|sum\s+(?:insured|assured)|policy\s+(?:no|number|issued|copy|schedule|document|certificate|has\s+been\s+issued))\b/i;
/** A policy schedule / certificate (the document that is the policy), not its wording or brochure. */
const SCHEDULE = /policy\s*(?:no|number)\b|policy\s+schedule|certificate\s+of\s+insurance|schedule\s+of\s+(?:benefits|cover(?:age)?s?)|period\s+of\s+insurance|policy\s+period/i;
const NOT_SCHEDULE = /wording|terms|conditions|brochure|prospectus|clause|claim\s*form|kyc|proposal/i;
const PAID = /\b(payment\s+(?:of\s+[^\n]{0,30})?(?:was\s+)?(?:success(?:ful(?:ly)?)?|received|completed|confirmed)|has\s+been\s+received\s+successfully|premium\s+(?:paid|received)|receipt)\b/i;
const ISSUED = /\bpolicy\s+(?:has\s+been\s+)?issued|policy\s+(?:copy|document|schedule)\s+(?:is\s+)?attached|your\s+policy\s+is\s+(?:ready|active)|welcome\s+to\s+your\s+policy/i;

/** The engine's document reading as policy fields (then checked against the text by groundPolicy). */
export function policyFromFile(r: FileResult | undefined, text: string): Partial<Policy> {
  if (!r) return {};
  const g = groundPolicy({ insurer: r.insurer ?? r.company, kind: r.policy_kind, policy_no: r.policy_no, insured: r.insured, sum_insured: r.sum_insured, premium: r.premium ?? r.amount, frequency: r.frequency, currency: (r as any).premium_currency ?? r.currency, start: r.start, renewal: r.renewal, nominee: r.nominee }, text);
  const sc = (r as any).sum_insured_currency;
  if (g.sumInsured && typeof sc === 'string' && /^[A-Z]{3}$/.test(sc)) g.sumInsuredCurrency = sc;
  return g;
}

/** Built-in reading and the engine's checked reading together. The built-in reader's currencies win:
 *  it reads them from the very heading of each figure ("Premium Details (₹)", "Sum Insured (US$)"). */
export function combinePolicy(builtIn: Partial<Policy>, engine: Partial<Policy>, sure: ('insurer' | 'sumInsured')[] = []): Partial<Policy> {
  const p = mergeReadings(engine as Record<string, any>, builtIn as Record<string, any>) as Partial<Policy>;
  // Values the built-in reader took from the document's structure — the issuer by its legal name and
  // domain, the cover from the Sum Insured column — are kept over the engine's.
  for (const k of sure) if (builtIn[k] != null) (p as any)[k] = builtIn[k];
  if (sure.includes('sumInsured')) p.sumInsuredCurrency = builtIn.sumInsuredCurrency;
  if (builtIn.currency) p.currency = builtIn.currency;
  if (builtIn.sumInsuredCurrency) p.sumInsuredCurrency = builtIn.sumInsuredCurrency;
  // "MR. SAMPLE KUMAR" (a name cut at a line break) vs "Sample Kumar Tester": the fuller one.
  const a = (s?: string) => (s ?? '').toLowerCase().replace(/\b(mr|mrs|ms|dr|miss)\b\.?/g, '').replace(/[^a-z]/g, '');
  if (builtIn.insured && engine.insured && a(engine.insured).startsWith(a(builtIn.insured))) p.insured = engine.insured;
  // "HDFC ERGO General Insurance Company Limited" → the name people use, "HDFC ERGO".
  if (builtIn.insurer && engine.insurer && engine.insurer.toLowerCase().includes(builtIn.insurer.toLowerCase())) p.insurer = builtIn.insurer;
  else if (p.insurer) p.insurer = p.insurer.replace(/\s+(?:General\s+|Health\s+|Life\s+)?(?:Insurance|Assurance)\s+(?:Company|Co\.?)(?:\s+(?:Limited|Ltd\.?))?\.?$/i, '').trim() || p.insurer;
  if (p.sumInsuredCurrency && p.sumInsuredCurrency === p.currency) delete p.sumInsuredCurrency;
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== '')) as Partial<Policy>;
}

export interface InsuranceOutcome {
  policies: { data: Partial<Policy> & Record<string, any>; summary: string; complete: boolean; mustWait?: boolean; note?: string; docText?: string }[];
  /** A premium still to pay: kept as a bill (the caller's normal bill reading). */
  dueNotice?: boolean;
}

/** Decide what an insurance mail is and read its policies. */
export async function readInsuranceMail(o: {
  er: EngineResult; subject: string; body: string; date?: string; today: string;
  pdfs: { name: string; text: string; bytes?: Uint8Array; cells?: import('./pdf').PdfCell[] }[];
  readFile?: FileReader; save?: (b: Uint8Array) => Promise<string>; hooks?: ReviewHooks;
}): Promise<InsuranceOutcome> {
  const head = `${o.subject}\n${o.body.slice(0, 3000)}`;
  const paid = PAID.test(head) || o.er.kind === 'payment_receipt' || !!o.er.paid;
  if (o.er.kind === 'bill' && o.er.due_date && o.er.due_date >= o.today && !paid) return { policies: [], dueNotice: true };
  const ref = head.match(/\b(?:ref(?:erence)?\.?\s*id|transaction\s*id|booking\s*id|application\s*(?:no|number))\s*[:\-–]?\s*([A-Z0-9][A-Z0-9\-]{5,})/i)?.[1];
  const policies: InsuranceOutcome['policies'] = [];
  for (const pdf of o.pdfs) {
    if (NOT_SCHEDULE.test(pdf.name) || !SCHEDULE.test(pdf.text) || /policy\s+wording/i.test(pdf.text.slice(0, 1500))) continue;
    const { policy: builtIn, sure } = readPolicyChecked(pdf.text, pdf.cells);
    // One engine call: the review (when available) checks and completes the built-in reading.
    const engine = o.readFile && !o.hooks?.review ? policyFromFile(await o.readFile(pdf.name, pdf.text).catch(() => undefined), pdf.text) : {};
    let data: Record<string, any> = combinePolicy(builtIn, engine, sure);
    if (!data.insurer && !data.policyNo) continue;
    // Checked before it is saved (a learned format, else the engine's review against the schedule).
    const rv = await reviewReading('policy', data, pdf.text, pdf.cells, o.hooks);
    data = rv.data;
    data.ref = pdf.text.match(/\bbooking\s*id\s*[:\-]?\s*\n?\s*(\d{6,})/i)?.[1] ?? ref;
    if (paid) data.paidOn = o.date?.slice(0, 10);
    if (o.save && pdf.bytes && pdf.bytes.length <= 15e6) data.file = { blobId: await o.save(pdf.bytes), name: pdf.name, mime: 'application/pdf' };
    policies.push({ data, summary: policySummary(data), complete: !!(data.insurer && (data.policyNo || data.renewal)), mustWait: rv.mustWait, docText: pdf.text.slice(0, 8000), note: 'Navras filled in what it read from the policy. Check each detail, clear anything you don’t want kept, then save.' });
  }
  if (policies.length) return { policies };
  // No schedule attached: a payment confirmation or a "policy issued" mail still records the policy from
  // what it says (insurer, plan, cover, premium, period) — proposal / KYC / reminders add nothing.
  if (!paid && !ISSUED.test(head)) return { policies: [] };
  const { policy: builtIn, sure } = readPolicyChecked(o.body);
  const engine = o.readFile ? policyFromFile(await o.readFile(o.subject || 'insurance mail', `${o.subject}\n${o.body}`).catch(() => undefined), `${o.subject}\n${o.body}`) : {};
  const data: Record<string, any> = combinePolicy(builtIn, engine, sure);
  if (!data.premium && paid && o.er.amount != null) { data.premium = o.er.amount; data.currency ??= o.er.currency; }
  data.insurer ??= o.er.company;
  if (!data.insurer) return { policies: [] };
  data.ref = ref;
  if (paid) data.paidOn = o.date?.slice(0, 10);
  return { policies: [{ data, summary: policySummary(data), complete: !!(data.insurer && (data.policyNo || data.renewal || data.paidOn)) }] };
}

const policySummary = (d: Record<string, any>) => `${d.insurer ?? 'Insurance'} ${d.kind && d.kind !== 'other' ? `${d.kind} ` : ''}policy${d.insured ? ` · ${String(d.insured).split(',')[0]}` : ''}${d.policyNo ? ` · ${d.policyNo}` : ''}`;
