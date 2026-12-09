// Turns what someone says into the plain instruction text parseQuick reads, applying the
// corrections people make while speaking:
//   "remind me to call mom tomorrow at 5 pm, no, make it 6"     → time becomes 6 pm
//   "pay rent 25000 on 5th every month, sorry 27000"             → amount becomes 27000
//   "doctor appointment on friday, actually saturday at 11 am"   → date and time replaced
//   "call mom at 6, not mom but dad"                             → "mom" replaced by "dad"
//   "… next item …" / "… new line …"                             → a second item
//   "scratch that" drops the item being spoken; "start over" clears everything.
// Everything runs on the phone.

import { quickDate, quickTime } from './quick';

const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const WD = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)day';
const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const ORD_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
  fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30
};
const ORD_UNITS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
const sfx = (n: number) => (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
const numStr = (n: number) => String(Math.round(n * 100) / 100);

const SMALL: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE: Record<string, number> = { hundred: 100, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7 };
const NUM_WORD = new RegExp(String.raw`\b(?:(?:${[...Object.keys(SMALL), ...Object.keys(TENS), ...Object.keys(SCALE), 'a', 'and'].join('|')})\b[\s-]*)+`, 'gi');
/** "twenty five thousand" → 25000, "two thousand five hundred" → 2500, "one lakh fifty thousand" → 150000.
 *  Words without a tens or scale word ("one thing", "ten", "two three") stay as they are. */
export function spokenNumbers(s: string): string {
  return s.replace(NUM_WORD, (run: string, at: number, all: string) => {
    // "25 thousand" is handled with the digits ("25" × 1000), not as a word number.
    if (/\d[\d.,]*\s*$/.test(all.slice(0, at)) && SCALE[run.trim().split(/[\s-]+/)[0].toLowerCase()]) return run;
    const words = run.toLowerCase().trim().split(/[\s-]+/).filter(Boolean);
    // Leading/trailing "and"/"a" belong to the sentence, except "a hundred", "a thousand".
    const keepHead: string[] = [], keepTail: string[] = [];
    const orig = run.trim().split(/[\s-]+/);
    while (words.length && (words[0] === 'and' || (words[0] === 'a' && !SCALE[words[1]]))) { words.shift(); keepHead.push(orig.shift()!); }
    while (words.length && (words[words.length - 1] === 'and' || words[words.length - 1] === 'a')) { words.pop(); keepTail.unshift(orig.pop()!); }
    if (!words.some(w => TENS[w] != null || SCALE[w] != null)) return run;
    let total = 0, cur = 0;
    for (const w of words) {
      if (w === 'and') continue;
      if (w === 'a') cur = cur || 1;
      else if (SMALL[w] != null) cur += SMALL[w];
      else if (TENS[w] != null) cur += TENS[w];
      else if (w === 'hundred') cur = (cur || 1) * 100;
      else if (SCALE[w]) { total += (cur || 1) * SCALE[w]; cur = 0; }
    }
    const lead = run.match(/^\s*/)![0], tail = /\s$/.test(run) ? ' ' : '';
    return lead + [...keepHead, String(total + cur), ...keepTail].join(' ') + tail;
  });
}

/** What speech engines write, in the forms the instruction reader knows. */
export function normalizeSpeech(raw: string): string {
  let s = ' ' + raw.replace(/[‘’]/g, "'").replace(/\s+/g, ' ') + ' ';
  // Common mishearings in instructions.
  s = s.replace(/\bremind me (?:too|two|2)\b/gi, 'remind me to').replace(/\bto morrow\b/gi, 'tomorrow').replace(/\b(\d{1,2})\s+([ap])\s?m\b/gi, '$1 $2m');
  s = s.replace(/^\s*(?:hey |ok |okay )?(?:tell )?navras[,.]?\s+/i, ' ');
  // Times: "6 p.m.", "6 P.M", "6 o'clock", "half past six", "quarter past 5", "six thirty pm".
  s = s.replace(/\b([ap])\.\s?m\.?(?=[\s,;!?]|$)/gi, (_, x) => x.toLowerCase() + 'm');
  s = s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s*(?:am|pm|o'?\s?clock|thirty|fifteen|forty[\s-]five)\b)/gi, w => String(NUM_WORDS[w.toLowerCase()]));
  s = s.replace(/\bhalf past (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_, h) => `${NUM_WORDS[h.toLowerCase()] ?? h}:30`);
  s = s.replace(/\bquarter past (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_, h) => `${NUM_WORDS[h.toLowerCase()] ?? h}:15`);
  s = s.replace(/\bquarter to (\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (_, h) => { const n = ((+(NUM_WORDS[h.toLowerCase()] ?? h) + 10) % 12) + 1; return `${n}:45`; });
  s = s.replace(/\b(\d{1,2}) (thirty|fifteen|forty[\s-]five)(?=\s*(?:am|pm)\b)/gi, (_, h, m) => `${h}:${/thirty/i.test(m) ? '30' : /fifteen/i.test(m) ? '15' : '45'}`);
  s = s.replace(/\b(\d{1,2})\s*o'?\s?clock\b/gi, '$1');
  s = s.replace(/\b(\d{1,2})\s([0-5]\d)(?=\s*(?:am|pm)\b)/gi, '$1:$2');
  s = s.replace(/\b(\d{1,2})\s?([ap]m)\b/gi, (_, h, x) => `${h} ${x.toLowerCase()}`);
  // Ordinals: "fifteenth", "twenty first", "the 5th of every month".
  s = s.replace(/\b(twenty|thirty)[\s-](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/gi, (_, t, u) => { const n = (/twenty/i.test(t) ? 20 : 30) + ORD_UNITS[u.toLowerCase()]; return n + sfx(n); });
  s = s.replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth)\b(?=\s+(?:of\b|' + MON + ')|\s*$|[\s,.]+(?:every|each|at|by|before|and)\b)/gi, w => { const n = ORD_WORDS[w.toLowerCase()]; return n + sfx(n); });
  s = s.replace(new RegExp(`\\b(on|by|before|due|from|till|until|the)\\s+(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth)\\b`, 'gi'), (_, p, w) => { const n = ORD_WORDS[w.toLowerCase()]; return `${p} ${n}${sfx(n)}`; });
  s = ' ' + spokenNumbers(s) + ' ';
  // "18,500" / "1,50,000" → plain digits (speech engines group thousands).
  s = s.replace(/\b\d{1,3}(?:,\d{2,3})+\b/g, n => n.replace(/,/g, ''));
  // "on the 5th" → "on 5th".
  s = s.replace(/\b(on|by|before|due|from|till|until|every)\s+the\s+(\d{1,2}(?:st|nd|rd|th))\b/gi, '$1 $2');
  // Money: "25 thousand", "1.5 lakh", "2 crore", "rupees 500", "500 rupees", "Rs 500".
  s = s.replace(/\b(\d+(?:\.\d+)?)\s*(thousand|k|lakhs?|lacs?|crores?|cr)\b/gi, (_, n, u) => { const x = /^k$|thousand/i.test(u) ? 1e3 : /^l/i.test(u) ? 1e5 : 1e7; return numStr(+n * x); });
  s = s.replace(/\brupees?\s+(\d[\d,]*(?:\.\d+)?)/gi, '₹$1');
  s = s.replace(/(\d[\d,]*(?:\.\d+)?)\s*rupees?\b/gi, '₹$1');
  s = s.replace(/\bRs\.?\s*(?=\d)/g, '₹');
  // Spoken "dot com" etc. are left alone; sentence periods become breaks for correction markers.
  return s.replace(/\s+/g, ' ').trim();
}

// Separators that start another item.
const NEXT_ITEM = /[,.]?\s*\b(?:new line|next line|next item|next one|next reminder|next bill|next note|another one|add another(?: one)?|also add|and also add)\b[,.:]?\s*/gi;
// "scratch that": drop the item being spoken; "start over": drop everything.
const CLEAR_ALL = /\b(?:start over|start again|clear (?:all|everything)|delete (?:all|everything)|erase (?:all|everything))\b[,.!]?/i;
const SCRATCH = /\b(?:scratch that|delete that|cancel that|remove that|forget (?:that|it)|ignore that)\b[,.!]?/i;
// A correction begins here; what follows replaces the matching parts of what came before.
const SLOT_AHEAD = String.raw`(?=\d|₹|at\s|on\s|by\s|the\s+\d|tomorrow|today|tonight|day after|next\s|this\s|in\s+\d|every\s|daily|weekly|monthly|just once|only once|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)day|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s)`;
const MARKERS = [
  String.raw`no+[,.!]+\s*`,                                   // "no, …"
  String.raw`no+[,.]?\s+wait[,.!]?\s*`,                       // "no wait …"
  String.raw`no+\s+` + SLOT_AHEAD,                            // "… 20 December no 22 December"
  String.raw`no+\s+(?:no+\s+)?(?=wait|sorry|make|change|it'?s|it should|not|actually|i mean|rather)`,
  String.raw`oops[,.]?\s*`, String.raw`wait[,.]\s*`, String.raw`sorry[,.]?\s*`, String.raw`actually[,.]?\s+`,
  String.raw`i mean[,.]?\s+`, String.raw`i meant[,.]?\s+`, String.raw`rather[,.]?\s+`, String.raw`correction[,.:]?\s*`, String.raw`instead[,.]?\s+`
];
const CORRECT = new RegExp(String.raw`(?:^|[\s,.;!?])(?:` + MARKERS.join('|') + String.raw`)+(?:(?:make (?:it|that|the \w+)|change (?:it|that|the \w+)(?: to)?|it'?s|it should be|should be|let'?s say|say)\s+)?(?:to\s+)?`, 'i');
// ", not mom but dad" / ", not mom, dad": a correction with no other marker.
const NOT_BUT = /[,.;]\s*(?=not\s+\S[^,]*?(?:,\s*|\s+but\s+)\S)/i;
// "make it 6" with no preceding "no": also a correction.
const BARE_CHANGE = /(?:^|[\s,.;!?])(?:make (?:it|that|the (?:time|date|amount|day))|change (?:it|that|the (?:time|date|amount|day))(?: to)?|move it to|shift it to)\s+(?:to\s+)?/i;

const TIME_SPAN = new RegExp(
  String.raw`\b(?:at\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)\b|\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\b|\bat\s+\d{1,2}\b(?!\s*(?:st|nd|rd|th|[/.:-]\d|\s*` + MON + String.raw`))|\b(?:in the\s+)?(?:morning|evening|afternoon)\b`, 'gi');
const PREP = String.raw`(?:(?:due\s+)?(?:on|by|before)\s+|due\s+)?`;
const B = String.raw`\b` + PREP;
const DATE_SPAN = new RegExp([
  B + String.raw`(?:day after tomorrow|tomorrow|tmrw|today|tonight|kal|aaj)\b`,
  B + String.raw`(?:next |this |coming )?` + WD + String.raw`\b`,
  String.raw`\bin \d{1,3} (?:days?|weeks?|months?)\b`,
  B + String.raw`(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?` + MON + String.raw`(?:\s+\d{4})?\b`,
  B + MON + String.raw`\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b`,
  B + String.raw`\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b`,
  B + String.raw`(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b(?:\s+of(?=\s+(?:every|each)))?`
].join('|'), 'gi');
const AMOUNT_SPAN = /(?:₹|\b(?:inr|aed|usd)\s?|\$)\s?\d[\d,]*(?:\.\d+)?\b|(?<![\d,.:])\b\d[\d,]*(?:\.\d+)?\s?(?:inr|aed|usd|dollars?|dirhams?)\b|(?<![\d,.:])\b(?:\d{1,3}(?:,\d{2,3})+|\d{2,7})(?:\.\d{1,2})?\b(?!\s*(?:am|pm|st|nd|rd|th|:|[/.-]\d))/gi;
const REPEAT_SPAN = /\b(?:every\s+(?:day|morning|night|week|weekend|month|quarter|year|\d+\s+months|(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*day)|each\s+month|daily|weekly|monthly|quarterly|yearly|annually|half[\s-]?yearly)\b/gi;
const NO_REPEAT = /\b(?:just once|only once|one time|once only|not every (?:month|week|day|year)|no repeat|don'?t repeat)\b/i;
const FILLER = /^(?:and|then|so|okay|ok|um+|uh+|hmm+|please|yes|yeah)\b[,.]?\s*/i;

const has = (re: RegExp, s: string) => { re.lastIndex = 0; const r = re.test(s); re.lastIndex = 0; return r; };
const drop = (re: RegExp, s: string) => s.replace(re, ' ').replace(/\s+/g, ' ').trim();
const amountIn = (s: string) => { AMOUNT_SPAN.lastIndex = 0; const m = s.match(AMOUNT_SPAN); return m?.[0]; };
const timeIn = (s: string) => quickTime(s);
const dateIn = (s: string, now: Date) => { DATE_SPAN.lastIndex = 0; return DATE_SPAN.test(s) ? quickDate(s, now) : undefined; };

export interface SpokenChange { what: 'time' | 'date' | 'amount' | 'repeat' | 'words' | 'item'; to: string }
export interface Spoken { text: string; changes: SpokenChange[] }

/** Applies one spoken correction to the item spoken so far. */
function applyCorrection(base: string, fix: string, now: Date, changes: SpokenChange[]): string {
  let f = fix.replace(FILLER, '').replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '');
  if (!f) return base;
  // "not mom but dad", "not mom, dad", "dad not mom", "dad instead of mom"
  const swap = f.match(/^not\s+(.+?)(?:,?\s+but\s+|,\s*)(.+)$/i) ?? (() => { const m = f.match(/^(.+?)\s+(?:not|instead of)\s+(.+)$/i); return m ? [m[0], m[2], m[1]] as unknown as RegExpMatchArray : null; })();
  if (swap) {
    const clean = (x: string) => x.trim().replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');
    const from = clean(swap[1]), to = clean(swap[2]);
    const at = base.toLowerCase().lastIndexOf(from.toLowerCase());
    if (at >= 0) { changes.push({ what: 'words', to }); return base.slice(0, at) + to + base.slice(at + from.length); }
    f = to;
  }
  let out = base, used = false;
  // A bare number after "make it" / "no": a time if the item has a time and the number is a clock hour, else an amount.
  const bare = f.match(/^(?:at\s+)?(\d{1,2}(?::\d{2})?|\d[\d,]*(?:\.\d+)?)$/i);
  if (bare) {
    const n = bare[1];
    const hasTime = !!timeIn(base), hasAmt = !!amountIn(base);
    if (hasTime && (/:/.test(n) || +n <= 12) && !(hasAmt && +n > 24)) {
      const keepPm = /\bpm\b/i.test(base.match(TIME_SPAN)?.[0] ?? '') ? ' pm' : /\bam\b/i.test(base.match(TIME_SPAN)?.[0] ?? '') ? ' am' : '';
      f = `at ${n}${/:/.test(n) && !keepPm ? '' : keepPm}`;
    } else if (hasAmt || /\b(pay|bill|emi|rent|fee|fees|premium|due|recharge)\b/i.test(base)) f = `₹${n}`;
    else f = /^\d{1,2}$/.test(n) && +n <= 31 && dateIn(base, now) ? `on ${n}${sfx(+n)}` : `at ${n}`;
  }
  if (timeIn(f) && has(TIME_SPAN, f)) {
    out = drop(TIME_SPAN, out); const t = (f.match(TIME_SPAN) ?? []).join(' ');
    out += ' ' + (/^at\b/i.test(t) || /morning|evening|afternoon/i.test(t) ? t : 'at ' + t);
    changes.push({ what: 'time', to: t.replace(/^at\s+/i, '') }); used = true;
  }
  const fd = dateIn(f, now);
  if (fd) {
    const span = (f.match(DATE_SPAN) ?? []).join(' ');
    out = drop(DATE_SPAN, out);
    const prep = /^(?:on|by|before|due)\b/i.test(span) || /^(?:tomorrow|today|tonight|day after|kal|aaj|in \d|next|this|coming)/i.test(span) ? '' : /\b(?:by|before|renew|deadline|expires?)\b/i.test(base) ? 'by ' : 'on ';
    out += ' ' + prep + span;
    changes.push({ what: 'date', to: span.replace(/^(?:on|by|before|due)\s+/i, '') }); used = true;
  }
  const fa = amountIn(f.replace(TIME_SPAN, ' ').replace(DATE_SPAN, ' '));
  if (fa) { out = dropAmount(out) + ' ' + fa; changes.push({ what: 'amount', to: fa }); used = true; }
  if (has(REPEAT_SPAN, f)) { const r = (f.match(REPEAT_SPAN) ?? [])[0]!; out = drop(REPEAT_SPAN, out) + ' ' + r; changes.push({ what: 'repeat', to: r }); used = true; }
  else if (NO_REPEAT.test(f)) { out = drop(REPEAT_SPAN, out); changes.push({ what: 'repeat', to: 'once' }); used = true; }
  if (used) return out.replace(/\s+/g, ' ').trim();
  // Only words: they replace what the item is about, keeping its date, time, amount and repeat.
  const keep = [...(base.match(new RegExp(`${DATE_SPAN.source}|${TIME_SPAN.source}|${REPEAT_SPAN.source}`, 'gi')) ?? [])];
  const amt = amountIn(base.replace(TIME_SPAN, ' ').replace(DATE_SPAN, ' '));
  const lead = base.match(/^\s*(remind me(?: to)?|pay|note[:\s])/i)?.[1];
  const words = f.replace(/^(?:remind me(?: to)?\s+)/i, '');
  changes.push({ what: 'words', to: words });
  return [lead && !new RegExp('^' + lead, 'i').test(words) ? lead : '', words, amt && !amountIn(words) ? amt : '', ...keep].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/** Removes the amount without touching clock times or dates ("6:30", "15 Dec 2026"). */
function dropAmount(s: string): string {
  const saved: string[] = [];
  const keep = (m: string) => { saved.push(m); return ` \u0001${saved.length - 1}\u0001 `; };
  const masked = s.replace(TIME_SPAN, keep).replace(DATE_SPAN, keep);
  return drop(AMOUNT_SPAN, masked).replace(/\u0001(\d+)\u0001/g, (_, i) => saved[+i]).replace(/\s+/g, ' ').trim();
}

/** One spoken item (between "next item" separators), with corrections applied in order. */
function resolveItem(said: string, now: Date, changes: SpokenChange[]): string {
  // Split at correction markers.
  let rest = said, text = '', first = true;
  for (let guard = 0; guard < 20; guard++) {
    const m = [rest.match(CORRECT), rest.match(BARE_CHANGE), rest.match(NOT_BUT)].filter((x): x is RegExpMatchArray => !!x && x.index !== undefined).sort((x, y) => x.index! - y.index!)[0];
    if (!m || m.index === undefined) { text = first ? rest : applyCorrection(text, rest, now, changes); break; }
    const before = rest.slice(0, m.index), after = rest.slice(m.index + m[0].length);
    if (first) { text = before; first = false; }
    else text = applyCorrection(text, before, now, changes);
    // A marker right at the start (nothing spoken yet) is just a filler.
    if (!text.trim()) { text = ''; first = true; }
    rest = after;
  }
  return text.replace(FILLER, '').replace(/\s+([,.;:])/g, '$1').replace(/,+(?=\s*,)/g, '').replace(/[\s,;:]+$/g, '').replace(/^[\s,.;:]+/, '').replace(/\.\s*$/, '').replace(/\s+/g, ' ').trim();
}

/** Spoken words → instruction lines, with corrections applied and what changed. */
export function resolveSpoken(raw: string, now = new Date()): Spoken {
  const changes: SpokenChange[] = [];
  let s = normalizeSpeech(raw);
  // "start over" clears everything said before it.
  for (let m = s.match(CLEAR_ALL); m && m.index !== undefined; m = s.match(CLEAR_ALL)) { s = s.slice(m.index + m[0].length).trim(); changes.length = 0; changes.push({ what: 'item', to: 'cleared' }); }
  const items: string[] = [];
  for (const part of s.split(NEXT_ITEM)) {
    // "scratch that" drops the item it is in (or the previous one if said at the start).
    let p = part;
    for (let m = p.match(SCRATCH); m && m.index !== undefined; m = p.match(SCRATCH)) {
      const before = p.slice(0, m.index).trim();
      if (!before.replace(/[\s,.;:]/g, '') && items.length) items.pop();
      p = p.slice(m.index + m[0].length);
      changes.push({ what: 'item', to: 'removed' });
    }
    const line = resolveItem(p.trim(), now, changes);
    if (line.replace(/[\s,.;:!?]/g, '').length > 1) items.push(line);
  }
  return { text: items.join('\n'), changes };
}

/** "search for X", "find my X", "where is my X", "show me X" → the X to search. */
export function searchTerms(s: string): { query: string; explicit: boolean } {
  const m = s.trim().match(/^(?:search(?: for)?|find(?: me)?|look up|look for|show(?: me)?|where(?: is|'s| are)?|open)\s+(?:my\s+|the\s+|all(?: my)?\s+)?(.+?)[?.!\s]*$/i);
  return m ? { query: m[1], explicit: true } : { query: s.trim(), explicit: false };
}

/** "… save it" at the end saves; "… that's all" / "stop listening" stops listening. */
export function voiceCommand(raw: string): { said: string; command?: 'save' | 'stop' } {
  const save = raw.match(/[\s,.;!]*\b(?:(?:(?:ok(?:ay)?|that'?s (?:all|it)|done|and|now)[,.]?\s+)?(?:save (?:it|this|that|them|all|everything|now)|please save|save please)|(?:ok(?:ay)?|that'?s (?:all|it)|done)[,.]?\s+save)[\s.!]*$/i);
  if (save) return { said: raw.slice(0, save.index).trim(), command: 'save' };
  const stop = raw.match(/[\s,.;!]*\b(?:stop listening|that'?s all|that'?s it|i'?m done|over and out)[\s.!]*$/i);
  if (stop) return { said: raw.slice(0, stop.index).trim(), command: 'stop' };
  return { said: raw };
}
