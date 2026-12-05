import { describe, it, expect } from 'vitest';
import { searchVault } from '../src/lib/search';
import { demoVault } from '../src/lib/demo';

describe('search', () => {
  const v = demoVault();
  it('finds by meaning and by name', () => {
    expect(searchVault(v, 'electricity').some(h => /BESCOM/i.test(h.title))).toBe(true);
    expect(searchVault(v, 'birthdays').every(h => h.section === 'people')).toBe(true);
    expect(searchVault(v, 'birthdays').length).toBeGreaterThan(0);
    expect(searchVault(v, 'netflix').some(h => h.section === 'subscriptions')).toBe(true);
    expect(searchVault(v, 'zzqx')).toEqual([]);
  });
});
