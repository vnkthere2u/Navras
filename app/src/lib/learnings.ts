// "Share what Navras learned": the user's sender choices, reduced to what is safe to share with
// everyone — company domains, track/ignore, and the section — so they can be built into Navras.
import type { SenderProfile, SectionId } from './types';
import { isPersonalMailDomain } from './ingest/extract';
import type { KnownSender } from './ingest/knownSenders';

export interface LearningsFile { kind: 'navras-learnings'; v: 1; senders: KnownSender[] }

const DOMAIN = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Company senders only. Never: personal mailboxes (gmail.com…), single addresses, PDF passwords
 *  or password patterns, or anything from the mails themselves. */
export function shareableLearnings(senders: SenderProfile[]): LearningsFile {
  const seen = new Set<string>();
  const out: KnownSender[] = [];
  for (const s of senders) {
    const d = s.sender.trim().toLowerCase();
    if (d.includes('@') || !DOMAIN.test(d) || isPersonalMailDomain(d) || seen.has(d)) continue;
    seen.add(d);
    out.push(s.section ? { sender: d, decision: s.decision, section: s.section } : { sender: d, decision: s.decision });
  }
  out.sort((a, b) => a.sender.localeCompare(b.sender));
  return { kind: 'navras-learnings', v: 1, senders: out };
}

const SECTIONS: SectionId[] = ['money', 'investments', 'bills', 'subscriptions', 'orders', 'travel', 'health', 'people', 'notes'];

/** Read a shared file back (for merging into the built-in list), rejecting anything unexpected. */
export function readLearnings(json: string): KnownSender[] {
  const f = JSON.parse(json);
  if (f?.kind !== 'navras-learnings' || !Array.isArray(f.senders)) throw new Error('Not a Navras learnings file');
  return shareableLearnings(f.senders.filter((s: any) => typeof s?.sender === 'string' && (s.decision === 'track' || s.decision === 'ignore'))
    .map((s: any) => ({ sender: s.sender, decision: s.decision, section: SECTIONS.includes(s.section) ? s.section : undefined }))).senders;
}
