import { describe, it, expect } from 'vitest';
import { parseBody, formatLines, continueList, toggleCheck, checklistProgress, bodyPreview } from '../src/lib/checklist';

describe('lists in notes', () => {
  it('reads checklist, bullets, numbers and text', () => {
    expect(parseBody('Groceries\n- [ ] milk\n- [x] bread\n• eggs\n1. call plumber').map(l => [l.kind, l.text, l.checked ?? null, l.n ?? null]))
      .toEqual([['text', 'Groceries', null, null], ['check', 'milk', false, null], ['check', 'bread', true, null], ['bullet', 'eggs', null, null], ['number', 'call plumber', null, 1]]);
  });
  it('turns selected lines into a list, and back', () => {
    const t = 'milk\nbread\neggs';
    const r = formatLines(t, 0, t.length, 'check');
    expect(r.text).toBe('- [ ] milk\n- [ ] bread\n- [ ] eggs');
    expect(formatLines(r.text, 0, r.text.length, 'check').text).toBe(t);
    expect(formatLines(t, 0, t.length, 'number').text).toBe('1. milk\n2. bread\n3. eggs');
    expect(formatLines(r.text, 0, r.text.length, 'bullet').text).toBe('• milk\n• bread\n• eggs');
  });
  it('only the line with the cursor changes when nothing is selected', () => {
    expect(formatLines('Title\nmilk', 7, 7, 'check').text).toBe('Title\n- [ ] milk');
  });
  it('an empty note gets a first item', () => {
    expect(formatLines('', 0, 0, 'check')).toMatchObject({ text: '- [ ] ', selStart: 6 });
  });
  it('Enter continues the list; Enter on an empty item ends it', () => {
    const a = continueList('- [ ] milk\n', 11)!;
    expect(a.text).toBe('- [ ] milk\n- [ ] ');
    const b = continueList('1. milk\n', 8)!;
    expect(b.text).toBe('1. milk\n2. ');
    const c = continueList('- [ ] milk\n- [ ] \n', 18)!;
    expect(c.text).toBe('- [ ] milk\n');
    expect(continueList('plain\n', 6)).toBeUndefined();
    const d = continueList('• one\n\n• two', 6)!; // Enter at the end of the first of two items
    expect(d.text).toBe('• one\n• \n• two');
  });
  it('ticking, progress and preview', () => {
    const b = 'Trip\n- [ ] passport\n- [ ] tickets';
    const t = toggleCheck(b, 1);
    expect(t).toBe('Trip\n- [x] passport\n- [ ] tickets');
    expect(toggleCheck(t, 1)).toBe(b);
    expect(toggleCheck(b, 0)).toBe(b);
    expect(checklistProgress(t)).toEqual({ done: 1, total: 2 });
    expect(checklistProgress('no list')).toBeUndefined();
    expect(bodyPreview(t)).toBe('Trip · passport · tickets');
  });
});
