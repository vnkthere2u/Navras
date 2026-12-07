// Who an email is from, keyed the same way the phone keys its "ignore this sender" choices:
// a company's domain, or the full address for personal mailboxes (gmail.com, outlook.com…).
// Used only to skip the "new email" ping for senders the user ignored. The phone sends those
// choices as salted hashes, so the stored list never names a sender.
import { sha256Hex } from './crypto';

const PERSONAL_MAIL = /^(?:g(?:oogle)?mail\.com|yahoo\.[a-z.]+|ymail\.com|rocketmail\.com|outlook\.[a-z.]+|hotmail\.[a-z.]+|live\.[a-z.]+|msn\.com|icloud\.com|me\.com|mac\.com|aol\.com|proton(?:mail)?\.[a-z.]+|pm\.me|zoho(?:mail)?\.[a-z.]+|rediff(?:mail)?\.com|gmx\.[a-z.]+|mail\.com|yandex\.[a-z.]+|fastmail\.[a-z.]+|tutanota\.[a-z.]+|hey\.com)$/;

export function senderKey(from: string | null | undefined): string | undefined {
  const addr = from?.match(/<([^>\s]+@[^>\s]+)>/)?.[1] ?? from?.match(/([^\s<>"]+@[^\s<>"]+)/)?.[1];
  const dom = addr?.split('@')[1]?.toLowerCase();
  if (!dom) return undefined;
  return PERSONAL_MAIL.test(dom) ? addr!.toLowerCase() : dom;
}

/** Same as the phone: first 32 hex of sha256("navras-mute|<alias>|<sender key>"). */
export const muteHash = async (alias: string, key: string) => (await sha256Hex(`navras-mute|${alias}|${key}`)).slice(0, 32);

/** Bookings always ping, even from an ignored sender. */
export const ALWAYS_PING = /\b(?:itinerary|e-?ticket|PNR|boarding\s+pass|booking\s+(?:confirm|reference)|flight|reservation\s+confirm)/i;
