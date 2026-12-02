// Navras domain model. Everything here lives only inside the encrypted on-device vault.

export type SectionId =
  | 'today' | 'money' | 'investments' | 'bills' | 'subscriptions'
  | 'travel' | 'health' | 'people' | 'notes';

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

export interface Base { id: string; source: SourceRef; createdAt: string }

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
  recurring?: 'monthly' | 'quarterly' | 'yearly' | 'none';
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
}

export interface Medicine extends Base {
  name: string;
  dose?: string;
  times: string[];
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
}

export interface Note extends Base {
  title: string;
  body: string;
  pinned?: boolean;
  remindAt?: string;
  done?: boolean;
  color?: 'plain' | 'amber' | 'sky' | 'rose' | 'emerald' | 'violet';
  expiry?: string;            // for documents: passport, licence, policy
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
  locked?: { blobId: string; filename: string; sender: string }; // password-protected PDF waiting for the user
}

export type EntityType = 'card' | 'bill' | 'subscription' | 'holding' | 'trip' | 'person' | 'note' | 'locked';

export interface IdentityProfile {
  fullName?: string;
  pan?: string;
  dob?: string;               // YYYY-MM-DD
  mobileLast4?: string;
  cardLast4s?: string[];
  customerIds?: string[];
}

export interface Settings {
  relayUrl?: string;
  relayDomain: string;
  morningBriefTime: string;
  currency: 'INR';
  demo: boolean;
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
  senders: SenderProfile[];
  pending: PendingItem[];
  seenMessageIds: string[];
  identity: IdentityProfile;
  settings: Settings;
  log: { at: string; text: string; kind: 'info' | 'blocked' | 'error' }[];
  history: { date: string; value: number; invested: number }[]; // daily portfolio snapshots
  fx?: { inrPer: Record<string, number>; at: string; source: 'live' | 'fallback' };
  push?: { deviceId: string; token: string; endpoint?: string; enabled: boolean; lastSync?: string };
}
