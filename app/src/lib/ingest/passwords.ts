// Statement PDF password candidates. Indian issuers use derivable document-open passwords
// (not account credentials). Generated locally from the identity profile; never transmitted.

import type { IdentityProfile } from '../types';

export function passwordCandidates(p: IdentityProfile, learned?: string[]): { pattern: string; value: string }[] {
  const out: { pattern: string; value: string }[] = [];
  const add = (pattern: string, value: string | undefined) => {
    if (value && !out.some(o => o.value === value)) out.push({ pattern, value });
  };
  const pan = p.pan?.toUpperCase().trim();
  const name = (p.fullName ?? '').replace(/[^A-Za-z ]/g, '').trim();
  const first = name.split(/\s+/)[0] ?? '';
  const [y, m, d] = (p.dob ?? '').split('-');
  const ddmm = d && m ? d + m : undefined;
  const ddmmyyyy = d && m && y ? d + m + y : undefined;
  const ddmmyy = d && m && y ? d + m + y.slice(2) : undefined;
  const yyyy = y;

  // Learned patterns first.
  for (const l of learned ?? []) add(l, materialise(l, p));

  add('PAN', pan);
  add('pan', pan?.toLowerCase());
  add('PAN+DDMMYYYY', pan && ddmmyyyy ? pan + ddmmyyyy : undefined);
  add('pan+DDMMYYYY', pan && ddmmyyyy ? pan.toLowerCase() + ddmmyyyy : undefined);
  add('DDMMYYYY', ddmmyyyy);
  add('DDMMYY', ddmmyy);
  add('name4+DDMM', first.length >= 4 && ddmm ? first.slice(0, 4).toUpperCase() + ddmm : undefined);
  add('name4lower+DDMM', first.length >= 4 && ddmm ? first.slice(0, 4).toLowerCase() + ddmm : undefined);
  add('name4+YYYY', first.length >= 4 && yyyy ? first.slice(0, 4).toUpperCase() + yyyy : undefined);
  add('name4lower+YYYY', first.length >= 4 && yyyy ? first.slice(0, 4).toLowerCase() + yyyy : undefined);
  add('name4+DDMMYY', first.length >= 4 && ddmmyy ? first.slice(0, 4).toUpperCase() + ddmmyy : undefined);
  add('pan5lower+DDMMYYYY', pan && ddmmyyyy ? pan.slice(0, 5).toLowerCase() + ddmmyyyy : undefined);
  const mob4 = [...new Set([p.mobileLast4, ...(p.mobiles ?? []).map(m => m.replace(/\D/g, '').slice(-4))].filter((x): x is string => !!x && x.length === 4))];
  for (const m4 of mob4) {
    add('mobile4', m4);
    add('name4+mobile4', first.length >= 4 ? first.slice(0, 4).toUpperCase() + m4 : undefined);
    add('DDMM+mobile4', ddmm ? ddmm + m4 : undefined);
  }
  for (const m of p.mobiles ?? []) { const d = m.replace(/\D/g, ''); if (d.length >= 10) add('mobile10', d.slice(-10)); }
  for (const c of p.cardLast4s ?? []) {
    add('name4+card4', first.length >= 4 ? first.slice(0, 4).toUpperCase() + c : undefined);
    add('DDMM+card4', ddmm ? ddmm + c : undefined);
    add('card4+DDMM', ddmm ? c + ddmm : undefined);
  }
  for (const id of p.customerIds ?? []) add('customerId', id);
  return out;
}

/** Turn a pattern name back into its value for the current profile. */
export function materialise(pattern: string, p: IdentityProfile): string | undefined {
  return passwordCandidates(p).find(c => c.pattern === pattern)?.value;
}
