// Move an item between categories (e.g. a bill that is really a subscription).

import type { EntityType, SectionId, PendingItem } from './types';
import { extractGeneric } from './ingest/extract';

export const SECTION_ENTITY: Partial<Record<SectionId, EntityType>> = {
  money: 'card', orders: 'order', bills: 'bill', subscriptions: 'subscription', travel: 'trip', health: 'note', notes: 'note', investments: 'holding', people: 'person'
};

/** Categories an item can be moved to from the Review tray or a detail sheet. */
export const MOVABLE: SectionId[] = ['bills', 'subscriptions', 'money', 'orders', 'travel', 'health', 'notes'];

const cycleFromRecurring = (r?: string) => (r === 'monthly' || r === 'quarterly' || r === 'yearly' ? r : 'monthly');
const recurringFromCycle = (c?: string) => (c === 'monthly' || c === 'quarterly' || c === 'yearly' ? c : 'none');

export function convertEntity(data: any, to: SectionId): { type: EntityType; data: any } {
  const name = data.payee ?? data.merchant ?? data.institution ?? data.title ?? data.name ?? 'Item';
  const amount = data.amount ?? data.outstanding;
  const date = data.dueDate ?? data.validTill ?? data.renewsOn ?? (data.start ? String(data.start).slice(0, 10) : undefined) ?? data.remindAt;
  const currency = data.currency;
  switch (to) {
    case 'bills': return { type: 'bill', data: { payee: name, amount, currency, dueDate: date, category: data.category ?? 'other', recurring: recurringFromCycle(data.cycle) , paid: data.paid ?? false, reference: data.reference } };
    case 'subscriptions': return { type: 'subscription', data: { merchant: name, amount, currency, cycle: data.cycle ?? cycleFromRecurring(data.recurring), validTill: date, renewsOn: date, lastCharged: data.lastCharged, store: data.store ?? 'direct', active: true, autoRenew: true } };
    case 'money': return { type: 'card', data: { kind: 'credit_card', institution: name, last4: data.last4, outstanding: amount, minDue: data.minDue, dueDate: date, currency } };
    case 'orders': return { type: 'order', data: { merchant: data.merchant ?? name, items: data.items ?? data.title ?? name, status: data.status ?? 'ordered', amount, currency, expected: data.expected ?? date, orderId: data.orderId ?? data.reference, courier: data.courier, trackingNo: data.trackingNo, kind: data.kind ?? 'shopping' } };
    case 'travel': return data.venue || data.seats || data.kind && ['movie', 'concert', 'show', 'sports', 'attraction'].includes(data.kind) ? { type: 'ticket', data: { kind: data.kind ?? 'other', title: name, start: data.start ?? date, venue: data.venue, seats: data.seats, ref: data.ref ?? data.reference, files: data.files } } : { type: 'trip', data: { mode: data.mode && data.mode !== 'event' ? data.mode : 'flight', files: data.files, title: name, start: data.start ?? date ?? new Date().toISOString().slice(0, 10), pnr: data.pnr ?? data.reference } };
    case 'health': return { type: 'note', data: { title: name, body: data.body ?? '', remindAt: date, color: 'rose' } };
    case 'notes': return { type: 'note', data: { title: name, body: data.body ?? (amount ? `Amount: ${currency ?? 'INR'} ${amount}` : ''), remindAt: date } };
    case 'people': return { type: 'person', data: { name, birthday: data.birthday, anniversary: data.anniversary } };
    default: return { type: SECTION_ENTITY[to] ?? 'note', data };
  }
}

/** Move a Review item to another category, reading its document again for that category, so the
 *  new kind gets its own fields (a bill moved to Subscriptions gets the service period and the
 *  currency from the receipt) instead of only what the first reading kept. */
export function rereadAs(p: PendingItem, to: SectionId): { type: EntityType; data: any } {
  const conv = convertEntity(p.entity.data, to);
  if (!p.docText) return conv;
  const g = extractGeneric(p.source.sender, p.source.subject ?? '', `${p.source.subject ?? ''}\n${p.docText}`, p.source.receivedAt, to);
  if (!g || g.entity.type !== conv.type) return conv;
  const fresh = Object.fromEntries(Object.entries(g.entity.data).filter(([, v]) => v != null && v !== ''));
  // The reading for the new category wins where it found something; the name stays as you saw it.
  return { type: conv.type, data: { ...conv.data, ...fresh, ...(conv.data.merchant ? { merchant: conv.data.merchant } : {}), ...(conv.data.payee ? { payee: conv.data.payee } : {}) } };
}
