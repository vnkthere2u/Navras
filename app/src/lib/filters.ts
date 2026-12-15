// Provider-specific forwarding rules. Sender-agnostic: we filter by *intent* (what the mail is
// about) and explicitly exclude authentication mail, so any bank/airline/merchant is captured.

import type { Provider } from './types';

export const INTENT_TERMS = [
  'statement', 'invoice', 'receipt', '"payment due"', '"amount due"', '"due date"', 'renewal', 'subscription',
  '"auto-debit"', 'mandate', 'premium', 'EMI', 'booking', '"e-ticket"', 'itinerary', 'PNR', 'reservation',
  '"boarding pass"', '"tax invoice"', '"contract note"', 'folio', 'NAV', '"order confirmation"',
  'shipped', 'dispatched', 'shipment', '"out for delivery"', 'delivered', '"on its way"', '"on the way"', '"order placed"', 'order', 'tracking', 'arriving',
  'appointment', '"lab report"', 'prescription', 'bill'
];

export const EXCLUDE_TERMS = [
  'OTP', '"one time password"', '"verification code"', '"security code"', '"login code"',
  '"sign-in"', '"password reset"', '"reset your password"', '"do not share"'
];

// Exclusions apply to the SUBJECT only: many statements and order mails carry body warnings like
// "we never ask for your OTP". Real OTP mails that slip through are destroyed on the phone.
/** Gmail's own Promotions / Social / Forums tabs never hold statements or bills: never forwarded. */
export const NOT_BULK = ' -category:promotions -category:social -category:forums';
const subjectExclusions = () => `-subject:(${EXCLUDE_TERMS.join(' OR ')})`;

export function gmailQuery(ignoredSenders: string[] = []): string {
  const ex = subjectExclusions();
  const ign = ignoredSenders.length ? ` -from:(${ignoredSenders.join(' OR ')})` : '';
  return `{${INTENT_TERMS.join(' ')}} ${ex}${NOT_BULK}${ign}`;
}

/** Shipment updates often include a delivery OTP, so this rule only excludes account-login mail. */
export function gmailOrdersQuery(ignoredSenders: string[] = []): string {
  const ign = ignoredSenders.length ? ` -from:(${ignoredSenders.join(' OR ')})` : '';
  return `{"out for delivery" delivered shipped dispatched shipment "on its way" "on the way" "order placed" "arriving today" "your order" "your package"} -subject:("sign-in" OR "sign in" OR password OR "verification code" OR "login code" OR "new device")${NOT_BULK}${ign}`;
}

export function gmailPdfQuery(ignoredSenders: string[] = []): string {
  const ex = subjectExclusions();
  const ign = ignoredSenders.length ? ` -from:(${ignoredSenders.join(' OR ')})` : '';
  return `has:attachment filename:pdf ${ex}${NOT_BULK}${ign}`;
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&apos;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Gmail → Settings → Filters and Blocked Addresses → Import filters. */
export function gmailFilterXml(alias: string, ignoredSenders: string[] = []): string {
  const entry = (q: string) => `  <entry>
    <category term='filter'></category>
    <title>Navras</title>
    <content></content>
    <apps:property name='hasTheWord' value='${xmlEsc(q)}'/>
    <apps:property name='forwardTo' value='${xmlEsc(alias)}'/>
    <apps:property name='sizeOperator' value='s_sl'/>
    <apps:property name='sizeUnit' value='s_smb'/>
  </entry>`;
  return `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns='http://www.w3.org/2005/Atom' xmlns:apps='http://schemas.google.com/apps/2006'>
  <title>Navras forwarding filters</title>
${entry(gmailQuery(ignoredSenders))}
${entry(gmailPdfQuery(ignoredSenders))}
${entry(gmailOrdersQuery(ignoredSenders))}
</feed>
`;
}

/** Outlook / iCloud / Zoho rules accept keyword lists rather than a query language. */
export const RULE_KEYWORDS = INTENT_TERMS.map(t => t.replace(/"/g, ''));
export const RULE_EXCEPTIONS = EXCLUDE_TERMS.map(t => t.replace(/"/g, ''));

/** Yahoo Mail search (free tier cannot auto-forward): user runs this search, selects, forwards. */
export function yahooSearch(): string {
  return 'statement OR invoice OR receipt OR "payment due" OR renewal OR subscription OR premium OR booking OR "e-ticket" OR PNR OR folio OR bill OR shipped OR shipment OR dispatched OR delivered OR "out for delivery" OR "on the way" OR "order placed"';
}

export interface ProviderGuide {
  provider: Provider;
  name: string;
  autoForward: 'yes' | 'plus-only' | 'unverified';
  color: string;
  settingsUrl?: string;
  steps: string[];
  note?: string;
  iosNote?: string;           // shown on iPhone/iPad only
}

export const PROVIDERS: ProviderGuide[] = [
  {
    provider: 'gmail', name: 'Gmail', autoForward: 'yes', color: '#EA4335',
    settingsUrl: 'https://mail.google.com/mail/u/0/#settings/fwdandpop',
    steps: [
      'Open Gmail settings → "Forwarding and POP/IMAP" → Add a forwarding address → paste your Navras address.',
      'Gmail sends a confirmation to Navras — the code appears here automatically. Paste it back into Gmail.',
      'Settings → "Filters and Blocked Addresses" → Import filters → choose the Navras filter file → tick "Apply" → Create.',
      'Leave "Forwarding" itself OFF — only the filter forwards, so nothing else ever leaves your inbox.'
    ],
    note: 'On a phone, open Gmail in the browser and choose "Desktop version" — filter import is not in the Gmail app.',
    iosNote: 'iPhone (Safari or Chrome — both use Apple’s engine): Gmail asks you to sign in again in a pop-up, which iPhone browsers block or open as a disconnected tab, so the screen goes blank. Fix: (1) Turn pop-ups on — Safari: iPhone Settings → Apps → Safari → Block Pop-ups OFF; Chrome: ⋯ → Settings → Content Settings → Block Pop-ups OFF. (2) If a blank tab appears after signing in, close it and return to the Gmail tab. (3) Tap "Add a forwarding address" again — you are now freshly signed in, so "Proceed" appears directly. If it still fails, do this one step on any computer or Android phone; everything else works on the iPhone.',
  },
  {
    provider: 'outlook', name: 'Outlook / Hotmail', autoForward: 'yes', color: '#0A64D8',
    settingsUrl: 'https://outlook.live.com/mail/0/options/mail/rules',
    steps: [
      'Outlook settings → Mail → Rules → Add new rule, name it "Navras".',
      'Condition: "Subject or body includes" → paste the keyword list.',
      'Action: "Forward to" → your Navras address.',
      'Exception: "Subject or body includes" → paste the exclusion list (OTP, verification code…). Save.'
    ],
    note: 'Microsoft blocks forwarding on some new or flagged accounts. If the rule will not save, use manual forwarding.'
  },
  {
    provider: 'yahoo', name: 'Yahoo Mail', autoForward: 'plus-only', color: '#6001D2',
    settingsUrl: 'https://mail.yahoo.com/',
    steps: [
      'Yahoo Mail Plus: Settings → More settings → Mailboxes → Forwarding → your Navras address. Navras’ on-phone firewall drops OTP mail.',
      'Free Yahoo: tap "Copy Yahoo search", paste into the Yahoo Mail search bar.',
      'Select the matching mails (statements, bills, tickets) → Forward → your Navras address. You can select many and forward them together.',
      'Navras reminds you every Sunday to do a 1-minute Yahoo sweep.'
    ],
    note: 'Free Yahoo accounts lost automatic forwarding in 2021, so this account uses the manual Yahoo sweep.'
  },
  {
    provider: 'icloud', name: 'iCloud Mail', autoForward: 'yes', color: '#3693F3',
    settingsUrl: 'https://www.icloud.com/mail/',
    steps: [
      'icloud.com/mail → Settings (gear) → Rules → Add a rule.',
      'If a message "contains" → pick a keyword (create one rule per main keyword: statement, invoice, receipt, booking, renewal).',
      'Then "Forward to" → your Navras address.'
    ]
  },
  {
    provider: 'zoho', name: 'Zoho Mail', autoForward: 'yes', color: '#E42527',
    settingsUrl: 'https://mail.zoho.in/zm/#settings/filters',
    steps: [
      'Settings → Mail Forwarding → add your Navras address and confirm (code appears here).',
      'Settings → Filters → New filter: "Subject contains any of" the keyword list, excluding the exclusion list.',
      'Action: Forward to → your Navras address.'
    ]
  },
  {
    provider: 'rediff', name: 'Rediffmail', autoForward: 'unverified', color: '#D7141A',
    steps: [
      'Open Rediffmail → Settings → look for "Filters" or "Auto forward".',
      'If filter-based forwarding is available, forward the keyword list to your Navras address.',
      'Otherwise, forward statements manually — Navras unwraps forwarded mail automatically.'
    ],
    note: 'Not verified yet — tell us what you find.'
  },
  {
    provider: 'other', name: 'Other email', autoForward: 'unverified', color: '#64748B',
    steps: [
      'Look for Rules / Filters in your mail settings.',
      'Create a rule: subject or body contains the keyword list → forward to your Navras address.',
      'No rules? Forward important mails manually — any time, any number.'
    ]
  }
];

export const providerGuide = (p: Provider) => PROVIDERS.find(g => g.provider === p) ?? PROVIDERS[PROVIDERS.length - 1];

export function guessProvider(address: string): Provider {
  const d = address.split('@')[1]?.toLowerCase() ?? '';
  if (/gmail|googlemail/.test(d)) return 'gmail';
  if (/outlook|hotmail|live|msn/.test(d)) return 'outlook';
  if (/yahoo|ymail|rocketmail/.test(d)) return 'yahoo';
  if (/icloud|me\.com|mac\.com/.test(d)) return 'icloud';
  if (/zoho/.test(d)) return 'zoho';
  if (/rediff/.test(d)) return 'rediff';
  return 'other';
}
