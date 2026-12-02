// OTP / authentication firewall. Runs on-device BEFORE anything is stored.
// Anything that looks like an authentication message is destroyed unread.

const AUTH_PHRASES = [
  /\bOTP\b/i,
  /one[\s-]?time[\s-]?(pass(word|code)?|pin|code)/i,
  /verification\s+code/i,
  /security\s+code/i,
  /login\s+code/i,
  /sign[\s-]?in\s+code/i,
  /authenticat(ion|e)\s+code/i,
  /\b2FA\b|two[\s-]factor/i,
  /password\s+reset|reset\s+(your\s+)?password|forgot\s+(your\s+)?password/i,
  /magic\s+link|sign[\s-]?in\s+link|login\s+link/i,
  /do\s+not\s+share\s+(this|it|the)/i,
  /never\s+share\s+(this|your)/i,
  /new\s+(device|sign[\s-]?in|login)\s+(detected|alert)/i,
  // Hindi / transliterated
  /ओटीपी|सत्यापन\s*कोड|एक\s*बार\s*का\s*पासवर्ड/,
  /\bOTP\s*hai\b|\bOTP\s*ko\b/i
];

// A short numeric code sitting next to "code/OTP/PIN" language.
const CODE_NEAR_KEYWORD = /(code|otp|pin|passcode)[^\n]{0,40}?\b\d{4,8}\b|\b\d{4,8}\b[^\n]{0,40}?(is your|as your|code|otp)/i;

// Known provider forwarding-verification mails are handled separately (whitelisted) because they
// carry a confirmation code the user needs during mailbox setup.
const FORWARDING_VERIFICATION = [
  { from: /forwarding-noreply@google\.com/i, subject: /forwarding confirmation/i },
  { from: /@(outlook|microsoft|live|hotmail)\.com/i, subject: /forward(ing)? (address|verification|confirm)/i },
  { from: /@zoho\./i, subject: /forward/i },
  { from: /@(icloud|apple)\.com/i, subject: /forward/i }
];

export interface FirewallInput { from?: string; subject?: string; text?: string }

export function isForwardingVerification(m: FirewallInput): boolean {
  return FORWARDING_VERIFICATION.some(r => r.from.test(m.from ?? '') && r.subject.test(m.subject ?? ''));
}

export function extractVerification(m: FirewallInput): { code?: string; link?: string } {
  const text = `${m.subject ?? ''}\n${m.text ?? ''}`;
  const code = text.match(/(?:confirmation|verification)\s+code[:\s#]*([0-9]{6,10})/i)?.[1] ?? text.match(/\(#?([0-9]{6,10})\)/)?.[1];
  const link = (m.text ?? '').match(/https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s<>"]+/i)?.[0]
    ?? (m.text ?? '').match(/https:\/\/[^\s<>"]*(?:verify|confirm)[^\s<>"]*/i)?.[0];
  return { code, link };
}

export interface FirewallVerdict { blocked: boolean; reason?: string; redact?: boolean }

const SHIPMENT = /out for delivery|\bdelivered\b|\bshipped\b|dispatched|arriving|on (?:its|the) way|your (?:order|package|parcel|shipment)|courier|delivery (?:agent|partner|executive|boy)/i;
const ACCOUNT_AUTH = /sign[\s-]?in|log[\s-]?in|password|verify your (?:account|email|identity)|account (?:access|recovery)|two[\s-]factor|\b2FA\b|new device|security alert/i;

/** Order/shipment mail whose only "OTP" is the one you hand to the delivery agent. */
export function isDeliveryMail(m: FirewallInput): boolean {
  const all = `${m.subject ?? ''}\n${stripWarnings(m.text ?? '').slice(0, 2500)}`;
  return SHIPMENT.test(all) && !ACCOUNT_AUTH.test(all);
}

/** Replace any code that sits next to OTP/code/PIN wording with dots, so it is never stored. */
export function redactCodes(s: string | undefined): string | undefined {
  if (!s) return s;
  return s
    .replace(/(otp|one[\s-]?time[\s-]?(?:password|code|pin)|delivery (?:code|pin)|\bcode\b|\bpin\b)([^\d\n]{0,40}?)(\d{4,8})\b/gi, '$1$2••••')
    .replace(/\b(\d{4,8})(\s*(?:is|as) (?:your|the) [^\n]{0,25}(?:otp|code|pin))/gi, '••••$2');
}

/** Remove safety-warning sentences ("we will never ask for your OTP", "do not share your password"). */
export function stripWarnings(s: string): string {
  return s.replace(/[^.\n!]*\b(?:never|not|don'?t|won'?t|will not|do not|beware|fraud|scam|stay alert|caution|disclaimer)\b[^.\n!]*\b(?:otp|one[\s-]?time|password|pin|cvv|verification code)\b[^.\n!]*[.!\n]?/gi, ' ')
    .replace(/[^.\n!]*\b(?:otp|password|pin|cvv)\b[^.\n!]*\b(?:never|not|don'?t|won'?t|fraud|scam)\b[^.\n!]*[.!\n]?/gi, ' ');
}

export function otpFirewall(m: FirewallInput): FirewallVerdict {
  if (isForwardingVerification(m)) return { blocked: false };
  const subject = m.subject ?? '';
  // Only inspect the first ~1500 chars of body: auth mails put the code up top, while long
  // statements may mention "OTP" in boilerplate footers ("never share your OTP").
  const head = stripWarnings(m.text ?? '').slice(0, 1500);
  // Delivery OTPs ("share OTP 4821 with the delivery agent"): keep the order update, drop the code.
  if (isDeliveryMail(m) && (AUTH_PHRASES.some(re => re.test(subject) || re.test(head)) || CODE_NEAR_KEYWORD.test(subject + '\n' + head))) {
    return { blocked: false, redact: true, reason: 'delivery code redacted' };
  }
  for (const re of AUTH_PHRASES) {
    if (re.test(subject)) return { blocked: true, reason: `subject matched ${re.source}` };
  }
  const statementLike = /statement|invoice|receipt|e-?ticket|itinerary|booking|policy|contract note|consolidated account/i.test(subject);
  if (!statementLike) {
    for (const re of AUTH_PHRASES) if (re.test(head)) return { blocked: true, reason: `body matched ${re.source}` };
  }
  if (CODE_NEAR_KEYWORD.test(subject) || (!statementLike && CODE_NEAR_KEYWORD.test(head))) {
    return { blocked: true, reason: 'numeric code next to auth keyword' };
  }
  return { blocked: false };
}
