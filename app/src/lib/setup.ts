import type { VaultData } from './types';
import { appInstalled } from './install';

type MB = VaultData['mailboxes'][number];

/** One answer, used everywhere, to "is this inbox set up?": mail has arrived, or the user finished
 *  every setup step (for Gmail that includes the verified forwarding address). */
export const inboxReady = (m: MB) => m.itemCount > 0 || !!m.connected || (!!m.setup?.includes('filter') && (m.provider !== 'gmail' || !!m.setup?.includes('confirm'))) || !!m.setup?.includes('test');

/** The status to show for an inbox, consistent with inboxReady. */
export function inboxStatus(m: MB): 'live' | 'silent' | 'pending' | 'revoked' {
  if (m.status === 'revoked') return 'revoked';
  if (!inboxReady(m)) return 'pending';
  return m.status === 'silent' ? 'silent' : 'live';
}

/** What a new user must finish: install the app, their profile, and one linked inbox. */
export function setupState(d: VaultData) {
  const install = !!d.settings.appInstalled || appInstalled();
  const profile = !!(d.identity.fullName?.trim() && (d.identity.dob || d.identity.gender));
  const realInboxes = d.mailboxes.filter(m => !m.sample && m.status !== 'revoked');
  // An inbox counts as set up once mail arrives or the user finishes the setup steps, not when
  // Gmail's confirmation lands half-way through (that used to pop the tour up mid-setup).
  const ready = inboxReady;
  const inbox = realInboxes.some(ready);
  const pendingInbox = realInboxes.find(m => !ready(m));
  return { install, profile, inbox, pendingInbox, done: install && profile && inbox };
}

/** True during the first 7 days after the first real inbox was added: Navras is still learning senders. */
export function learningPhase(mailboxes: MB[], now = Date.now()): boolean {
  const starts = mailboxes.filter(m => !m.sample && m.createdAt).map(m => Date.parse(m.createdAt)).filter(Number.isFinite);
  if (!starts.length) return false;
  return now - Math.min(...starts) < 7 * 86400000;
}
