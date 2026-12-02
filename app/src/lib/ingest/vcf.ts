// vCard (.vcf) reader for birthdays & anniversaries exported from Google Contacts,
// Samsung Contacts or iPhone Contacts.

export interface VcfContact { name: string; birthday?: string; anniversary?: string; phone?: string }

/** vCard dates: 19620405, 1962-04-05, --0405, --04-05 → YYYY-MM-DD or --MM-DD */
export function vcfDate(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim().replace(/T.*$/, '');
  let m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^--(\d{2})-?(\d{2})$/);
  if (m) return `--${m[1]}-${m[2]}`;
  return undefined;
}

export function parseVcf(text: string): VcfContact[] {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const out: VcfContact[] = [];
  for (const card of unfolded.split(/BEGIN:VCARD/i).slice(1)) {
    const body = card.split(/END:VCARD/i)[0];
    const lines = body.split('\n').filter(Boolean);
    const get = (key: RegExp) => lines.find(l => key.test(l.split(':')[0]))?.split(':').slice(1).join(':').trim();
    const fn = get(/^(item\d+\.)?FN$/i) ?? get(/^N$/i)?.split(';').filter(Boolean).reverse().join(' ');
    if (!fn) continue;
    const phone = get(/^(item\d+\.)?TEL(;|$)/i)?.replace(/[^\d+]/g, '');
    const birthday = vcfDate(get(/^(item\d+\.)?BDAY(;|$)/i));
    let anniversary = vcfDate(get(/^(item\d+\.)?(X-)?ANNIVERSARY(;|$)/i));
    if (!anniversary) {
      // Apple / Google: itemN.X-ABDATE + itemN.X-ABLabel:_$!<Anniversary>!$_
      for (const l of lines) {
        const m = l.match(/^(item\d+)\.X-ABLabel:(.*)$/i);
        if (m && /anniversary/i.test(m[2])) anniversary = vcfDate(get(new RegExp(`^${m[1]}\\.X-ABDATE`, 'i')));
      }
    }
    if (birthday || anniversary) out.push({ name: fn.replace(/\\,/g, ',').trim(), birthday, anniversary, phone });
  }
  return out;
}
