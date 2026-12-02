// Read the statement-password rule that banks print in the email itself, e.g.
//   "first four letters of your name (in uppercase) and your date of birth in DDMMYY format"
//   "If your name is ALI AKBAR and your date of birth is 14/05/1999, your password will be ALIA140599"
// Worked examples are used first (they are unambiguous); the wording is the fallback.

import type { IdentityProfile } from '../types';

export interface PasswordRule { parts: Part[]; describe: string; needs: ('name' | 'dob' | 'pan' | 'mobile' | 'card')[] }
type Part =
  | { k: 'name'; n: number; src: 'compact' | 'first' | 'last'; case: 'upper' | 'lower' | 'asis' }
  | { k: 'dob'; fmt: string }
  | { k: 'pan'; n?: number; case: 'upper' | 'lower' }
  | { k: 'last4'; of: 'mobile' | 'card' };

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const DATE_FMTS = ['DDMMYYYY', 'DDMMYY', 'DDMM', 'MMYYYY', 'MMYY', 'YYYY', 'YYYYMMDD', 'MMDDYYYY', 'DDMMMYYYY', 'DDMMM', 'YY'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatDob(dob: string, fmt: string): string {
  const [y, m, d] = dob.split('-');
  return fmt.replace('YYYY', y).replace('YY', y.slice(2)).replace('MMM', MON[+m - 1]).replace('MM', m).replace('DD', d);
}

const nameSrc = (full: string, src: 'compact' | 'first' | 'last') => {
  const words = full.replace(/[^A-Za-z ]/g, '').trim().split(/\s+/).filter(Boolean);
  return src === 'first' ? words[0] ?? '' : src === 'last' ? words[words.length - 1] ?? '' : words.join('');
};
const applyCase = (s: string, c: 'upper' | 'lower' | 'asis') => (c === 'upper' ? s.toUpperCase() : c === 'lower' ? s.toLowerCase() : s);

export function applyRule(rule: PasswordRule, id: IdentityProfile): string | undefined {
  let out = '';
  for (const p of rule.parts) {
    if (p.k === 'name') { const s = nameSrc(id.fullName ?? '', p.src); if (s.length < Math.min(p.n, 3)) return undefined; out += applyCase(s.slice(0, p.n), p.case); }
    else if (p.k === 'dob') { if (!id.dob) return undefined; out += formatDob(id.dob, p.fmt); }
    else if (p.k === 'pan') { if (!id.pan) return undefined; out += applyCase(p.n ? id.pan.slice(0, p.n) : id.pan, p.case); }
    else if (p.k === 'last4') { const v = p.of === 'mobile' ? id.mobileLast4 : id.cardLast4s?.[0]; if (!v) return undefined; out += v; }
  }
  return out || undefined;
}

/** Learn the exact rule from a worked example in the email. */
function fromExamples(text: string): PasswordRule | undefined {
  const re = /name\s+is\s+([A-Z][A-Za-z .]{1,40}?)\s+and\s+(?:your\s+)?(?:date\s+of\s+birth|dob|birth\s*date)\s+is\s+(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})[^A-Za-z0-9]{0,20}(?:your\s+)?password\s+(?:will\s+be|would\s+be|is)\s*:?\s*([A-Za-z0-9@#_-]{4,24})/gi;
  for (const m of text.matchAll(re)) {
    const name = m[1].trim(); const yyyy = m[4].length === 2 ? `20${m[4]}` : m[4];
    const dob = `${yyyy}-${m[3].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    const pw = m[5];
    for (const src of ['compact', 'first', 'last'] as const) for (const n of [4, 3, 5, 6, 2]) for (const cs of ['upper', 'lower', 'asis'] as const) for (const fmt of DATE_FMTS) {
      const nm = applyCase(nameSrc(name, src).slice(0, n), cs);
      if (!nm) continue;
      for (const [a, b] of [[nm, formatDob(dob, fmt)], [formatDob(dob, fmt), nm]]) {
        if (a + b === pw) {
          const nameFirst = a === nm;
          const np: Part = { k: 'name', n, src, case: cs }; const dp: Part = { k: 'dob', fmt };
          return { parts: nameFirst ? [np, dp] : [dp, np], describe: `${nameFirst ? `first ${n} letters of your name${cs === 'upper' ? ' (capitals)' : cs === 'lower' ? ' (small letters)' : ''} + date of birth as ${fmt}` : `date of birth as ${fmt} + first ${n} letters of your name`}`, needs: ['name', 'dob'] };
        }
      }
    }
  }
  return undefined;
}

/** Fallback: understand the wording. */
function fromWording(text: string): PasswordRule | undefined {
  const t = text.replace(/\s+/g, ' ');
  const at = t.search(/password/i);
  if (at < 0) return undefined;
  // The rule can sit in the sentences around the word "password" (before or after it).
  const scope = t.slice(Math.max(0, at - 300), at + 500);
  const found: { at: number; part: Part; d: string; need: PasswordRule['needs'][number] }[] = [];
  const nm = scope.match(/first\s+(\w+)\s+(?:letters|characters|alphabets)\s+of\s+(?:your|the)\s+(first\s+|last\s+|sur)?name/i);
  if (nm) {
    const n = NUM[nm[1].toLowerCase()] ?? (Number(nm[1]) || 4);
    const upper = /upper\s*case|capital/i.test(scope), lower = /lower\s*case|small/i.test(scope);
    const src = /last|sur/i.test(nm[2] ?? '') ? 'last' : /first/i.test(nm[2] ?? '') ? 'first' : 'compact';
    found.push({ at: nm.index!, part: { k: 'name', n, src, case: upper ? 'upper' : lower ? 'lower' : 'upper' }, d: `first ${n} letters of your name`, need: 'name' });
  }
  const dob = scope.match(/(?:date\s+of\s+birth|birth\s*date|dob)[^.]{0,40}?\b(DD\s*MM\s*YYYY|DD\s*MM\s*YY|DDMM|MMYYYY|YYYY|DD\s*MMM\s*YYYY|YYYYMMDD)\b/i)
    ?? scope.match(/\b(DD\s*MM\s*YYYY|DD\s*MM\s*YY|DDMM)\b[^.]{0,40}?(?:date\s+of\s+birth|birth|dob)/i);
  if (dob) found.push({ at: dob.index!, part: { k: 'dob', fmt: dob[1].replace(/\s/g, '').toUpperCase() }, d: `date of birth as ${dob[1].replace(/\s/g, '').toUpperCase()}`, need: 'dob' });
  else if (/year\s+of\s+birth/i.test(scope)) found.push({ at: scope.search(/year\s+of\s+birth/i), part: { k: 'dob', fmt: 'YYYY' }, d: 'year of birth', need: 'dob' });
  const pan = scope.match(/\bPAN\b/);
  if (pan) found.push({ at: pan.index!, part: { k: 'pan', case: /lower/i.test(scope) ? 'lower' : 'upper' }, d: 'PAN', need: 'pan' });
  const l4 = scope.match(/last\s+(?:4|four)\s+digits\s+of\s+(?:your\s+)?(registered\s+)?(mobile|phone|card)/i);
  if (l4) found.push({ at: l4.index!, part: { k: 'last4', of: /card/i.test(l4[2]) ? 'card' : 'mobile' }, d: `last 4 digits of your ${/card/i.test(l4[2]) ? 'card' : 'mobile'}`, need: /card/i.test(l4[2]) ? 'card' : 'mobile' });
  if (!found.length) return undefined;
  found.sort((a, b) => a.at - b.at);
  return { parts: found.map(f => f.part), describe: found.map(f => f.d).join(' + '), needs: found.map(f => f.need) };
}

export function readPasswordRule(text: string | undefined): PasswordRule | undefined {
  if (!text || !/password/i.test(text)) return undefined;
  return fromExamples(text) ?? fromWording(text);
}

/** Candidate passwords for a rule, with sensible variations (name source/case) to be forgiving. */
export function ruleCandidates(rule: PasswordRule | undefined, id: IdentityProfile): string[] {
  if (!rule) return [];
  const out = new Set<string>();
  const base = applyRule(rule, id);
  if (base) out.add(base);
  for (const src of ['compact', 'first', 'last'] as const) for (const cs of ['upper', 'lower'] as const) {
    const v = applyRule({ ...rule, parts: rule.parts.map(p => (p.k === 'name' ? { ...p, src, case: cs } : p)) }, id);
    if (v) out.add(v);
  }
  return [...out];
}
