// Search across everything in the vault (on this phone). Every query word must match somewhere in an
// item; words also match by meaning ("telecom" finds Airtel/Jio/du bills, "birthday" finds people).
import type { VaultData, SectionId } from './types';
import { cityOf } from './ingest/airports';
import { section, isShown } from './sections';
import { liveEvent, localParts } from './calendar';

export interface SearchHit {
  key: string; id: string; section: SectionId; kind: string; title: string; sub: string;
  tab?: [string, string];        // sessionStorage key/value to open the right tab
  when?: string;                 // date shown on the right
  route?: string;                // screen to open, when it isn't the section's own
}

const SYN: Record<string, string[]> = {
  telecom: ['airtel', 'jio', 'vodafone', 'vi ', 'idea', 'bsnl', 'mtnl', 'etisalat', 'e&', ' du', 'virgin mobile', 'mobile', 'postpaid', 'prepaid', 'broadband', 'fibre', 'fiber', 'internet', 'wifi', 'act fibernet', 'hathway', 'dth', 'tata play', 'recharge'],
  mobile: ['airtel', 'jio', 'vodafone', 'bsnl', 'etisalat', ' du', 'postpaid', 'prepaid', 'recharge'],
  internet: ['broadband', 'fibre', 'fiber', 'wifi', 'act fibernet', 'hathway', 'airtel xstream', 'jiofiber'],
  electricity: ['electric', 'power', 'cesc', 'bescom', 'tneb', 'msedcl', 'adani electricity', 'tata power', 'bses', 'dewa', 'taqa', 'addc', 'sewa', 'fewa', 'kseb', 'tsspdcl', 'utility'],
  utility: ['electric', 'water', 'gas', 'dewa', 'taqa', 'cesc', 'bescom', 'utility'],
  water: ['water', 'dewa', 'jal board', 'bwssb'],
  gas: ['gas', 'lpg', 'indane', 'hp gas', 'bharat gas', 'mahanagar gas', 'igl'],
  insurance: ['insurance', 'policy', 'premium', 'lic', 'star health', 'hdfc ergo', 'icici lombard', 'bajaj allianz', 'niva bupa', 'care health'],
  birthday: ['birthday'], anniversary: ['anniversary'],
  flight: ['flight', 'airline', 'pnr', 'indigo', 'emirates', 'air india', 'flydubai', 'etihad', 'akasa', 'vistara', 'air arabia'],
  trip: ['flight', 'train', 'hotel', 'pnr', 'trip'], travel: ['flight', 'train', 'hotel', 'pnr', 'trip'],
  loan: ['loan', 'emi'], emi: ['loan', 'emi'], fd: ['fd', 'fixed deposit'], rd: ['rd', 'recurring deposit'],
  card: ['card', 'credit'], medicine: ['medicine', 'tablet', 'capsule', 'syrup'],
  id: ['passport', 'emirates id', 'aadhaar', 'pan', 'licence', 'license', 'visa', 'voter'],
  order: ['order', 'amazon', 'flipkart', 'myntra', 'swiggy', 'zomato', 'noon', 'delivery'],
  rent: ['rent', 'landlord', 'lease'], subscription: ['subscription', 'renews', 'netflix', 'spotify', 'prime', 'youtube', 'icloud']
};

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}&@.+-]+/gu, ' ')} `;

/** Each word: the word itself (prefix match) or any of its synonyms (plural "bills" → "bill"). */
function terms(q: string): string[][] {
  return q.toLowerCase().split(/\s+/).filter(w => w.length >= 2).map(w => {
    const base = w.replace(/(?:ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, '');
    return [` ${w}`, ` ${base}`, ...(SYN[w] ?? SYN[base] ?? [])];
  });
}

export function searchVault(v: VaultData, q: string, max = 40): SearchHit[] {
  const t = terms(q);
  if (!t.length) return [];
  const out: SearchHit[] = [];
  const add = (h: SearchHit, ...fields: (string | number | undefined | null)[]) => {
    const hay = norm([h.title, h.sub, h.kind, section(h.section).label, ...fields].filter(x => x != null && x !== '').join(' '));
    if (isShown(v, h.section) && t.every(alts => alts.some(a => hay.includes(a)))) out.push(h);
  };
  const S = (x: { source?: { sender?: string; subject?: string } }) => [x.source?.sender, x.source?.subject];

  for (const c of v.cards) add({ key: `c${c.id}`, id: c.id, section: 'money', kind: 'Card', title: `${c.institution}${c.last4 ? ` ••${c.last4}` : ''}`, sub: c.dueDate ? `due ${c.dueDate}` : 'card', when: c.dueDate }, c.kind, c.paid ? 'paid' : 'due unpaid', ...S(c));
  for (const b of v.bills) add({ key: `b${b.id}`, id: b.id, section: 'bills', kind: 'Bill', title: b.payee, sub: `${b.category}${b.paid ? ' · paid' : ''}`, when: b.dueDate }, b.reference, b.category, b.paid ? 'paid' : 'due unpaid', b.amount, ...S(b));
  for (const s of v.subscriptions) add({ key: `s${s.id}`, id: s.id, section: 'subscriptions', kind: 'Subscription', title: s.merchant, sub: s.cycle, when: s.validTill ?? s.renewsOn }, s.plan, ...S(s));
  for (const o of v.orders ?? []) add({ key: `o${o.id}`, id: o.id, section: 'orders', kind: 'Order', title: o.items, sub: `${o.merchant} · ${o.status.replace(/_/g, ' ')}`, when: o.expected }, o.orderId, o.courier, o.trackingNo, ...S(o));
  for (const tr of v.trips) add({ key: `t${tr.id}`, id: tr.id, section: 'travel', kind: tr.mode === 'train' ? 'Train' : tr.mode === 'hotel' ? 'Hotel' : 'Flight', title: tr.title, sub: [tr.carrier, tr.pnr && `PNR ${tr.pnr}`].filter(Boolean).join(' · '), when: (tr.start ?? '').slice(0, 10) },
    tr.pnr, tr.number, tr.bookingNo, tr.provider, cityOf(tr.from), cityOf(tr.to), tr.from, tr.to, ...(tr.legs ?? []).flatMap(l => [l.number, l.pnr, cityOf(l.from), cityOf(l.to), l.carrier]), ...(tr.passengers ?? []).map(p => (typeof p === 'string' ? p : (p as any).name)), ...S(tr));
  for (const p of v.people) add({ key: `p${p.id}`, id: p.id, section: 'people', kind: p.birthday ? 'Birthday' : 'Anniversary', title: p.name, sub: [p.relation, p.birthday ? 'birthday' : p.anniversary ? 'anniversary' : ''].filter(Boolean).join(' · '), when: p.birthday ?? p.anniversary }, p.phone);
  for (const m of v.medicines) add({ key: `m${m.id}`, id: m.id, section: 'health', kind: 'Medicine', title: m.name, sub: m.dose ?? 'medicine' }, 'medicine');
  for (const n of v.notes) add({ key: `n${n.id}`, id: n.id, section: 'notes', kind: n.remindAt ? 'Reminder' : 'Note', title: n.title, sub: n.body.split('\n')[0].slice(0, 70), when: n.remindAt?.slice(0, 10) ?? n.expiry, tab: ['navras.notesTab', 'notes'] }, n.body, ...S(n));
  for (const x of v.ids ?? []) add({ key: `id${x.id}`, id: x.id, section: 'notes', kind: 'ID', title: x.type, sub: [x.name, x.number].filter(Boolean).join(' · '), when: x.validTo, tab: ['navras.notesTab', 'ids'] }, x.number, x.name, 'id', ...(x.extra ?? []).map(e => `${e.label} ${e.value}`));
  for (const p of v.policies ?? []) add({ key: `pol${p.id}`, id: p.id, section: 'notes', kind: 'Insurance', title: `${p.insurer} ${p.kind}`, sub: p.policyNo ? `Policy ${p.policyNo}` : 'policy', when: p.renewal, tab: ['navras.notesTab', 'insurance'] }, p.policyNo, p.insured, p.nominee, 'insurance policy');
  for (const d of v.deposits ?? []) add({ key: `dep${d.id}`, id: d.id, section: 'investments', kind: d.kind.toUpperCase(), title: `${d.bank} ${d.kind.toUpperCase()}`, sub: d.accountNo ? `No. ${d.accountNo}` : 'deposit', when: d.maturity, tab: ['navras.investTab', 'deposits'] }, d.accountNo, 'deposit');
  for (const l of v.loans ?? []) add({ key: `ln${l.id}`, id: l.id, section: 'investments', kind: 'Loan', title: `${l.lender} ${l.kind} loan`, sub: l.accountNo ?? 'loan · EMI', tab: ['navras.investTab', 'loans'] }, l.accountNo, 'loan emi');
  for (const k of v.tickets ?? []) add({ key: `tk${k.id}`, id: k.id, section: 'travel', kind: k.kind === 'movie' ? 'Movie' : 'Event', title: k.title, sub: [k.venue?.split(',')[0], k.provider].filter(Boolean).join(' · ') || 'tickets', when: k.start?.slice(0, 10), tab: ['navras.travelTab', 'tickets'] }, k.ref, k.venue, k.provider, k.seats, 'ticket tickets event movie concert show');
  for (const e of v.events ?? []) if (liveEvent(e)) add({ key: `ev${e.id}`, id: e.id, section: 'today', route: 'calendar', kind: e.allDay ? 'Event' : 'Meeting', title: e.title, sub: [e.location?.split(',')[0], e.organizer].filter(Boolean).join(' · ') || 'calendar', when: localParts(e.start).date }, e.location, e.organizer, e.notes, 'meeting calendar event invite');
  for (const h of v.holdings) add({ key: `h${h.id}`, id: h.id, section: 'investments', kind: h.assetClass === 'mutual_fund' ? 'Mutual fund' : h.assetClass === 'equity' ? 'Stock' : 'Holding', title: h.name, sub: h.folio ? `Folio ${h.folio}` : h.isin ?? '', tab: ['navras.investTab', 'holdings'] }, h.isin, h.symbol, h.folio, h.platform, h.assetClass.replace('_', ' '), h.assetClass === 'equity' ? 'stock share' : '');
  return out.slice(0, max);
}

/** Open the screen (and tab) an item lives on; screens pick the item up via takeFocus. */
export function focusOn(hit: SearchHit) {
  if (hit.tab) sessionStorage.setItem(hit.tab[0], hit.tab[1]);
  sessionStorage.setItem('navras.focus', hit.id);
}
export function takeFocus<T extends { id: string }>(list: T[]): T | null {
  const id = sessionStorage.getItem('navras.focus');
  if (!id) return null;
  const hit = list.find(x => x.id === id);
  if (hit) sessionStorage.removeItem('navras.focus');
  return hit ?? null;
}
