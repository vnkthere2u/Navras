import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { completeReminder } from '../src/lib/repeat';
import { normalise, emptyVault } from '../src/lib/vault';
import { buildTimeline, focusItem } from '../src/lib/timeline';

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-11T07:00:00')); });
afterAll(() => vi.useRealTimers());

describe('repeating reminders', () => {
  it('"done" completes this month only; the series carries on', () => {
    const n = completeReminder({ remindAt: '2026-10-12T10:00', repeat: 'monthly' as const }, '2026-12-11');
    expect(n).toMatchObject({ remindAt: '2027-01-12T10:00', done: false });
  });
  it('done on the last date of a series ends it', () => {
    expect(completeReminder<{ remindAt?: string; repeat?: 'monthly'; until?: string; done?: boolean }>({ remindAt: '2026-10-12', repeat: 'monthly', until: '2026-12-31' }, '2026-12-11').done).toBe(true);
  });
  it('a one-time reminder is simply done', () => {
    expect(completeReminder<{ remindAt?: string; done?: boolean }>({ remindAt: '2026-12-12' }, '2026-12-11').done).toBe(true);
  });
  it('rent marked done under the old behaviour comes back from its next date, and shows tomorrow', () => {
    const v = emptyVault();
    v.notes.push({ id: 'rent', createdAt: '', source: { channel: 'manual' }, title: 'Pay rent', body: '', remindAt: '2026-09-12T10:00', repeat: 'monthly', done: true } as any);
    const w = normalise(v);
    expect(w.notes[0]).toMatchObject({ done: false, remindAt: '2026-12-12T10:00' });
    expect(buildTimeline(w, 5).map(i => [i.title, i.date])).toEqual([['Pay rent', '2026-12-12']]);
  });
});

describe('tapping an item opens that item', () => {
  it('a reminder opens the Notes tab on that note', () => {
    const v = emptyVault();
    v.notes.push({ id: 'n7', createdAt: '', source: { channel: 'manual' }, title: 'Dentist', body: '', remindAt: '2026-12-12', color: 'rose' } as any);
    v.policies = [{ id: 'p1', createdAt: '', source: { channel: 'manual' }, insurer: 'X', kind: 'health', renewal: '2026-12-14' } as any];
    const store: Record<string, string> = {};
    (globalThis as any).sessionStorage = { setItem: (k: string, val: string) => { store[k] = val; }, getItem: (k: string) => store[k] ?? null, removeItem: (k: string) => { delete store[k]; } };
    const [note, pol] = buildTimeline(v, 5);
    expect(note.ref).toEqual({ id: 'n7', tab: ['navras.notesTab', 'notes'], route: 'notes' });
    focusItem(pol);
    expect(store).toEqual({ 'navras.notesTab': 'insurance', 'navras.focus': 'p1' });
  });
});
