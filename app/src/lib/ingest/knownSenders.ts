// What Navras already knows about well-known senders, for every user from day one: whether their
// mail is worth tracking, and which section it belongs in. Built from the choices made while
// testing Navras: company domains and choices only, never personal addresses, passwords or mail
// content. A user's own choice always wins over this list.
import type { SectionId } from '../types';

export interface KnownSender { sender: string; decision: 'track' | 'ignore'; section?: SectionId }

export const KNOWN_SENDERS: KnownSender[] = [
  { sender: 'anthropic.com', decision: 'track', section: 'subscriptions' }   // Claude plan receipts (mail.anthropic.com, via Stripe)
];

/** The built-in rule for a sender domain ("mail.anthropic.com" also matches "anthropic.com"). */
export function knownSender(domain: string, list: KnownSender[] = KNOWN_SENDERS): KnownSender | undefined {
  const d = domain.toLowerCase();
  if (d.includes('@')) return undefined;          // personal mailboxes never get a shared rule
  return list.find(k => k.sender === d) ?? list.filter(k => d.endsWith('.' + k.sender)).sort((a, b) => b.sender.length - a.sender.length)[0];
}
