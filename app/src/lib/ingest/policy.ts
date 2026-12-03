// Reads the key facts of an insurance policy schedule (any insurer): policy number, insurer,
// type, insured, sum insured, premium, period/renewal date and nominee.

import { allDates } from './extract';
import { parseMoney } from '../money';
import type { Policy } from '../types';

const INSURERS = ['LIC', 'Star Health', 'HDFC ERGO', 'HDFC Life', 'ICICI Lombard', 'ICICI Prudential', 'Niva Bupa', 'Max Bupa', 'Care Health', 'Tata AIG', 'Tata AIA', 'Bajaj Allianz', 'SBI Life', 'SBI General', 'Max Life', 'Axis Max Life', 'Go Digit', 'Digit', 'Acko', 'Aditya Birla', 'Kotak', 'New India Assurance', 'United India', 'National Insurance', 'Oriental Insurance', 'Reliance General', 'Royal Sundaram', 'Cholamandalam', 'IFFCO Tokio', 'ManipalCigna', 'Future Generali', 'PNB MetLife', 'Edelweiss', 'Bharti AXA', 'Daman', 'AXA', 'Orient Insurance', 'Allianz', 'Bupa', 'Cigna'];

function after(t: string, re: RegExp): string | undefined {
  const lines = t.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const v = lines[i].slice(m.index! + m[0].length).replace(/^[\s:\-.#]+/, '').split(/\s{3,}/)[0].trim();
    if (v) return v;
    const nx = lines[i + 1]?.trim();
    if (nx) return nx.split(/\s{3,}/)[0];
  }
  return undefined;
}

export function readPolicy(text: string): Partial<Policy> {
  const t = text.slice(0, 15000);
  const kind: Policy['kind'] = /motor|vehicle|car\s+insurance|two[\s-]wheeler|registration\s+no/i.test(t) ? 'motor'
    : /term\s+(?:plan|insurance|life)/i.test(t) ? 'term'
    : /health|mediclaim|hospitali[sz]ation|floater/i.test(t) ? 'health'
    : /travel\s+insurance|trip/i.test(t) ? 'travel'
    : /home|householder|fire\s+insurance|property/i.test(t) ? 'home'
    : /life\s+(?:insurance|assured)|maturity\s+benefit/i.test(t) ? 'life' : 'other';
  const insurer = INSURERS.find(n => new RegExp(`\\b${n.replace(/ /g, '\\s+')}\\b`, 'i').test(t));
  const policyNo = after(t, /policy\s*(?:no|number|#)\.?/i)?.match(/[A-Z0-9][A-Z0-9/\-]{5,30}/i)?.[0];
  const money = (re: RegExp) => { const v = after(t, re); return v ? parseMoney(v, 'INR') ?? (/^[\d,]+(\.\d+)?$/.test(v.replace(/[₹\s]/g, '')) ? { amount: +v.replace(/[^\d.]/g, ''), currency: 'INR' } : undefined) : undefined; };
  const sum = money(/sum\s+(?:insured|assured)|cover(?:age)?\s+amount|basic\s+sum/i);
  const prem = money(/total\s+premium(?:\s+payable|\s+paid)?|premium\s+(?:amount|payable|paid)|(?:annual|gross)\s+premium|\bpremium\b/i);
  // Period: "from 10/01/2026 to 09/01/2027" or separate start / expiry labels.
  const periodLine = t.match(/(?:policy\s+period|period\s+of\s+insurance|period\s+of\s+cover|valid(?:ity)?)[^\n]{0,120}/i)?.[0] ?? '';
  const pd = allDates(periodLine);
  const start = pd[0]?.date ?? allDates(after(t, /(?:policy\s+)?(?:start|commencement|inception|risk\s+start)\s+date|date\s+of\s+commencement/i) ?? '')[0]?.date;
  const renewal = pd[1]?.date ?? allDates(after(t, /(?:policy\s+)?(?:end|expiry|maturity)\s+date|renewal\s+date|next\s+(?:premium\s+)?due\s+date|due\s+date|valid\s+(?:till|until|upto)/i) ?? '')[0]?.date;
  const insured = after(t, /(?:name\s+of\s+(?:the\s+)?(?:insured|proposer|life\s+assured)|insured\s+(?:person|name)|proposer\s+name|policy\s*holder(?:'s)?\s+name)/i)?.replace(/[^A-Za-z .,']/g, ' ').replace(/\s+/g, ' ').trim();
  const nominee = after(t, /nominee(?:\s+name)?/i)?.replace(/[^A-Za-z .,'()]/g, ' ').replace(/\s+/g, ' ').trim();
  const frequency: Policy['frequency'] | undefined = /single\s+premium/i.test(t) ? 'single' : /monthly\s+(?:mode|premium)|mode\s*[:\-]?\s*monthly/i.test(t) ? 'monthly' : /quarterly/i.test(t) ? 'quarterly' : /half[\s-]yearly/i.test(t) ? 'half-yearly' : prem ? 'yearly' : undefined;
  const helpline = t.match(/(?:toll[\s-]?free|helpline|claims?)[^\n]{0,30}?((?:\+?\d[\d\s-]{8,14}\d))/i)?.[1]?.replace(/\s+/g, ' ');
  return {
    kind, insurer, policyNo, insured: insured && insured.length > 2 && insured.length < 60 ? insured : undefined,
    sumInsured: sum?.amount, premium: prem?.amount, currency: prem?.currency ?? sum?.currency, frequency, start, renewal,
    nominee: nominee && nominee.length > 2 && nominee.length < 60 ? nominee : undefined, agent: helpline
  };
}
