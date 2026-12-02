// RFC 822 parsing (postal-mime) + unwrapping of manually forwarded mail, so that a Yahoo user
// forwarding "Fwd: Your statement" still gets attributed to the real issuer.

import PostalMime from 'postal-mime';

export interface ParsedMail {
  messageId?: string;
  from?: string;
  to?: string;
  subject: string;
  date?: string;
  text: string;
  html?: string;
  attachments: { filename: string; mimeType: string; content: Uint8Array }[];
  forwardedBy?: string;   // set when we unwrapped a manual forward
}

const toBytes = (c: ArrayBuffer | Uint8Array | string): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c);

const htmlToText = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8377;|&#x20b9;/gi, '₹').replace(/&[a-z]+;/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

const addr = (a: any): string | undefined => {
  if (!a) return undefined;
  if (Array.isArray(a)) return addr(a[0]);
  return a.name ? `${a.name} <${a.address ?? ''}>` : a.address;
};

export async function parseMime(raw: Uint8Array | string): Promise<ParsedMail[]> {
  const email: any = await PostalMime.parse(raw as any);
  const base: ParsedMail = {
    messageId: email.messageId,
    from: addr(email.from),
    to: addr(email.to),
    subject: email.subject ?? '',
    date: email.date ? new Date(email.date).toISOString() : undefined,
    text: email.text ?? (email.html ? htmlToText(email.html) : ''),
    html: email.html,
    attachments: []
  };
  const out: ParsedMail[] = [];
  // Forward-as-attachment (several messages selected and forwarded at once) → each becomes an item.
  for (const a of email.attachments ?? []) {
    if (a.mimeType === 'message/rfc822' || /\.eml$/i.test(a.filename ?? '')) {
      const inner = await parseMime(toBytes(a.content));
      inner.forEach(m => (m.forwardedBy = base.from));
      out.push(...inner);
    } else {
      base.attachments.push({ filename: a.filename ?? 'attachment', mimeType: a.mimeType, content: toBytes(a.content) });
    }
  }
  const unwrapped = unwrapInlineForward(base);
  if (unwrapped || out.length === 0 || base.attachments.length || base.text.trim().length > 40) out.unshift(unwrapped ?? base);
  return out;
}

/** Detect "---------- Forwarded message ---------" (Gmail/Yahoo/Outlook styles) and lift original headers. */
export function unwrapInlineForward(m: ParsedMail): ParsedMail | undefined {
  if (!/^\s*(fwd?|fw)\s*:/i.test(m.subject) && !/forwarded message|original message|begin forwarded message/i.test(m.text)) return undefined;
  const marker = m.text.search(/-{2,}\s*(forwarded|original)\s+message\s*-{2,}|begin forwarded message:/i);
  if (marker < 0) return undefined;
  const block = m.text.slice(marker);
  const from = block.match(/^\s*from:\s*(.+)$/im)?.[1]?.trim();
  const subject = block.match(/^\s*subject:\s*(.+)$/im)?.[1]?.trim();
  const date = block.match(/^\s*(?:date|sent):\s*(.+)$/im)?.[1]?.trim();
  if (!from) return undefined;
  const bodyStart = block.search(/\n\s*\n/);
  let parsedDate: string | undefined;
  if (date) { const d = new Date(date.replace(/ at /, ' ')); if (!isNaN(+d)) parsedDate = d.toISOString(); }
  return {
    ...m,
    from,
    subject: subject ?? m.subject.replace(/^\s*(fwd?|fw)\s*:\s*/i, ''),
    date: parsedDate ?? m.date,
    text: bodyStart > 0 ? block.slice(bodyStart).trim() : block,
    forwardedBy: m.from
  };
}

export { htmlToText };
