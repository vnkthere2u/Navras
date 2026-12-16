// The app locks (back after 3+ minutes away) while mail is still being read. The locked app holds an
// EMPTY placeholder; nothing from before the lock may ever save that over the real vault.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { createVault, unlockVault, emptyVault, saveVault, listRestorePoints, useRestorePoint } from '../src/lib/vault';
import { useStore } from '../src/lib/store';

const realVault = () => {
  const v = emptyVault();
  v.mailboxes.push({ id: 'mb', alias: 'testalias', address: 'testalias@navras.example', label: 'Gmail', provider: 'gmail', status: 'live', itemCount: 40, createdAt: '2026-12-01T00:00:00Z' } as any);
  for (let i = 0; i < 30; i++) v.notes.push({ id: `n${i}`, createdAt: '', title: `Note ${i}`, source: { channel: 'manual' } } as any);
  v.identity.fullName = 'Test Person';
  return v;
};

describe('locking while work is in flight', () => {
  it('a save waiting on its timer, and mail read after the lock, never replace the vault', async () => {
    (globalThis as any).navigator ??= { onLine: false };
    await createVault('1234', realVault());
    const { dek, data } = await unlockVault('1234');
    useStore.setState({ dek, data, phase: 'ready' });
    vi.useFakeTimers();
    await useStore.getState().update(d => { d.notes[0].title = 'Edited just before leaving'; });
    useStore.getState().lock();                       // back after 3+ min: locked, data is now empty
    await useStore.getState().update(d => { d.pending.push({ id: 'late', summary: 'mail read after the lock' } as any); });
    vi.advanceTimersByTime(1000);                     // the old save timer would have fired here
    vi.useRealTimers();
    await new Promise(r => setTimeout(r, 50));
    const back = (await unlockVault('1234')).data;
    expect(back.mailboxes).toHaveLength(1);
    expect(back.notes).toHaveLength(30);
    expect(back.notes[0].title).toBe('Edited just before leaving');   // the change waiting to be saved was kept
    expect(back.pending.some(p => p.id === 'late')).toBe(false);
    expect(back.identity.fullName).toBe('Test Person');
  }, 30000);

  it('a save that would drop most of the data keeps a restore point first, and it can be restored', async () => {
    await createVault('1234', realVault());
    const { dek } = await unlockVault('1234');
    await saveVault(dek, realVault());
    await saveVault(dek, emptyVault());               // whatever the cause, a big drop
    const points = await listRestorePoints();
    const drop = points.find(p => p.reason === 'drop' && p.items >= 31);
    expect(drop).toBeTruthy();
    await useRestorePoint(drop!.at);
    const back = (await unlockVault('1234')).data;
    expect(back.mailboxes).toHaveLength(1);
    expect(back.notes).toHaveLength(30);
  }, 30000);
});

