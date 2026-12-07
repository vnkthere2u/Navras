// Order & shipment tracking from e-commerce, food/grocery delivery and courier emails.
// Sender-agnostic: status, order id, expected date, courier and tracking are read from wording
// (and schema.org Order / ParcelDelivery markup when present).

import type { OrderStatus } from '../types';
import { parseDate } from './extract';
import { parseMoney } from '../money';
import type { LdEntity } from './jsonld';

export const STATUS_RANK: Record<OrderStatus, number> = { ordered: 1, delayed: 2, shipped: 3, out_for_delivery: 4, delivered: 5, returned: 6, refunded: 7, cancelled: 8 };
export const STATUS_LABEL: Record<OrderStatus, string> = { ordered: 'Ordered', delayed: 'Delayed', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', returned: 'Returned', refunded: 'Refunded', cancelled: 'Cancelled' };

const FOOD = /swiggy|zomato|eatsure|domino|pizza\s?hut|mcdonald|kfc|faasos|box8|behrouz|magicpin/i;
const GROCERY = /blinkit|zepto|instamart|bigbasket|dunzo|jiomart|dmart|amazon\s?fresh|flipkart\s?minutes|swiggy\s?instamart|country\s?delight|milkbasket/i;
const COURIERS = ['Delhivery', 'Blue Dart', 'BlueDart', 'Ekart', 'DTDC', 'Shadowfax', 'XpressBees', 'Ecom Express', 'India Post', 'Speed Post', 'Amazon Logistics', 'Amazon Shipping', 'Shiprocket', 'Gati', 'FedEx', 'DHL', 'UPS', 'Aramex', 'Professional Couriers', 'Valmo', 'Smartr'];

// Progress trackers print every stage ("Ordered · Shipped · Out for delivery · Delivered") whatever the
// current one is, so a run of 3+ stage names is layout, not status.
const STAGE = String.raw`(?:order(?:ed| placed| confirmed)?|placed|confirmed|packed|shipped|dispatched|in transit|out\s+for\s+delivery|arriving|delivered)`;
const TRACKER = new RegExp(String.raw`(?:\b${STAGE}\b[\s|·•>✓✔→\-–—]*){3,}`, 'gi');
export const stripTracker = (t: string) => t.replace(TRACKER, ' ');

function statusIn(t: string, scope: 'subject' | 'body'): OrderStatus | undefined {
  const test = (re: RegExp) => re.test(t);
  if (/refund (?:has been |was )?(?:initiated|processed|issued|credited)|refund of/.test(t) && (scope === 'subject' ? /refund/.test(t) : false)) return 'refunded';
  if (test(/(?:order|item|shipment)s? (?:has been |was |is )?cancel(?:l)?ed|cancellation (?:confirmed|successful)|^cancel(?:l)?ed\s*:/)) return 'cancelled';
  if (test(/return (?:has been |was )?(?:picked up|received|completed)|return(?:ed)? successfully|^returned\s*:/)) return 'returned';
  if (test(/(?:has been|was|got|is) delivered|delivered successfully|successfully delivered|^delivered\b|delivered:|order delivered|enjoy your (?:meal|order|food)/)) return 'delivered';
  if (test(/out for delivery|arriving today|will be delivered today|is on (?:the|its) way to you today/)) return 'out_for_delivery';
  // Plain "… delivered", but not future tense ("will be delivered by Fri").
  const future = /(?:will|to|can|should|shall) be delivered|being delivered|expected[^.\n]{0,25}delivered|delivered (?:by|on|within|between|in \d)/;
  if (/\bdelivered\b/.test(t) && !future.test(t) && (scope === 'subject' || /order|package|parcel|item|shipment|food/.test(t))) return 'delivered';
  if (test(/delay(?:ed)?|running late|rescheduled/) && /deliver|ship|order/.test(t)) return 'delayed';
  if (test(/shipped|dispatched|in transit|on (?:its|the) way|shipment (?:is |has )?(?:on|in|been|picked|created|booked)|handed (?:over )?to (?:the )?courier|picked up by|shipment update/)) return 'shipped';
  if (scope === 'subject' && test(/(?:has been|was|is|got) (?:successfully )?(?:placed|confirmed)|successfully placed|order (?:for|of) .{1,90}? (?:placed|confirmed)/)) return 'ordered';
  if (test(/^ordered\b|order (?:placed|confirmed|received|successful|is confirmed|has been placed)|thank(?:s| you) for (?:your )?(?:order|shopping|purchase)|we(?:'ve| have) received your order|order confirmation|your order (?:#|no|id|with)|purchase confirmation/)) return 'ordered';
  return undefined;
}

/** The subject states the stage the mail is about ("Ordered: …", "Shipped: …"), so it wins; the body is
 *  read only when the subject is silent, with progress-tracker labels removed. */
export function detectStatus(subject: string, text: string): OrderStatus | undefined {
  const s = subject.toLowerCase().trim();
  // Future steps ("you will receive the next update when the item is packed/shipped") are not status.
  const body = stripTracker(text.slice(0, 3000)).toLowerCase().replace(/(?:when|once|after|as soon as)[^.\n]{0,80}?(?:packed|shipped|dispatched|delivered)/g, ' ');
  if (/refund/.test(s) && /refund (?:has been |was )?(?:initiated|processed|issued|credited)|refund of/.test(`${s}\n${body}`)) return 'refunded';
  return statusIn(stripTracker(s), 'subject') ?? statusIn(body, 'body');
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** "Arriving tomorrow", "Delivery by Fri, 6 Dec", "Expected delivery: 05/12/2026" → YYYY-MM-DD */
export function expectedDate(text: string, received: string): string | undefined {
  const base = new Date(received.slice(0, 10) + 'T00:00:00');
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const m = text.match(/(?:arriving|arrives|expected (?:delivery|by|on|date)|estimated (?:delivery|arrival)|delivery (?:by|on|date|expected)|will (?:be delivered|arrive|reach you) (?:by|on)?|deliver(?:ed)? by|get it by|eta)[\s:,-]*([^\n.]{2,40})/i);
  if (!m) return undefined;
  const frag = m[1].toLowerCase();
  if (/\btoday\b/.test(frag)) return fmt(base);
  if (/\btomorrow\b/.test(frag)) { base.setDate(base.getDate() + 1); return fmt(base); }
  const explicit = parseDate(frag) ?? parseDate(`${frag} ${base.getFullYear()}`);
  if (explicit) {
    // "6 Dec" with no year → this year, or next year if that is in the past by > 60 days
    if (!/\d{4}/.test(frag) && explicit < fmt(new Date(base.getTime() - 60 * 864e5))) return `${base.getFullYear() + 1}${explicit.slice(4)}`;
    return explicit;
  }
  const wd = WEEKDAYS.findIndex(w => frag.includes(w) || frag.includes(w.slice(0, 3) + ' ') || frag.startsWith(w.slice(0, 3)));
  if (wd >= 0) {
    const add = (wd - base.getDay() + 7) % 7 || 7;
    base.setDate(base.getDate() + add);
    return fmt(base);
  }
  return undefined;
}

export function orderId(text: string): string | undefined {
  return text.match(/\b(\d{3}-\d{7}-\d{7})\b/)?.[1]                              // Amazon
    ?? text.match(/\b(OD\d{12,22})\b/)?.[1]                                       // Flipkart
    ?? text.match(/order\s*(?:#|no\.?|number|id)\s*[:\-]?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,24})\b/i)?.[1];
}

export function tracking(text: string): { courier?: string; trackingNo?: string; trackUrl?: string } {
  const courier = COURIERS.find(c => new RegExp(`\\b${c.replace(/ /g, '\\s?')}\\b`, 'i').test(text));
  const trackingNo = text.match(/(?:tracking|awb|consignment|shipment)\s*(?:id|no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9]{8,22})\b/i)?.[1];
  const trackUrl = text.match(/https?:\/\/[^\s<>"]*(?:track|shipment|awb)[^\s<>"]*/i)?.[0];
  return { courier: courier?.replace('BlueDart', 'Blue Dart'), trackingNo, trackUrl };
}

export function itemsFrom(subject: string, text: string): string | undefined {
  const q = subject.match(/[“"'‘]([^”"'’]{3,80})[”"'’]/)?.[1];
  if (q) return q;
  const m = subject.match(/(?:ordered|shipped|delivered|dispatched|arriving|out for delivery)\s*[:\-]\s*(.{3,80})$/i)?.[1]
    ?? subject.match(/your\s+(.{3,60}?)\s+(?:order|package|parcel|shipment)\s+(?:has|is|was|will)\b/i)?.[1]
    ?? subject.match(/your (?:order|package) (?:of|for)\s+(.{3,70}?)(?:\s+(?:has|is|was|will)\b|$)/i)?.[1];
  if (m) {
    const short = m.replace(/(?:\.{3}|…)$/, '').trim();
    // Subjects are cut off ("Seagate One Touch with..."): take the full product line from the body.
    if (/(?:\.{3}|…)$/.test(m) && short.length >= 6) {
      const full = text.split('\n').map(l => l.trim()).find(l => l.toLowerCase().startsWith(short.toLowerCase()) && l.length > short.length);
      if (full) return full.replace(/\s{2,}.*$/, '').replace(/\s+(?:Rs\.?|₹|INR)\s*[\d,.]+$/i, '').slice(0, 160);
    }
    return short;
  }
  const line = text.split('\n').find(l => /^\s*(?:item|product|qty|1\s*x|1 ×)/i.test(l));
  return line?.replace(/^\s*(?:item|product)s?\s*[:\-]?\s*/i, '').trim().slice(0, 80);
}

export interface ParsedOrder {
  merchant: string; orderId?: string; items: string; status: OrderStatus; expected?: string;
  courier?: string; trackingNo?: string; trackUrl?: string; amount?: number; currency?: string; kind: 'shopping' | 'food' | 'grocery' | 'parcel';
}

export function parseOrder(merchant: string, from: string | undefined, subject: string, text: string, received: string): ParsedOrder | undefined {
  const all = `${subject}\n${text}`;
  const status = detectStatus(subject, text);
  if (!status) return undefined;
  const who = `${merchant} ${from ?? ''}`;
  const kind = FOOD.test(who) ? 'food' : GROCERY.test(who) ? 'grocery' : COURIERS.some(c => new RegExp(c.replace(/ /g, '\\s?'), 'i').test(who)) ? 'parcel' : 'shopping';
  const money = (() => {
    for (const label of ['order total', 'grand total', 'total amount', 'amount paid', 'total paid', 'bill total', 'to pay', 'subtotal', 'total']) {
      for (const m of all.matchAll(new RegExp(`${label}\\s*[:\\-]?\\s*([^\\n]{1,30})`, 'gi'))) {
        const v = parseMoney(m[1]);
        if (v && v.amount > 0) return v;
      }
    }
    return undefined;
  })();
  return {
    merchant, orderId: orderId(all), items: itemsFrom(subject, text) ?? (kind === 'food' ? 'Food order' : kind === 'grocery' ? 'Grocery order' : subject.slice(0, 70)),
    status, expected: status === 'delivered' ? received.slice(0, 10) : expectedDate(all, received), ...tracking(all),
    amount: money?.amount, currency: money?.currency, kind
  };
}

/** schema.org Order / ParcelDelivery → order fields. */
export function ldToOrder(e: LdEntity, received: string): ParsedOrder | undefined {
  const t = e['@type'];
  if (t !== 'Order' && t !== 'ParcelDelivery') return undefined;
  const st = String(e.orderStatus ?? e.deliveryStatus ?? e.partOfOrder?.orderStatus ?? '');
  const status: OrderStatus = /Delivered/i.test(st) ? 'delivered' : /OutForDelivery/i.test(st) ? 'out_for_delivery' : /Transit|Shipped/i.test(st) ? 'shipped' : /Cancel/i.test(st) ? 'cancelled' : /Return/i.test(st) ? 'returned' : 'ordered';
  const order = t === 'Order' ? e : e.partOfOrder ?? {};
  const name = (x: any) => (typeof x === 'string' ? x : x?.name);
  const item = name(e.itemShipped) ?? name(order.acceptedOffer?.itemOffered) ?? name(order.orderedItem?.orderedItem ?? order.orderedItem);
  const exp = e.expectedArrivalUntil ?? e.expectedArrivalFrom;
  return {
    merchant: name(order.merchant ?? order.seller) ?? 'Store', orderId: order.orderNumber, items: item ?? 'Order', status,
    expected: status === 'delivered' ? received.slice(0, 10) : exp ? String(exp).slice(0, 10) : undefined,
    courier: name(e.carrier ?? e.provider), trackingNo: e.trackingNumber, trackUrl: e.trackingUrl,
    amount: Number(order.price ?? order.totalPaymentDue?.price) || undefined, currency: order.priceCurrency, kind: 'shopping'
  };
}
