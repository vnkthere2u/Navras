// Navras domain model. Everything here lives only inside the encrypted on-device vault.

export type SectionId =
  | 'today' | 'money' | 'investments' | 'bills' | 'subscriptions'
  | 'travel' | 'health' | 'people' | 'notes' | 'orders';

export type Provider = 'gmail' | 'outlook' | 'yahoo' | 'icloud' | 'zoho' | 'rediff' | 'other';

export type MailboxStatus = 'pending' | 'live' | 'silent' | 'revoked';

export interface Mailbox {
  id: string;
  provider: Provider;
  address: string;            // the user's own address, e.g. me@gmail.com (local only)
  label: string;              // "Personal", "Old Gmail"...
  alias: string;              // relay address, e.g. q8m2ta@in.navras.app
  relayToken?: string;        // bearer token for pulling ciphertext
  privateKeyJwk?: JsonWebKey; // per-mailbox ECDH private key (never leaves vault)
  mode: 'auto' | 'manual';    // manual = Yahoo free tier (user forwards selected mails)
  status: MailboxStatus;
  createdAt: string;
  lastItemAt?: string;
  itemCount: number;
  verification?: { code?: string; link?: string; at: string };
  relay?: { received: number; last?: string; rejected?: number; reason?: string; checkedAt: string };   // what reached the server
  recent?: { at: string; subject: string; from?: string; outcome: string }[];                          // last mails processed on this phone
  connected?: { via: 'gmail-api' | 'gmail-script' | 'google'; forwarding: 'accepted' | 'pending'; filter: boolean; at: string; account?: string; calendar?: boolean; error?: string };
  gmail?: { since: number; done: string[]; calHash?: string; calAt?: number; qv?: number };   // read straight from Gmail on this phone: where it is up to
  calendarAt?: string;        // last Google Calendar sync received from this inbox's Navras Connect
  calendarAsked?: string;     // when Add Google Calendar was completed (waiting for the first sync)
  confirmedLink?: string;     // Gmail verification link the user confirmed (a new link = Gmail wants it again)
  setup?: string[];           // setup-wizard steps the user has finished (syncs across devices)
  sample?: boolean;
}

export interface SourceRef {
  mailboxId?: string;         // which inbox it came from (provenance)
  channel: 'email' | 'share' | 'manual' | 'calendar' | 'demo';
  sender?: string;
  subject?: string;
  messageId?: string;
  receivedAt?: string;
  sample?: boolean;           // demo / test-lab data, shown with a SAMPLE tag
}

export interface Base {
  id: string; source: SourceRef; createdAt: string; remindTime?: string /* HH:MM; blank = morning brief time */
  sharedBy?: string;          // added from someone else's share: their name ("Vinayak") — shown as "Vinayak's …"
  sharedRef?: string;         // the sender's own id for it, so a re-share updates instead of duplicating
}
/** "Vinayak's " for items added from someone's share, else "". */
export const ownerOf = (x: { sharedBy?: string }) => (x.sharedBy ? `${x.sharedBy}'s ` : '');
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly';

export interface Card extends Base {
  kind: 'credit_card' | 'bank' | 'loan' | 'wallet';
  institution: string;
  currency?: string;
  last4?: string;
  limit?: number;
  outstanding?: number;
  minDue?: number;
  dueDate?: string;
  statementDate?: string;
  paid?: boolean;
}

export interface Bill extends Base {
  payee: string;
  currency?: string;
  category: 'utility' | 'insurance' | 'loan' | 'rent' | 'tax' | 'education' | 'other';
  amount?: number;
  dueDate?: string;
  paid?: boolean;
  paidBy?: 'you' | 'mail';   // who marked it paid (repairs never undo your own taps)
  recurring?: Repeat;
  until?: string;             // repeating bill ends on (e.g. lease end)
  reference?: string;
}

export interface Subscription extends Base {
  merchant: string;
  plan?: string;
  amount?: number;
  currency?: string;
  validTill?: string;         // access valid until (from the email, or estimated)
  validEstimated?: boolean;   // true when computed from last charge + cycle
  autoRenew?: boolean;
  cycle: 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'unknown';
  lastCharged?: string;
  renewsOn?: string;
  store?: 'google_play' | 'app_store' | 'direct';
  active: boolean;
  /** Earlier paid periods, newest first (kept when a renewal arrives). */
  history?: { from?: string; to?: string; amount?: number; currency?: string }[];
}

export interface Holding extends Base {
  assetClass: 'mutual_fund' | 'equity' | 'etf' | 'gold' | 'bond' | 'nps' | 'deposit';
  name: string;
  isin?: string;
  schemeCode?: string;
  symbol?: string;
  platform?: string;          // AMC / broker / depository
  units: number;
  invested: number;
  price?: number;
  pricedAt?: string;
  transactions?: { date: string; amount: number; units?: number; kind?: string }[]; // negative = outflow, for XIRR
  folio?: string;
  costUnknown?: boolean;      // statement gave units but no cost — gain shown as —
  asOf?: string;              // statement date the units are valid for
  prevPrice?: number;         // previous close / previous NAV — for the day's change
  prevPricedAt?: string;
  priceSrc?: 'market';        // price came from the daily market file (not a statement or sample)
}

export interface Trip extends Base {
  mode: 'flight' | 'train' | 'bus' | 'hotel' | 'event';
  title: string;              // "BLR → DEL" or hotel name
  carrier?: string;
  number?: string;            // flight/train no
  pnr?: string;
  from?: string;
  to?: string;
  start: string;
  end?: string;
  seat?: string;
  checkInUrl?: string;
  // Full booking detail (flights): filled from the booking email and its PDF itinerary/receipt.
  legs?: FlightLeg[];
  passengers?: { name: string; eticket?: string; etickets?: string[]; seat?: string; age?: number; gender?: string; status?: string; bookedStatus?: string }[];
  baggage?: { cabin?: string; checked?: string; personal?: string };
  parsedV?: number;           // version of the ticket reader that last read the attached files
  sourceText?: string;        // text the booking was read from (email body + ticket PDFs), kept encrypted so later reader fixes can re-read it
  bookingNo?: string;         // travel-site booking / itinerary number
  provider?: string;          // airline or travel site that sent it
  amount?: number;
  currency?: string;
  status?: 'confirmed' | 'changed' | 'cancelled';
  updates?: { at: string; note: string }[];   // what later emails changed
  files?: { blobId: string; name: string; mime: string }[];   // e-tickets, itinerary, invoice from the emails (encrypted)
  codes?: EntryCodeRef[];     // boarding-pass / ticket codes, decoded from the pass and drawn again
}

export interface FlightLeg {
  from: string;               // IATA code
  to: string;
  fromName?: string;          // airport name as printed
  toName?: string;
  depart: string;             // local wall time at the departure airport, YYYY-MM-DDTHH:MM
  arrive?: string;            // local wall time at the arrival airport
  carrier?: string;
  number?: string;            // EY221
  cabin?: string;
  aircraft?: string;
  fromTerminal?: string;
  toTerminal?: string;
  seat?: string;
  meal?: string;              // "Meal", "No meals", …
  pnr?: string;               // when each direction has its own airline reference
  etickets?: string[];        // e-ticket numbers for this journey, when out and back are separate tickets
  baggage?: { cabin?: string; checked?: string; personal?: string };   // allowance on this flight (airlines differ out and back)
  quota?: string;             // train: General, Tatkal, Ladies…
  distanceKm?: number;        // train
  minutes?: number;           // block time, time-zone aware
  cancelled?: boolean;
}

export interface Medicine extends Base {
  name: string;
  dose?: string;
  times: string[];            // custom clock times (HH:MM)
  slots?: MealSlot[];         // meal-relative times, resolved with the profile's meal times
  days?: number[];            // 0=Sun … 6=Sat; empty/undefined = every day            // "08:00", "21:00"
  startDate: string;
  endDate?: string;
  withFood?: 'before' | 'after' | 'any';
  stock?: number;             // tablets left
  taken: Record<string, string[]>; // date -> times taken
}

export interface Person extends Base {
  name: string;
  relation?: string;
  birthday?: string;          // YYYY-MM-DD or --MM-DD
  anniversary?: string;
  phone?: string;
  wishedFor?: string;         // occurrence (YYYY-MM-DD) already wished — hidden from Today
}

/** Tickets for a movie, concert, show, match or attraction (kept under Travel → Tickets). */
/** An entry code (QR, Aztec, PDF417…) decoded from a ticket or pass and drawn again from its content. */
export interface EntryCodeRef { blobId: string; name: string; mime: string; label?: string; text?: string; format?: string; checked?: boolean }

export interface EventTicket extends Base {
  kind: 'movie' | 'concert' | 'show' | 'sports' | 'attraction' | 'other';
  title: string;              // the movie or event
  provider?: string;          // Star Cinemas, Platinumlist…
  venue?: string;
  start?: string;             // local wall time YYYY-MM-DDTHH:MM (or YYYY-MM-DD)
  seats?: string;
  quantity?: number;
  ref?: string;               // booking / order number
  ticketsAt?: 'email' | 'attachment' | 'app' | 'later';
  ticketsApp?: string;        // e.g. "Platinumlist app"
  qr?: { blobId: string; name: string; mime: string };   // the entry QR code from the email (encrypted)
  codes?: EntryCodeRef[];   // one entry code per ticket (PDF pages, photos)
  category?: string;          // "Grandstand A - Section 4", "Adult 13+"
  doors?: string;             // doors open HH:MM (when it differs from the start)
  holder?: string;            // the name printed on the ticket
  files?: { blobId: string; name: string; mime: string }[];
  amount?: number;
  currency?: string;
  status?: 'confirmed' | 'cancelled';
}

/** A calendar event: from Google Calendar (read-only sync) or a meeting invite (.ics). */
export interface CalEvent extends Base {
  key: string;                // uid, Google's occurrence id, or uid|recurrence-id
  uid: string;
  title: string;
  start: string;              // ISO UTC instant, or YYYY-MM-DD when all-day
  end?: string;
  allDay?: boolean;
  location?: string;
  link?: string;              // Meet / Zoom / Teams link
  organizer?: string;
  response?: 'accepted' | 'declined' | 'tentative' | 'needs-action';
  status: 'confirmed' | 'tentative' | 'cancelled';
  seq?: number;
  alarmMins?: number;         // the event's own reminder (minutes before)
  rrule?: string;             // repeating invite
  exdates?: string[];
  origin: 'google' | 'invite';
  notes?: string;
  hidden?: boolean;           // removed from Navras by the user (kept so a later sync doesn't bring it back)
  series?: string;            // Google's id of the repeating event this is one occurrence of
}

/** A card/document someone shared with you (read-only). Files are stored encrypted. */
export interface SharedItem extends Base {
  kind: string;
  title: string;
  subtitle?: string;
  from?: string;
  fields: [string, string][];
  files: { blobId: string; name: string; mime: string }[];
  sharedAt: string;
  record?: Record<string, unknown>;   // the item itself, so it can be added to your own Navras
  addedAs?: string;           // id of the copy you added (with reminders)
}

/** Insurance policy (Notes → Insurance). */
export interface Policy extends Base {
  kind: 'health' | 'life' | 'term' | 'motor' | 'home' | 'travel' | 'other';
  insurer: string;
  policyNo?: string;
  insured?: string;           // who is covered
  sumInsured?: number;
  sumInsuredCurrency?: string; // when the cover is in another currency than the premium (travel: cover in USD, premium in ₹)
  premium?: number;
  paidOn?: string;            // premium paid (from the payment confirmation)
  ref?: string;               // booking / transaction reference the broker uses
  frequency?: 'yearly' | 'half-yearly' | 'quarterly' | 'monthly' | 'single';
  currency?: string;
  start?: string;
  renewal?: string;           // next premium / renewal / expiry date
  nominee?: string;
  agent?: string;             // agent or helpline
  extra?: { label: string; value: string }[];
  file?: { blobId: string; name: string; mime: string };
  readV?: number;             // version of the reader that last checked it against its file
}

/** Fixed / recurring deposit (Investments → Deposits). */
export interface Deposit extends Base {
  kind: 'fd' | 'rd' | 'other';
  bank: string;
  accountNo?: string;
  principal: number;          // FD amount, or RD monthly instalment
  rate?: number;              // % a year
  start: string;
  maturity: string;
  maturityAmount?: number;    // as printed on the receipt (else estimated)
  payout?: 'cumulative' | 'monthly' | 'quarterly';
  nominee?: string;
  currency?: string;
  closed?: boolean;
}

/** Loan with EMIs (Investments → Loans). */
export interface Loan extends Base {
  kind: 'home' | 'car' | 'personal' | 'education' | 'gold' | 'other';
  lender: string;
  accountNo?: string;
  principal: number;
  rate: number;               // % a year
  tenureMonths: number;
  firstEmi: string;           // date of the first EMI; later EMIs fall on the same day each month
  emi?: number;               // as per the lender (else calculated)
  currency?: string;
  closed?: boolean;
  fromNow?: boolean;          // entered as "what's left now": principal = outstanding, tenure = EMIs left, firstEmi = next EMI
}

/** An identity document kept in the vault (passport, Aadhaar, Emirates ID, licence, …). */
export interface IdDoc extends Base {
  type: string;               // typed by the user ("Passport", "Emirates ID", …)
  number?: string;
  name?: string;              // full name as printed on the ID
  validFrom?: string;
  validTo?: string;
  extra?: { label: string; value: string }[];
  file?: { blobId: string; name: string; mime: string };   // encrypted copy of the scan/PDF
}

export interface Note extends Base {
  title: string;
  body: string;
  pinned?: boolean;
  remindAt?: string;
  done?: boolean;
  color?: 'plain' | 'amber' | 'sky' | 'rose' | 'emerald' | 'violet';
  expiry?: string;            // for documents: passport, licence, policy
  repeat?: Repeat;            // reminder repeats (rent, SIP, quarterly tax…)
  until?: string;             // last date a repeating reminder runs (optional)
  before?: number[];          // also remind this many days before (e.g. [3, 1])
  files?: { blobId: string; name: string; mime: string }[];   // documents kept from an email (encrypted)
}

export interface SenderProfile {
  sender: string;             // domain or address
  decision: 'track' | 'ignore';
  section?: SectionId;
  pdfPasswordPattern?: string;
  pdfPassword?: string;       // literal password the user gave for this sender's PDFs (vault-encrypted)
}

export interface PendingItem {
  id: string;
  source: SourceRef;
  section: SectionId;
  summary: string;
  confidence: number;
  entity: { type: EntityType; data: any };
  missing?: string[];         // fields we could not find; user fills them in Review
  docText?: string;           // text read from the attached PDF (kept only while in Review, to check what was read)
  note?: string;              // what happened while reading (e.g. the attached PDF couldn't be read)
  locked?: { blobId: string; filename: string; sender: string; rule?: string; ruleJson?: string; tried?: number }; // password-protected PDF waiting for the user
  checked?: boolean;          // already re-read by Navras's engine (Review clean-up)
}

export type EntityType = 'card' | 'bill' | 'subscription' | 'holding' | 'trip' | 'person' | 'note' | 'order' | 'ticket' | 'policy' | 'iddoc' | 'locked';

export type MealSlot = 'wake' | 'before_breakfast' | 'after_breakfast' | 'before_lunch' | 'after_lunch' | 'before_dinner' | 'after_dinner' | 'bedtime';

export interface MealTimes { wake: string; breakfast: string; lunch: string; dinner: string; bedtime: string; beforeMins: number; afterMins: number }

export type OrderStatus = 'ordered' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'returned' | 'refunded' | 'delayed';

export interface Order extends Base {
  merchant: string;
  orderId?: string;
  items: string;
  status: OrderStatus;
  statusAt: string;
  expected?: string;          // expected delivery date (YYYY-MM-DD)
  courier?: string;
  trackingNo?: string;
  trackUrl?: string;
  amount?: number;
  currency?: string;
  kind?: 'shopping' | 'food' | 'grocery' | 'parcel';
  history: { status: OrderStatus; at: string; note?: string }[];
}

export interface CycleData {
  periods: { start: string; end?: string }[];   // logged periods (YYYY-MM-DD)
  cycleLength?: number;       // user override, else learned from history
  periodLength?: number;
  remind?: boolean;           // discreet reminder before the expected start
  skipped?: string[];         // expected starts the user marked as missed/skipped
}

export interface SosContact { id: string; name: string; phone: string; relation?: string }

export type Gender = 'female' | 'male' | 'other';

export interface IdentityProfile {
  fullName?: string;
  gender?: Gender;
  pan?: string;
  dob?: string;               // YYYY-MM-DD
  mobileLast4?: string;
  mobiles?: string[];          // every mobile number (or last 4) the user has
  cardLast4s?: string[];
  customerIds?: string[];
}

export interface TickerItem { id: string; label: string; unit?: string; dp: number; price?: number; prev?: number; at?: string }

export interface Settings {
  relayUrl?: string;
  googleClientId?: string;    // OAuth client for one-tap Gmail setup (public value)
  mealTimes?: MealTimes;
  sosEnabled?: boolean;
  newMailAlerts?: boolean;    // phone notification when email arrives and for each update (default on)
  remindersOff?: boolean;
  festiveOff?: boolean;       // seasonal touches (December – 6 January) turned off     // the person turned locked-phone reminders off themselves (otherwise they are always on)
  tourDone?: boolean;
  appInstalled?: boolean;     // user marked the home-screen app as installed (setup step 1)
  ticker?: { on: boolean; ids: string[] };   // market strip on Today (off by default)
  tourReplay?: boolean;       // user asked to see the tour again         // the one-time guided tour was finished or skipped
  theme?: string;
  relayDomain: string;
  morningBriefTime: string;
  /** Voice input language/accent ('auto' = from the phone). */
  voiceLang?: string;
  /** Display currency: other currencies are shown with their equivalent in this one. */
  currency: string;
  demo: boolean;
  /** Sections the user switched off (kept, still filled from mail, just not shown). Today is always on. */
  hiddenSections?: SectionId[];
  /** false right after sign-up until the section picker is answered; undefined for older vaults. */
  sectionsPicked?: boolean;
}

/** Something an email added or changed, kept as a history the user can look back on. */
export interface UpdateEntry {
  id: string;
  at: string;                                 // when Navras processed it
  kind: 'new' | 'changed' | 'paid' | 'status' | 'cancelled' | 'review';
  route: string;                              // screen to open (a section id, or 'inbox' for Review)
  itemId?: string;                            // item to bring into view on that screen
  tab?: [string, string];                     // sessionStorage key/value for the screen's tab
  title: string;
  detail?: string;
  from?: string;                              // sender / inbox it came from
  seen?: boolean;                             // dismissed from Today (still kept in the history)
}

export interface VaultData {
  version: 1;
  mailboxes: Mailbox[];
  cards: Card[];
  bills: Bill[];
  subscriptions: Subscription[];
  holdings: Holding[];
  trips: Trip[];
  medicines: Medicine[];
  people: Person[];
  notes: Note[];
  ids?: IdDoc[];
  shared?: SharedItem[];      // read-only items others shared with you
  policies?: Policy[];
  deposits?: Deposit[];
  loans?: Loan[];
  senders: SenderProfile[];
  pending: PendingItem[];
  ignored?: PendingItem[];    // ignored items (and mail from ignored senders), kept 90 days so they can be restored
  seenMessageIds: string[];
  identity: IdentityProfile;
  settings: Settings;
  log: { at: string; text: string; kind: 'info' | 'blocked' | 'error' }[];
  updates?: UpdateEntry[];
  history: { date: string; value: number; invested: number }[]; // daily portfolio snapshots
  prices?: { day: string; at: string; nav?: string; eq?: string };   // market day last refreshed for (once a day, after close)
  fx?: { inrPer: Record<string, number>; at: string; source: 'live' | 'fallback' };
  ticker?: { at: string; items: TickerItem[] };
  migrations?: string[];
  learned?: Record<string, import('./knowledge').DomainKnowledge>;   // company formats this phone learned (labels only)
  closedHoldings?: Holding[];  // sold out / not yet bought (units ≤ 0) but with transactions: kept, not shown
  queueDone?: string[];                 // shared/uploaded files already read and saved (queue keys)
  calendarHiddenSeries?: string[];   // repeating calendar events removed from Navras (every repeat stays removed)
  calendarKeepSeries?: string[];     // repeating events where only one occurrence was removed
  recheck?: { q: string; days: number }[];   // Gmail searches to read again once (mail filed wrongly by an older version; already-read mail is skipped)
  recollect?: number;         // days of mail to collect again from Google (set when items were forgotten for a re-read)      // one-time data repairs already applied
  sync?: { id: string; token: string; key: string; rev?: string; lastSync?: string; error?: string };   // linked devices (this device's copy of the link)
  orders?: Order[];
  events?: CalEvent[];
  tickets?: EventTicket[];
  cycle?: CycleData;
  sos?: { contacts: SosContact[]; message?: string; lastUsed?: string };
  admin?: { code?: string; alertsOnThisPhone?: boolean; lastUsage?: { bytes: number; at: string; limitBytes: number; pct: number; blocked: boolean } };
  push?: { deviceId: string; token: string; endpoint?: string; enabled: boolean; lastSync?: string; checkedAt?: string; pending?: number; lastSent?: number; note?: string };
}
