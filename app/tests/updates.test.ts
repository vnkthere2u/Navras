import { describe, it, expect } from 'vitest';
import { commit, addUpdate } from '../src/lib/store';
import { emptyVault } from '../src/lib/vault';
import type { PendingItem } from '../src/lib/types';

const item = (type: any, section: any, data: any): PendingItem => ({ id: 'p', section, summary: '', confidence: 1, entity: { type, data }, source: { channel: 'email', sender: 'test.example', receivedAt: '2026-12-05T10:00:00Z' } });

describe('updates history', () => {
  it('reports a new bill, a later update of it, and its payment', () => {
    const d = emptyVault(false);
    const a = commit(d, item('bill', 'bills', { payee: 'Sample Power', amount: 2370, currency: 'INR', dueDate: '2027-01-10' }));
    expect(a).toMatchObject({ kind: 'new', route: 'bills', title: 'New bill: Sample Power' });
    expect(a!.detail).toContain('due');
    const b = commit(d, item('bill', 'bills', { payee: 'Sample Power', amount: 2380, currency: 'INR', dueDate: '2027-01-12' }));
    expect(b).toMatchObject({ kind: 'changed', title: 'Sample Power bill updated' });
    const c = commit(d, item('bill', 'bills', { payee: 'Sample Power', amount: 2380, paid: true }));
    expect(c).toMatchObject({ kind: 'paid', title: 'Sample Power bill paid' });
    expect(d.bills).toHaveLength(1);
  });

  it('reports an order moving from ordered to shipped, and not a repeat of the same status', () => {
    const d = emptyVault(false);
    commit(d, item('order', 'orders', { merchant: 'Shop', orderId: 'X1', items: 'Test headphones', status: 'ordered' }));
    const s = commit(d, { ...item('order', 'orders', { merchant: 'Shop', orderId: 'X1', items: 'Test headphones', status: 'shipped', expected: '2026-12-09' }), source: { channel: 'email', receivedAt: '2026-12-06T10:00:00Z' } });
    expect(s).toMatchObject({ kind: 'status', route: 'orders', title: 'Shipped: Test headphones' });
    expect(s!.detail).toContain('arriving');
    const again = commit(d, { ...item('order', 'orders', { merchant: 'Shop', orderId: 'X1', items: 'Test headphones', status: 'shipped' }), source: { channel: 'email', receivedAt: '2026-12-06T11:00:00Z' } });
    expect(again).toBeUndefined();
  });

  it('keeps newest first and drops entries older than 6 months', () => {
    const d = emptyVault(false);
    d.updates = [{ id: 'old', at: '2020-01-01T00:00:00Z', kind: 'new', route: 'bills', title: 'old' }];
    addUpdate(d, { kind: 'new', route: 'bills', title: 'fresh' });
    expect(d.updates!.map(u => u.title)).toEqual(['fresh']);
  });
});
