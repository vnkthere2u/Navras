// Reads the key fields of an identity document from text (PDF text or on-phone OCR of a photo):
// ID number, full name, valid from / valid to, and a guess of the type. Everything is editable.

import { allDates } from './extract';

export interface IdFields { type?: string; number?: string; name?: string; validFrom?: string; validTo?: string }

const TYPES: [RegExp, string][] = [
  [/\bpassport\b|^P<[A-Z<]{3}/im, 'Passport'],
  [/emirates\s*id|resident\s+identity\s+card|federal\s+authority\s+for\s+identity|\b784-?\d{4}-?\d{7}-?\d\b/i, 'Emirates ID'],
  [/aadhaar|unique\s+identification\s+authority|आधार/i, 'Aadhaar'],
  [/permanent\s+account\s+number|income\s+tax\s+department/i, 'PAN'],
  [/driving\s+licen[cs]e|\bDL\s*no\b/i, 'Driving licence'],
  [/election\s+commission|elector|voter/i, 'Voter ID'],
  [/\bvisa\b|entry\s+permit/i, 'Visa'],
  [/residence\s+permit|residency/i, 'Residence permit']
];

const NUMBERS: [RegExp, string?][] = [
  [/\b(784-?\d{4}-?\d{7}-?\d)\b/, 'Emirates ID'],
  [/\b(\d{4} \d{4} \d{4})\b/, 'Aadhaar'],
  [/\b([A-Z]{5}\d{4}[A-Z])\b/, 'PAN'],
  [/\b([A-Z]{2}\d{2}[\s-]?\d{4}\d{7})\b/, 'Driving licence'],
  [/\b([A-Z]{3}\d{7})\b/, 'Voter ID'],
  [/\b([A-Z]\d{7})\b/, 'Passport']
];

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

/** Passport machine-readable zone (two 44-character lines). */
function mrz(t: string): IdFields | undefined {
  const lines = t.split(/\r?\n/).map(l => l.replace(/\s/g, '').replace(/[«‹]/g, '<').toUpperCase()).filter(l => /^[A-Z0-9<]{40,46}$/.test(l));
  const i = lines.findIndex(l => /^P[A-Z<]/.test(l));
  if (i < 0 || !lines[i + 1]) return undefined;
  const l1 = lines[i], l2 = lines[i + 1];
  const [sur, given] = l1.slice(5).split('<<');
  const yy = (s: string, future: boolean) => { const y = +s.slice(0, 2); const full = future ? 2000 + y : (y > (new Date().getFullYear() % 100) ? 1900 + y : 2000 + y); return `${full}-${s.slice(2, 4)}-${s.slice(4, 6)}`; };
  return {
    type: 'Passport',
    number: l2.slice(0, 9).replace(/</g, ''),
    name: title(clean(`${(given ?? '').replace(/</g, ' ')} ${(sur ?? '').replace(/</g, ' ')}`)),
    validTo: /^\d{6}$/.test(l2.slice(21, 27)) ? yy(l2.slice(21, 27), true) : undefined
  };
}

function labeledDate(t: string, labels: RegExp): string | undefined {
  for (const m of t.matchAll(new RegExp(labels.source, 'gi'))) {
    const d = allDates(t.slice(m.index! + m[0].length, m.index! + m[0].length + 60))[0];
    if (d) return d.date;
  }
  return undefined;
}

export function readIdFields(text: string): IdFields {
  const t = text.slice(0, 8000);
  const out: IdFields = { ...mrz(t) };
  out.type ??= TYPES.find(([re]) => re.test(t))?.[1];
  if (!out.number) {
    const lab = t.match(/(?:passport|document|card|id|identity|licen[cs]e|permit|aadhaar|account)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9 \-/]{4,22}[A-Z0-9])/i)?.[1];
    const typed = out.type ? NUMBERS.find(([, k]) => k === out.type) : undefined;
    out.number = (typed && t.match(typed[0])?.[1]) ?? lab?.trim() ?? NUMBERS.map(([re]) => t.match(re)?.[1]).find(Boolean);
  }
  out.validFrom = labeledDate(t, /(?:date\s+of\s+issue|issue\s+date|issued\s+(?:on|date)|issuing\s+date|valid\s+from|date\s+of\s+issuance)\s*[:\-]?/);
  out.validTo ??= labeledDate(t, /(?:date\s+of\s+expiry|expiry\s+date|expiry|expires\s+on|valid\s+(?:until|till|upto|up\s+to|thru|through)|validity)\s*[:\-]?/);
  if (!out.name) {
    const given = t.match(/(?:[Gg]iven\s+[Nn]ames?)\s*[:\-]?\s*\n?\s*([A-Z][A-Za-z .'-]{1,40})/)?.[1];
    const sur = t.match(/(?:[Ss]urname)\s*[:\-]?\s*\n?\s*([A-Z][A-Za-z .'-]{1,40})/)?.[1];
    const full = t.match(/(?:[Ff]ull\s+[Nn]ame|\b[Nn]ame|\bNAME)\s*[:\-]?\s*\n?\s*([A-Z][A-Za-z .'-]{2,50})/m)?.[1];
    const n = given && sur ? `${given} ${sur}` : full;
    if (n && !/^(of|and|the)\b/i.test(n)) out.name = title(clean(n.split(/\s{2,}|\n/)[0]));
  }
  // No labelled expiry: the latest future date is usually the expiry.
  if (!out.validTo) {
    const today = new Date().toISOString().slice(0, 10);
    const fut = allDates(t).map(d => d.date).filter(d => d > today).sort();
    out.validTo = fut[fut.length - 1];
  }
  return out;
}
