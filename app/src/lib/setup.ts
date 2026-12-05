import type { VaultData } from './types';

/** The two things a new user must finish: their profile, and one linked inbox. */
export function setupState(d: VaultData) {
  const profile = !!(d.identity.fullName?.trim() && (d.identity.dob || d.identity.gender));
  const realInboxes = d.mailboxes.filter(m => !m.sample && m.status !== 'revoked');
  // An inbox counts as set up once mail arrives or the user finishes the setup steps, not when
  // Gmail's confirmation lands half-way through (that used to pop the tour up mid-setup).
  const ready = (m: VaultData['mailboxes'][number]) => m.itemCount > 0 || !!m.connected || (!!m.setup?.includes('filter') && (m.provider !== 'gmail' || !!m.setup?.includes('confirm'))) || !!m.setup?.includes('test');
  const inbox = realInboxes.some(ready);
  const pendingInbox = realInboxes.find(m => !ready(m));
  return { profile, inbox, pendingInbox, done: profile && inbox };
}
