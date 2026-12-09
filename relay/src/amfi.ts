// Previous NAV per scheme, so phones can show a true one-day change for funds.

/** "code;nav;date" per scheme, from the NAVAll text (date as given, e.g. 08-Dec-2026). */
function navLines(text: string): Map<string, [string, string]> {
  const m = new Map<string, [string, string]>();
  let iNav = 4, iDate = 5;
  for (const line of text.split(/\r?\n/)) {
    const p = line.split(';').map(x => x.trim());
    if (/^scheme code/i.test(p[0] ?? '')) { iNav = p.findIndex(h => /net asset value/i.test(h)); iDate = p.findIndex(h => /^date$/i.test(h)); continue; }
    if (/^\d+$/.test(p[0] ?? '') && Number(p[iNav]) > 0 && p[iDate]) m.set(p[0], [p[iNav], p[iDate]]);
  }
  return m;
}
const dayNum = (s: string) => { const t = Date.parse(s.replace(/-/g, ' ')); return Number.isFinite(t) ? t : 0; };
/** Each scheme's NAV just before its latest one: from the old file when the date moved on, else the earlier record. */
export function rollPrev(oldText: string, newText: string, prevText: string): string {
  const oldM = navLines(oldText), newM = navLines(newText);
  const prevM = new Map(prevText.split('\n').filter(Boolean).map(l => { const [c, n, d] = l.split(';'); return [c, [n, d] as [string, string]]; }));
  const out: string[] = [];
  for (const [code, [, date]] of newM) {
    const o = oldM.get(code), p = prevM.get(code);
    if (o && dayNum(o[1]) < dayNum(date)) out.push(`${code};${o[0]};${o[1]}`);
    else if (p && dayNum(p[1]) < dayNum(date)) out.push(`${code};${p[0]};${p[1]}`);
  }
  return out.join('\n');
}

