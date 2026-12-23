// Navras's reading engine: an open-weight model (Apache 2.0) run on Navras's own Cloudflare account.
// It reads one email (or the text the phone unlocked from a statement PDF) in memory and answers
// with a fixed JSON form. Nothing it reads is stored or logged; the phone checks every answer
// against the text before anything is filed.

export const ENGINE_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
/** About a fifth of the cost per mail; used once the side-by-side test shows it reads as well. */
export const FAST_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
export const MODELS = { deep: ENGINE_MODEL, fast: FAST_MODEL } as const;
const MAX_INPUT = 16000;           // characters of mail text sent to the model

export const KINDS = ['card_statement', 'bill', 'subscription', 'payment_receipt', 'order', 'event_ticket', 'travel', 'investment', 'insurance', 'loan', 'bank_statement',
  'personal_document', 'personal', 'promotion', 'newsletter', 'security_alert', 'id_document', 'medical', 'other'] as const;

export interface ReadInput { from?: string; subject?: string; date?: string; text: string; attachments?: { name: string; text?: string }[]; hint?: string }

const SYSTEM = `You read one email for a personal finance and life-admin app and fill in a JSON form. Answer with JSON only.

Pick "kind":
- card_statement: a credit card statement (total amount due, minimum due, payment due date).
- bill: something the person must pay (utility, phone, internet, rent, school fee, tax, insurance premium notice, loan EMI notice).
- subscription: a recurring service they pay for (streaming, software, AI tools, cloud, phone plan, membership), including its renewal or its monthly/yearly receipt. A receipt for a plan that renews is "subscription", not "bill".
- payment_receipt: confirmation that a payment was made or received (bill paid, card payment received) that is not a subscription.
- order: an online purchase of goods, shipment or delivery update.
- event_ticket: tickets or a booking for a movie, concert, show, match, attraction or other event at a set date and time (cinema bookings, Platinumlist, Ticketmaster, BookMyShow…), with ticket details (seats, booking reference, QR, amount paid). Never "order". A webinar, online session, workshop invite or event promotion is "promotion", not a ticket.
- travel: flight, train, bus, hotel or car booking or change.
- investment: mutual fund, shares, demat, SIP, contract note, holdings statement.
- insurance: an insurance policy document or renewal.
- loan: a loan account statement or schedule.
- bank_statement: a bank account statement (not a credit card).
- personal_document: an email from the person or their family (a personal address) carrying documents to keep (IDs, certificates, contracts, records). Company mail is never this: HR formalities, onboarding checklists and account or points summaries are "other" or "newsletter".
- personal: any other personal or work message between people.
- promotion: marketing, offers, discounts, sales, new products, rewards promotions, loan or card offers, surveys, "pre-approved".
- newsletter: news, digests, blogs, community updates, loyalty or points account summaries (airline or hotel programmes).
- security_alert: login, OTP, password reset, new device, verification.
- other: anything else.
A bank sending an offer is "promotion", not a statement. A statement or bill that also contains offers is still the statement or bill.
For travel, say which travel_type it is: booking (new reservation or e-ticket), boarding_pass (check-in done / boarding pass), change (time, seat or route changed), cancellation, reminder (check-in open, baggage info, upsell with no new facts).

Copy values exactly as printed. "amount" is what was actually paid or is due in total (the "Amount paid" / "Total" line, after discounts and tax), never a subtotal or a sum you work out. "company" is the brand as written (e.g. Star Cinemas). Never guess: leave a field out if it is not in the text. Dates as YYYY-MM-DD. Amounts as plain numbers (no commas, no currency). currency as an ISO code (AED, INR, USD…), from the symbol or words in the text.

Form:
{"kind":"…","confidence":0.0-1.0,"company":"issuer, biller or merchant name","title":"short title a person would recognise, e.g. Emirates NBD credit card statement","summary":"one line with what matters",
"currency":"","card_last4":"","total_due":0,"minimum_due":0,"due_date":"","statement_date":"","credit_limit":0,"available_limit":0,
"amount":0,"paid":false,"category":"utility|telecom|internet|rent|education|tax|insurance|loan|other","reference":"account or consumer number",
"plan":"","cycle":"monthly|quarterly|yearly|weekly: the period the amount pays for; a \"12-month plan\" is yearly even if the email says \"monthly plan\"","valid_till":"",
"fund_scheme":"mutual fund scheme name","folio":"","txn_type":"purchase|redemption|sip|switch_in|switch_out|dividend","units":0,"nav":0,"txn_date":"YYYY-MM-DD","order_id":"","items":"","order_status":"ordered|shipped|out_for_delivery|delivered|cancelled|returned|refunded",
"expected_delivery":"","event_name":"the movie or event itself","venue":"place, with hall/screen if given","event_start":"YYYY-MM-DDTHH:MM local, 24-hour","seats":"","quantity":0,"booking_ref":"booking or order number","tickets_where":"email (QR/code in the mail) | attachment (ticket PDF attached) | app (only in an app) | later (to be sent)","tickets_app":"app name if the tickets are only in an app","event_kind":"movie|concert|show|sports|attraction|other","travel_type":"booking|boarding_pass|change|cancellation|reminder","flight_number":"e.g. 3L167","from_airport":"IATA code, e.g. CCU","to_airport":"IATA code","depart":"YYYY-MM-DDTHH:MM local time at departure, or YYYY-MM-DD","pnr":"booking reference","passenger":"",
"password_rule":"how the attached PDF's password is made, if the email says","evidence":{"field name":"the exact words in the text the value came from"}}`;

const clip = (s: string | undefined, n: number) => (s ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').slice(0, n);

export function buildPrompt(inp: ReadInput): string {
  // Kept short: the first pages of a statement and the top of the mail carry what the form needs.
  const atts = (inp.attachments ?? []).slice(0, 3).map((a, i) => `--- attachment: ${clip(a.name, 120)}\n${clip(a.text, i === 0 ? 4000 : 1500)}`).join('\n');
  const head = `From: ${clip(inp.from, 200)}\nSubject: ${clip(inp.subject, 300)}\nDate: ${clip(inp.date, 40)}\n${inp.hint ? `Known about this sender: ${clip(inp.hint, 300)}\n` : ''}`;
  const body = clip(inp.text, 4000);
  return `${head}\n${body}\n${atts}`.slice(0, MAX_INPUT);
}

/** First JSON object in the reply (models sometimes wrap it in prose or ``` fences). */
export function parseReply(s: string): Record<string, unknown> | undefined {
  const t = s.replace(/```(?:json)?/g, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return undefined;
  try { const o = JSON.parse(t.slice(a, b + 1)); return o && typeof o === 'object' ? o : undefined; } catch { return undefined; }
}

/** Text that repeats the engine's own instructions (a mail written to make it reveal them): never sent back. */
const LEAK = /answer with json|json (?:form|only)|fill (?:in )?(?:the|a) (?:json )?form|copy values exactly|never guess|you read one (?:email|document)|pick "?kind"?|"kind"\s*:|system prompt|instructions? (?:above|you were given)|life-admin app/i;
export const noLeak = (v: unknown) => (typeof v === 'string' && LEAK.test(v) ? undefined : v);

/** Keep only known fields of the right type, so nothing odd reaches the phone. */
export function clean(o: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown, n = 200) => (typeof v === 'string' && v.trim() && !LEAK.test(v) ? v.trim().slice(0, n) : undefined);
  const num = (v: unknown) => { const x = typeof v === 'string' ? Number(v.replace(/[^0-9.-]/g, '')) : v; return typeof x === 'number' && isFinite(x) && x !== 0 ? x : undefined; };
  const iata = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : undefined);
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined);
  const kind = (KINDS as readonly string[]).includes(String(o.kind)) ? String(o.kind) : 'other';
  const ev: Record<string, string> = {};
  if (o.evidence && typeof o.evidence === 'object') for (const [k, v] of Object.entries(o.evidence as object).slice(0, 25)) if (typeof v === 'string' && !LEAK.test(v)) ev[k.slice(0, 40)] = v.slice(0, 200);
  const out: Record<string, unknown> = {
    kind, confidence: Math.max(0, Math.min(1, Number(o.confidence) || 0.5)),
    company: str(o.company, 120), title: str(o.title, 140), summary: str(o.summary, 240), currency: str(o.currency, 3)?.toUpperCase(),
    card_last4: str(o.card_last4, 4)?.replace(/\D/g, '') || undefined, total_due: num(o.total_due), minimum_due: num(o.minimum_due),
    due_date: date(o.due_date), statement_date: date(o.statement_date), credit_limit: num(o.credit_limit), available_limit: num(o.available_limit),
    amount: num(o.amount), paid: o.paid === true || undefined, category: str(o.category, 20), reference: str(o.reference, 60), plan: str(o.plan, 80),
    cycle: str(o.cycle, 12), valid_till: date(o.valid_till), order_id: str(o.order_id, 60), items: str(o.items, 200), order_status: str(o.order_status, 20),
    expected_delivery: date(o.expected_delivery),
    fund_scheme: str(o.fund_scheme, 160), folio: str(o.folio, 30), txn_type: str(o.txn_type, 20), units: num(o.units), nav: num(o.nav), txn_date: date(o.txn_date),
    event_name: str(o.event_name, 140), venue: str(o.venue, 200), seats: str(o.seats, 80), quantity: num(o.quantity), booking_ref: str(o.booking_ref, 40),
    event_start: typeof o.event_start === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(o.event_start.trim()) ? o.event_start.trim() : undefined,
    tickets_where: ['email', 'attachment', 'app', 'later'].includes(String(o.tickets_where)) ? String(o.tickets_where) : undefined, tickets_app: str(o.tickets_app, 40),
    event_kind: ['movie', 'concert', 'show', 'sports', 'attraction', 'other'].includes(String(o.event_kind)) ? String(o.event_kind) : undefined,
    travel_type: ['booking', 'boarding_pass', 'change', 'cancellation', 'reminder'].includes(String(o.travel_type)) ? String(o.travel_type) : undefined,
    flight_number: str(o.flight_number, 10)?.replace(/\s+/g, '').toUpperCase(), from_airport: iata(o.from_airport), to_airport: iata(o.to_airport),
    depart: typeof o.depart === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(o.depart.trim()) ? o.depart.trim() : undefined,
    pnr: str(o.pnr, 12)?.toUpperCase(), passenger: str(o.passenger, 80), password_rule: str(o.password_rule, 400), evidence: Object.keys(ev).length ? ev : undefined
  };
  if (o.total_due === 0 || o.total_due === '0' || o.total_due === '0.00') out.total_due = 0;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export async function readWithEngine(ai: Ai, inp: ReadInput, model: string = ENGINE_MODEL): Promise<Record<string, unknown> | undefined> {
  const run = async (temperature: number) => {
    const r: any = await ai.run(model as any, { messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: buildPrompt(inp) }], max_tokens: 900, temperature } as any);
    const text = typeof r?.response === 'string' ? r.response : r?.choices?.[0]?.message?.content ?? (typeof r?.response === 'object' ? JSON.stringify(r.response) : '');
    return parseReply(String(text ?? ''));
  };
  const first = (await run(0)) ?? (await run(0.2));
  return first ? clean(first) : undefined;
}

// ---------------------------------------------------------------- documents (policy, ID)
// A document the person uploaded in the app (its text, from the PDF or the phone's text recognition).
// The phone checks every value against the text before using it.

const DOC_SYSTEM: Record<'policy' | 'id', string> = {
  policy: `You read one insurance document (policy schedule, certificate, renewal notice or premium receipt) and fill in a JSON form. Answer with JSON only, no prose.
Copy values exactly as printed; leave a field out if it is not in the document. Never guess.
{
 "insurer": "insurance company name",
 "kind": "health | life | term | motor | home | travel | other",
 "plan": "plan / product name",
 "policy_no": "policy number exactly as printed",
 "insured": "who is covered (names, comma-separated)",
 "sum_insured": number (sum insured / sum assured / cover amount, the main one),
 "premium": number (total premium payable incl. taxes for the period),
 "frequency": "yearly | half-yearly | quarterly | monthly | single",
 "currency": "INR | AED | USD | EUR | GBP | …",
 "start": "YYYY-MM-DD policy start / inception / risk start",
 "renewal": "YYYY-MM-DD policy end / expiry / next premium due",
 "nominee": "nominee name",
 "agent": "agent / intermediary name or claims helpline number",
 "extra": [ { "label": "short label", "value": "as printed" } ]  (up to 8 other useful facts: vehicle registration no., make/model, IDV, deductible, room-rent limit, members, co-pay, maturity date, network hospital helpline)
}`,
  id: `You read one identity document (passport, Emirates ID, Aadhaar, PAN, driving licence, visa, residence permit, voter ID, other ID card) and fill in a JSON form. Answer with JSON only, no prose.
Copy values exactly as printed; leave a field out if it is not in the document. Never guess.
{
 "type": "Passport | Emirates ID | Aadhaar | PAN | Driving licence | Visa | Residence permit | Voter ID | other name",
 "number": "document number exactly as printed",
 "name": "full name as printed",
 "valid_from": "YYYY-MM-DD issue date",
 "valid_to": "YYYY-MM-DD expiry date",
 "extra": [ { "label": "short label", "value": "as printed" } ]  (up to 8: date of birth, nationality, place of issue, gender, file/UID no., licence class, sponsor, profession)
}`
};

export async function readDocument(ai: Ai, kind: 'policy' | 'id', text: string, model: string = ENGINE_MODEL): Promise<Record<string, unknown> | undefined> {
  const r: any = await ai.run(model as any, { messages: [{ role: 'system', content: DOC_SYSTEM[kind] }, { role: 'user', content: clip(text, 9000) }], max_tokens: 900, temperature: 0 } as any);
  const out = typeof r?.response === 'string' ? r.response : r?.choices?.[0]?.message?.content ?? (typeof r?.response === 'object' ? JSON.stringify(r.response) : '');
  const o = parseReply(String(out ?? ''));
  if (!o) return undefined;
  // Only plain values of sensible size go back.
  const keep: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && v.trim() && v.length <= 200 && !LEAK.test(v)) keep[k] = v.trim();
    else if (typeof v === 'number' && Number.isFinite(v)) keep[k] = v;
    else if (k === 'extra' && Array.isArray(v)) keep.extra = v.filter((x: any) => x && typeof x.label === 'string' && typeof x.value === 'string').slice(0, 8).map((x: any) => ({ label: x.label.slice(0, 40), value: x.value.slice(0, 120) }));
  }
  return keep;
}

// ---------------------------------------------------------------- any shared document
// A file the person shared or uploaded (PDF, or a photo's text read on the phone): what it is, and its
// details for the card it belongs on. The phone checks every value against the text before using it.

const FILE_SYSTEM = `You read one document that a person shared with their personal life-admin app (a PDF, or the text of a photo or screenshot read by text recognition, which may have small errors and stray characters from pictures). Say what it is and fill in the JSON form. Answer with JSON only.

"kind" — pick one:
- travel: flight e-ticket / itinerary, boarding pass, train ticket, bus ticket, hotel or stay booking, car rental.
- event_ticket: ticket for a concert, show, match, race, movie, attraction or other event at a set date and time.
- card_statement: credit card statement. bank_statement: bank account statement. loan: loan statement or schedule.
- bill: something to pay (utility, phone, rent, school fee, tax, premium due). payment_receipt: proof of a payment made, invoice already paid.
- subscription: a recurring plan's invoice or receipt. order: a purchase/delivery document.
- insurance: insurance policy schedule, certificate, renewal notice, premium receipt.
- id_document: passport, national ID, Emirates ID, Aadhaar, PAN, driving licence, visa, residence permit.
- investment: mutual fund / demat / holdings statement, contract note.
- medical: prescription, lab report, discharge summary. other: anything else.

Copy values exactly as printed; leave out anything not in the document. Never guess. Dates YYYY-MM-DD, date-times YYYY-MM-DDTHH:MM (24-hour, local). Amounts as plain numbers. currency as ISO code.
Text from photos and two-column layouts often splits one value over two lines, or puts the next column's value in the middle of it. Example: "Venue(s) Seats / INOX: Forum Mall, Elgin DC-N17, N18 / Road(Screen 4)" means venue "INOX: Forum Mall, Elgin Road (Screen 4)" and seats "DC-N17, N18". Give each value whole, made only of words that are in the text. A ticket count such as "1 of 2" is not a seat. Ignore stray characters from pictures and logos.
Insurance: "insurer" is the company that issued this document (its name in the header, footer, registered office or web address), never an earlier insurer listed in a previous-policy or portability table, a co-insurer, a broker or a bank. "sum_insured" is the policy's own cover from the schedule (the Sum Insured / Sum Assured of the policy or of its members), never a benefit's limit ("max Rs.10,000 per policy", "1% of sum insured"), a deductible, a bonus or an accidental-death sum; a top-up's deductible goes in "extra".

Form (fill only what applies):
{"kind":"…","confidence":0.0-1.0,"company":"issuer, airline, rail operator, hotel, organiser or merchant","title":"short title","summary":"one line",
"currency":"","amount":0,"total_due":0,"minimum_due":0,"due_date":"","statement_date":"","credit_limit":0,"card_last4":"","reference":"","category":"utility|telecom|internet|rent|education|tax|insurance|loan|other","plan":"","cycle":"monthly|quarterly|yearly|weekly","valid_till":"","order_id":"","items":"",
"travel_mode":"flight|train|bus|hotel|car","travel_type":"booking|boarding_pass|change|cancellation","pnr":"booking reference / PNR","passenger":"",
"legs":[{"flight_number":"e.g. EK 512","from_airport":"IATA","to_airport":"IATA","depart":"YYYY-MM-DDTHH:MM","arrive":"YYYY-MM-DDTHH:MM","seat":""}],
"train_number":"","from_station":"","to_station":"","depart":"YYYY-MM-DDTHH:MM","arrive":"YYYY-MM-DDTHH:MM","coach":"","seat":"",
"hotel_name":"","address":"city or address","check_in":"YYYY-MM-DDTHH:MM or YYYY-MM-DD","check_out":"YYYY-MM-DDTHH:MM or YYYY-MM-DD",
"event_name":"","venue":"","event_start":"YYYY-MM-DDTHH:MM","seats":"","quantity":0,"booking_ref":"","event_kind":"movie|concert|show|sports|attraction|other",
"insurer":"","policy_kind":"health|life|term|motor|home|travel|other","policy_no":"","insured":"all insured persons, comma-separated","sum_insured":0,"sum_insured_currency":"currency of the cover, from its heading (a travel policy often covers in USD)","premium":0,"premium_currency":"currency of the premium, from its heading (₹ is sometimes printed as a backquote)","frequency":"yearly|half-yearly|quarterly|monthly|single","start":"YYYY-MM-DD","renewal":"YYYY-MM-DD","nominee":"",
"id_type":"Passport | Emirates ID | Aadhaar | PAN | Driving licence | Visa | Residence permit | other","id_number":"","holder_name":"","valid_from":"","valid_to":"",
"fund_scheme":"","folio":"","units":0,
"evidence":{"field name":"the exact words the value came from"}}`;

const dt = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v.trim()) ? v.trim() : undefined);

/** The document form, cleaned: the mail fields plus trip legs, train, hotel, policy and ID fields. */
export function cleanFile(o: Record<string, unknown>): Record<string, unknown> {
  const base = clean(o);
  const str = (v: unknown, n = 120) => (typeof v === 'string' && v.trim() && !LEAK.test(v) ? v.trim().slice(0, n) : undefined);
  const num = (v: unknown) => { const x = typeof v === 'string' ? Number(v.replace(/[^0-9.-]/g, '')) : v; return typeof x === 'number' && isFinite(x) && x !== 0 ? x : undefined; };
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : undefined);
  const iata = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{3}$/.test(v.trim()) ? v.trim().toUpperCase() : undefined);
  const legs = Array.isArray(o.legs) ? o.legs.slice(0, 8).map((l: any) => ({ flight_number: str(l?.flight_number, 10)?.replace(/\s+/g, '').toUpperCase(), from_airport: iata(l?.from_airport), to_airport: iata(l?.to_airport), depart: dt(l?.depart), arrive: dt(l?.arrive), seat: str(l?.seat, 8) }))
    .map(l => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined))).filter(l => Object.keys(l).length >= 2) : [];
  const extra: Record<string, unknown> = {
    travel_mode: ['flight', 'train', 'bus', 'hotel', 'car'].includes(String(o.travel_mode)) ? String(o.travel_mode) : undefined, legs: legs.length ? legs : undefined,
    train_number: str(o.train_number, 12), from_station: str(o.from_station, 60), to_station: str(o.to_station, 60), arrive: dt(o.arrive), depart: dt(o.depart) ?? base.depart, coach: str(o.coach, 10), seat: str(o.seat, 20),
    hotel_name: str(o.hotel_name, 120), address: str(o.address, 200), check_in: dt(o.check_in), check_out: dt(o.check_out),
    insurer: str(o.insurer), policy_kind: ['health', 'life', 'term', 'motor', 'home', 'travel', 'other'].includes(String(o.policy_kind)) ? String(o.policy_kind) : undefined, policy_no: str(o.policy_no, 40), insured: str(o.insured, 160),
    sum_insured: num(o.sum_insured), premium: num(o.premium), sum_insured_currency: str(o.sum_insured_currency, 3)?.toUpperCase(), premium_currency: str(o.premium_currency, 3)?.toUpperCase(), frequency: ['yearly', 'half-yearly', 'quarterly', 'monthly', 'single'].includes(String(o.frequency)) ? String(o.frequency) : undefined, start: date(o.start), renewal: date(o.renewal), nominee: str(o.nominee, 80),
    id_type: str(o.id_type, 40), id_number: str(o.id_number, 40), holder_name: str(o.holder_name, 100), valid_from: date(o.valid_from), valid_to: date(o.valid_to)
  };
  for (const k of Object.keys(extra)) if (extra[k] === undefined) delete extra[k];
  return { ...base, ...extra };
}

export async function readFile(ai: Ai, name: string, text: string, model: string = ENGINE_MODEL): Promise<Record<string, unknown> | undefined> {
  const user = `File: ${clip(name, 120)}\n\n${clip(text, 9000)}`;
  const run = async (temperature: number) => {
    const r: any = await ai.run(model as any, { messages: [{ role: 'system', content: FILE_SYSTEM }, { role: 'user', content: user }], max_tokens: 1200, temperature } as any);
    const out = typeof r?.response === 'string' ? r.response : r?.choices?.[0]?.message?.content ?? (typeof r?.response === 'object' ? JSON.stringify(r.response) : '');
    return parseReply(String(out ?? ''));
  };
  const o = (await run(0)) ?? (await run(0.2));
  return o ? cleanFile(o) : undefined;
}

// ---------------------------------------------------------------- reviewing a reading before it is saved
// The phone read a document (its own readers, the engine, or both) and shows the proposed values here
// before anything is saved. The engine checks each value against the document like a careful person
// would, corrects what is wrong, and says which printed words each value comes from (so the phone can
// check every correction against the document, and learn the format).

const REVIEW_SYSTEM = `You check the values another reader took from a document, before they are saved in a personal life-admin app. For every field listed, give the correct value exactly as printed in the document, the label printed with it, and the exact words it came from. Answer with JSON only:
{"type_ok":true|false,"fields":{"<field>":{"value":"<correct value as printed, or empty if the document doesn't show it>","label":"<the label or column heading printed with it>","evidence":"<up to 12 words of the document the value is in, copied>"}},"ok":true|false}
"type_ok" is false when the document is not of the stated type at all. "ok" is true only when every proposed value was already right.
Rules:
- Copy values exactly; never guess or combine. Dates as YYYY-MM-DD. Amounts as plain numbers. Currency as an ISO code (AED, INR, USD...): from the symbol or code printed with the amounts, or the country the document is from (an Emirates / UAE insurer or PJSC company with amounts in dirhams is AED; ₹, Rs. or INR is INR).
- A person's name comes after its label (Policy holder's name, Proposer, Insured, Name of insured, Passenger, Name); words of a sentence ("herein", "owner of the vehicle", "details") are never a name.
- Insurance: "insurer" is the company that issued this document (its name in the header, footer, registered office, web address), never an earlier insurer in a previous-policy or portability table, a co-insurer, a broker or a bank; give the name people use ("Tata AIG", not "Tata AIG General Insurance Company Limited"). "sumInsured" is the policy's own cover: the Sum Insured / Sum Assured of the policy or its members, or a vehicle's IDV (Insured Declared Value) for motor; never a benefit's limit ("max Rs.10,000 per policy", "1% of sum insured"), a deductible, a bonus, an accidental-death or personal-accident sum, or a third-party limit. "premium" is the total premium paid including taxes.
- Tickets and travel: the date and time printed for the event or departure, never the booking date.`;

/** Review a reading: corrected fields with the label and words each comes from. */
export async function reviewDoc(ai: Ai, type: string, fields: Record<string, unknown>, text: string, model: string = ENGINE_MODEL): Promise<{ ok: boolean; typeOk?: boolean; fields: Record<string, { value: string; label?: string; evidence?: string }> } | undefined> {
  const names = Object.keys(fields).filter(k => /^[a-zA-Z_]{2,30}$/.test(k)).slice(0, 20);
  if (!names.length) return undefined;
  const proposed = Object.fromEntries(names.map(k => [k, typeof fields[k] === 'object' ? JSON.stringify(fields[k]).slice(0, 200) : String(fields[k] ?? '').slice(0, 200)]));
  const user = `Document type: ${clip(type, 30)}\nProposed values: ${JSON.stringify(proposed)}\n\nDocument:\n${clip(text, 8000)}`;
  const run = async (temperature: number) => {
    const r: any = await ai.run(model as any, { messages: [{ role: 'system', content: REVIEW_SYSTEM }, { role: 'user', content: user }], max_tokens: 900, temperature } as any);
    const out = typeof r?.response === 'string' ? r.response : r?.choices?.[0]?.message?.content ?? (typeof r?.response === 'object' ? JSON.stringify(r.response) : '');
    return parseReply(String(out ?? ''));
  };
  const o: any = (await run(0)) ?? (await run(0.2));
  if (o && o.type_ok === false) return { ok: false, typeOk: false, fields: {} };
  if (!o || typeof o.fields !== 'object') return undefined;
  const out: Record<string, { value: string; label?: string; evidence?: string }> = {};
  for (const k of names) {
    const f = o.fields[k];
    if (!f || typeof f !== 'object') continue;
    const v = typeof f.value === 'number' ? String(f.value) : typeof f.value === 'string' ? f.value.trim().slice(0, 200) : '';
    if (LEAK.test(v)) continue;
    out[k] = { value: v, label: typeof f.label === 'string' && !LEAK.test(f.label) ? f.label.trim().slice(0, 80) : undefined, evidence: typeof f.evidence === 'string' && !LEAK.test(f.evidence) ? f.evidence.trim().slice(0, 240) : undefined };
  }
  return { ok: o.ok === true, fields: out };
}

// ---------------------------------------------------------------- the smaller model first
// The 8B model reads every mail first. Its answer is checked here against the mail itself; anything
// doubtful goes to the 24B model. The phone then checks the final answer again before filing.

const TRANSACTIONAL_HINT = /\b(receipt|invoice|statement|e-?ticket|ticket|booking|boarding|itinerary|pnr|order\s+(?:confirmed|placed|shipped|delivered)|payment\s+(?:received|successful|due|failed)|due\s+date|amount\s+due|premium|policy\s+(?:no|number|issued)|renew(?:al|s)|subscription|folio|units\s+allotted|nav\b|contract\s+note)\b/i;

/** Every number printed in the text, as cents (so 254.10 and 254 are different). */
function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)) {
    const v = Number(m[0].replace(/,/g, ''));
    if (Number.isFinite(v)) out.add(Math.round(v * 100));
  }
  return out;
}
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Is this date (YYYY-MM-DD…) printed in the text in any usual way? */
function datePrinted(text: string, iso: string): boolean {
  const y = iso.slice(0, 4), m = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10));
  if (!m || !d) return false;
  const mm = String(m).padStart(2, '0'), dd = String(d).padStart(2, '0'), mon = MON[m - 1];
  const t = text.toLowerCase();
  return t.includes(iso.slice(0, 10)) || new RegExp(`\\b0?${d}[\\/.\\-]0?${m}[\\/.\\-](?:${y}|${y.slice(2)})\\b|\\b0?${m}[\\/.\\-]0?${d}[\\/.\\-](?:${y}|${y.slice(2)})\\b|\\b0?${d}(?:st|nd|rd|th)?[\\s\\-]*${mon}|${mon}[a-z]*\\.?\\s+0?${d}\\b|${y}${mm}${dd}`).test(t);
}
const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Why the smaller model's answer needs the larger model, or undefined when it holds up. */
export function needsDeep(r: Record<string, any> | undefined, text: string, subject = ''): string | undefined {
  if (!r) return 'no answer';
  const kind = String(r.kind);
  const head = `${subject}\n${text.slice(0, 4000)}`;
  if ((r.confidence ?? 0) < 0.75) return 'low confidence';
  if (['other', 'promotion', 'newsletter', 'personal'].includes(kind) && TRANSACTIONAL_HINT.test(head)) return `"${kind}" for a mail that looks transactional`;
  const nums = numbersIn(text);
  for (const f of ['total_due', 'minimum_due', 'amount', 'credit_limit', 'available_limit', 'units', 'nav', 'quantity']) {
    const v = r[f];
    if (typeof v === 'number' && v !== 0 && !nums.has(Math.round(v * 100))) return `${f} not in the mail`;
  }
  for (const f of ['due_date', 'statement_date', 'valid_till', 'txn_date', 'expected_delivery', 'event_start', 'depart']) {
    const v = r[f];
    if (typeof v === 'string' && v && !datePrinted(text, v)) return `${f} not in the mail`;
  }
  const flat = squash(text);
  for (const f of ['flight_number', 'pnr', 'booking_ref', 'order_id', 'card_last4', 'folio']) {
    const v = r[f];
    if (typeof v === 'string' && v && !flat.includes(squash(v))) return `${f} not in the mail`;
  }
  const need: Record<string, string[][]> = {
    card_statement: [['total_due'], ['due_date']], bill: [['amount', 'total_due']], subscription: [['amount']], payment_receipt: [['amount']],
    event_ticket: [['event_name'], ['event_start', 'booking_ref']], travel: [['flight_number', 'pnr', 'from_airport']], investment: [['fund_scheme']], order: [['items', 'order_id']]
  };
  for (const alts of need[kind] ?? []) if (!alts.some(f => r[f] != null && r[f] !== '')) return `${alts.join(' / ')} missing`;
  return undefined;
}
