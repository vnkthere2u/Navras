// Lists inside a note: checklist ("- [ ] milk", "- [x] bread"), bullets ("• item") and numbers
// ("1. item"). The note stays plain text, so it syncs, searches and shares as before.

export type ListKind = 'check' | 'bullet' | 'number';

export interface BodyLine { index: number; kind: ListKind | 'text'; text: string; checked?: boolean; n?: number; indent: string }

const CHECK = /^(\s*)[-*•]\s?\[( |x|X)\]\s?(.*)$/;
const BULLET = /^(\s*)[•\-*]\s+(.*)$/;
const NUMBER = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;

export function parseLine(line: string, index = 0): BodyLine {
  let m = line.match(CHECK);
  if (m) return { index, kind: 'check', indent: m[1], checked: m[2].toLowerCase() === 'x', text: m[3] };
  m = line.match(NUMBER);
  if (m) return { index, kind: 'number', indent: m[1], n: +m[2], text: m[3] };
  m = line.match(BULLET);
  if (m) return { index, kind: 'bullet', indent: m[1], text: m[2] };
  return { index, kind: 'text', indent: '', text: line };
}

export const parseBody = (body: string): BodyLine[] => (body ?? '').split('\n').map((l, i) => parseLine(l, i));

const prefix = (kind: ListKind, n = 1, checked = false) => (kind === 'check' ? `- [${checked ? 'x' : ' '}] ` : kind === 'bullet' ? '• ' : `${n}. `);

/** Done / total of the checklist items in a note (undefined when it has none). */
export function checklistProgress(body: string): { done: number; total: number } | undefined {
  const items = parseBody(body).filter(l => l.kind === 'check');
  return items.length ? { done: items.filter(l => l.checked).length, total: items.length } : undefined;
}

/** Tick or untick the checklist item on line `index`. */
export function toggleCheck(body: string, index: number): string {
  const lines = body.split('\n');
  const l = parseLine(lines[index] ?? '', index);
  if (l.kind !== 'check') return body;
  lines[index] = `${l.indent}${prefix('check', 1, !l.checked)}${l.text}`;
  return lines.join('\n');
}

/** A one-line summary for lists of notes: the text without list markers. */
export function bodyPreview(body: string): string {
  return parseBody(body).map(l => l.text.trim()).filter(Boolean).join(' · ');
}

/** Turn the lines the selection touches into a list of `kind` (or back to text if they already are). */
export function formatLines(text: string, selStart: number, selEnd: number, kind: ListKind): { text: string; selStart: number; selEnd: number } {
  const startLine = text.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const endNl = text.indexOf('\n', Math.max(selEnd, selStart) - (selEnd > selStart && text[selEnd - 1] === '\n' ? 1 : 0));
  const endLine = endNl < 0 ? text.length : endNl;
  const block = text.slice(startLine, endLine).split('\n');
  const parsed = block.map(l => parseLine(l));
  const all = parsed.every(p => p.kind === kind);
  let n = 0;
  const out = parsed.map(p => {
    if (all) return p.indent + p.text;                    // toggle off
    if (!p.text.trim() && block.length > 1) return p.indent + p.text;
    n++;
    return p.indent + prefix(kind, n, p.kind === 'check' && kind === 'check' ? p.checked : false) + p.text;
  }).join('\n');
  const next = text.slice(0, startLine) + out + text.slice(endLine);
  const delta = out.length - (endLine - startLine);
  return { text: next, selStart: selStart === selEnd ? Math.min(next.length, endLine + delta) : startLine, selEnd: Math.min(next.length, endLine + delta) };
}

/** After a newline was typed at `caret` (just after it): continue the list, or end it when the
 *  item left behind was empty. Returns undefined when the line wasn't a list item. */
export function continueList(text: string, caret: number): { text: string; caret: number } | undefined {
  if (text[caret - 1] !== '\n') return undefined;
  const prevStart = text.lastIndexOf('\n', caret - 2) + 1;
  const prevLine = text.slice(prevStart, caret - 1);
  const p = parseLine(prevLine);
  if (p.kind === 'text') return undefined;
  if (!p.text.trim()) {
    // Enter on an empty item ends the list: drop its marker and the new line.
    const t = text.slice(0, prevStart) + p.indent + text.slice(caret);
    return { text: t, caret: prevStart + p.indent.length };
  }
  const add = p.indent + prefix(p.kind, (p.n ?? 0) + 1);
  return { text: text.slice(0, caret) + add + text.slice(caret), caret: caret + add.length };
}
