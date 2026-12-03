// Reads the key fields of an identity document from text (PDF text or on-phone OCR of a photo):
// ID number, full name, valid from / valid to, and a guess of the type. Everything is editable.

import { allDates } from './extract';

export interface IdFields { type?: string; number?: string; name?: string; validFrom?: string; validTo?: string; extra?: { label: string; value: string }[] }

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

/** ICAO 9303 check digit (weights 7,3,1). */
function check(s: string): number {
  const val = (ch: string) => (ch === '<' ? 0 : /\d/.test(ch) ? +ch : ch.charCodeAt(0) - 55);
  return [...s].reduce((sum, ch, i) => sum + val(ch) * [7, 3, 1][i % 3], 0) % 10;
}
/** OCR mixes up O/0, I/1, S/5, B/8, Z/2, G/6: try up to two swaps until the check digit agrees,
 *  preferring results that look like a document number (letter first, digits after). */
function fixByCheck(field: string, digit: string, digitsOnly = false): string | undefined {
  if (!/\d/.test(digit)) return undefined;
  const want = +digit;
  if (check(field) === want) return field;
  const swaps: Record<string, string> = { O: '0', '0': 'O', I: '1', '1': 'I', L: '1', S: '5', '5': 'S', B: '8', '8': 'B', Z: '2', '2': 'Z', G: '6', '6': 'G', D: '0', Q: '0' };
  const chars = [...field];
  const pos = chars.map((c, i) => (swaps[c] && (!digitsOnly || /\d/.test(swaps[c])) ? i : -1)).filter(i => i >= 0);
  const cands: { s: string; cost: number }[] = [];
  const score = (t: string[], n: number) => n + (/[A-Z]/.test(field[0]) && /\d/.test(t[0]) ? 3 : 0) + t.slice(1).filter(c => /[A-Z]/.test(c) && swaps[c] && /\d/.test(swaps[c])).length;
  for (const i of pos) {
    const t = [...chars]; t[i] = swaps[t[i]];
    if (check(t.join('')) === want) cands.push({ s: t.join(''), cost: score(t, 1) });
    for (const j of pos) if (j > i) {
      const u = [...t]; u[j] = swaps[u[j]];
      if (check(u.join('')) === want) cands.push({ s: u.join(''), cost: score(u, 2) });
    }
  }
  return cands.sort((a, b) => a.cost - b.cost)[0]?.s;
}
const mrzDate = (s: string, future: boolean) => {
  if (!/^\d{6}$/.test(s)) return undefined;
  const y = +s.slice(0, 2);
  const full = future ? 2000 + y : (y > (new Date().getFullYear() % 100) ? 1900 + y : 2000 + y);
  return `${full}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
};

/** Passport machine-readable zone (two 44-character lines at the bottom of the photo page). */
function mrz(t: string): IdFields | undefined {
  const lines = t.split(/\r?\n/).map(l => l.replace(/\s/g, '').replace(/[«‹(\[{]/g, '<').toUpperCase()).filter(l => /^[A-Z0-9<]{38,46}$/.test(l));
  const i = lines.findIndex(l => /^P[A-Z<]/.test(l));
  if (i < 0 || !lines[i + 1]) return undefined;
  const l1 = lines[i].padEnd(44, '<'), l2 = lines[i + 1].padEnd(44, '<');
  const [sur, given] = l1.slice(5).split('<<');
  const fixDigits = (x: string) => x.replace(/O|D|Q/g, '0').replace(/I|L/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2').replace(/G/g, '6');
  const num = fixByCheck(l2.slice(0, 9), fixDigits(l2[9])) ?? l2.slice(0, 9);
  const dob = fixByCheck(fixDigits(l2.slice(13, 19)), fixDigits(l2[19]), true) ?? fixDigits(l2.slice(13, 19));
  const exp = fixByCheck(fixDigits(l2.slice(21, 27)), fixDigits(l2[27]), true) ?? fixDigits(l2.slice(21, 27));
  const sex = l2[20] === 'M' ? 'Male' : l2[20] === 'F' ? 'Female' : undefined;
  const extra: { label: string; value: string }[] = [];
  const dobIso = mrzDate(dob, false);
  if (dobIso) extra.push({ label: 'Date of birth', value: dobIso.split('-').reverse().join('/') });
  if (sex) extra.push({ label: 'Sex', value: sex });
  const nat = l2.slice(10, 13).replace(/</g, '');
  if (/^[A-Z]{3}$/.test(nat)) extra.push({ label: 'Nationality (code)', value: nat });
  return {
    type: 'Passport',
    number: num.replace(/</g, ''),
    name: title(clean(`${(given ?? '').replace(/</g, ' ')} ${(sur ?? '').replace(/</g, ' ')}`)),
    validTo: mrzDate(exp, true),
    extra
  };
}

// Other printed fields worth keeping (label → value on the same line or the next one).
const FIELDS: [RegExp, string][] = [
  [/date\s+of\s+birth|\bDOB\b|birth\s+date/i, 'Date of birth'],
  [/place\s+of\s+birth/i, 'Place of birth'],
  [/place\s+of\s+issue|issuing\s+(?:office|place)/i, 'Place of issue'],
  [/nationality/i, 'Nationality'],
  [/\bsex\b|gender/i, 'Sex'],
  [/father'?s?\s+name|name\s+of\s+father|legal\s+guardian/i, 'Father’s name'],
  [/mother'?s?\s+name|name\s+of\s+mother/i, 'Mother’s name'],
  [/spouse'?s?\s+name|name\s+of\s+spouse|husband/i, 'Spouse’s name'],
  [/\baddress\b/i, 'Address'],
  [/file\s+(?:no|number)/i, 'File number'],
  [/old\s+passport/i, 'Old passport'],
  [/blood\s+group/i, 'Blood group'],
  [/issuing\s+authority|issued\s+by/i, 'Issued by'],
  [/occupation|profession/i, 'Occupation'],
  [/employer/i, 'Employer'],
  [/card\s+(?:no|number)|document\s+(?:no|number)/i, 'Card / document no.'],
  [/\bvehicle\s+class|\bCOV\b/i, 'Vehicle class'],
  [/visa\s+type|type\s+of\s+visa|entry\s+type/i, 'Visa type']
];

function printedFields(t: string): { label: string; value: string }[] {
  const lines = t.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out: { label: string; value: string }[] = [];
  for (const [re, label] of FIELDS) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      let v = lines[i].slice(m.index! + m[0].length).replace(/^[\s/:\-.)]+/, '').replace(/^\(s\)\s*/, '');
      // Bilingual labels ("जन्म तिथि / Date of Birth"): value is on the next line.
      if (!v || v.length < 2 || FIELDS.some(([r]) => r.test(v))) v = lines[i + 1] ?? '';
      v = v.replace(/^[\s/:\-]+/, '').trim();
      if (!v || FIELDS.some(([r]) => r.test(v)) || v.length > 120) continue;
      // One printed line can hold several fields ("INDIAN   M   01/01/1990"): keep only this field's part.
      if (label === 'Nationality' || label === 'Sex' || label === 'Blood group') v = v.split(/\s+/)[0];
      if (label === 'Date of birth') v = v.match(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}/)?.[0] ?? v;
      out.push({ label, value: v });
      break;
    }
  }
  return out;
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
  const printed = printedFields(t);
  // MRZ values (checked) win; printed ones fill the rest.
  out.extra = [...(out.extra ?? []), ...printed.filter(p => !(out.extra ?? []).some(e => e.label === p.label))];
  if (out.extra.some(e => e.label === 'Nationality')) out.extra = out.extra.filter(e => e.label !== 'Nationality (code)');
  out.type ??= TYPES.find(([re]) => re.test(t))?.[1];
  if (!out.number) {
    const lab = t.match(/(?:passport|document|card|id|identity|licen[cs]e|permit|aadhaar|account)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9 \-/]{4,22}[A-Z0-9])/i)?.[1];
    const typed = out.type ? NUMBERS.find(([, k]) => k === out.type) : undefined;
    out.number = (typed && t.match(typed[0])?.[1]) ?? lab?.trim() ?? NUMBERS.map(([re]) => t.match(re)?.[1]).find(Boolean);
  }
  out.validFrom = labeledDate(t, /(?:date\s+of\s+issue|issue\s+date|issued\s+(?:on|date)|issuing\s+date|valid\s+from|date\s+of\s+issuance)\s*[:\-]?/);
  out.validTo ??= labeledDate(t, /(?:date\s+of\s+expiry|expiry\s+date|expiry|expires\s+on|valid\s+(?:until|till|upto|up\s+to|thru|through)|validity)\s*[:\-]?/);
  if (!out.name) {
    const given = t.match(/(?:[Gg]iven\s+[Nn]ames?(?:\(s\))?)\s*[:\-]?\s*\n?\s*([A-Z][A-Za-z .'-]{1,40})/)?.[1];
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
