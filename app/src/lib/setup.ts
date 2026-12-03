import type { VaultData } from './types';

/** The two things a new user must finish: their profile, and one linked inbox. */
export function setupState(d: VaultData) {
  const profile = !!(d.identity.fullName?.trim() && (d.identity.dob || d.identity.gender));
  const realInboxes = d.mailboxes.filter(m => !m.sample && m.status !== 'revoked');
  const inbox = realInboxes.some(m => m.status === 'live' || !!m.relay?.received || !!m.connected || !!m.verification);
  const pendingInbox = realInboxes.find(m => !(m.status === 'live' || m.relay?.received || m.connected || m.verification));
  return { profile, inbox, pendingInbox, done: profile && inbox };
}
