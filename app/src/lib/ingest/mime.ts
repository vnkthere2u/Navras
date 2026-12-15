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
  attachments: { filename: string; mimeType: string; content: Uint8Array; contentId?: string }[];
  forwardedBy?: string;   // set when we unwrapped a manual forward
}

const toBytes = (c: ArrayBuffer | Uint8Array | string): Uint8Array =>
  typeof c === 'string' ? new TextEncoder().encode(c) : c instanceof Uint8Array ? c : new Uint8Array(c);

const htmlToText = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '   ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#8377;|&#x20b9;/gi, '₹').replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&').replace(/&[a-z]+;/g, ' ')
    .replace(/[ \t]{3,}/g, '\u0001').replace(/[ \t]+/g, ' ').replace(/ ?\u0001 ?/g, '   ')
    .replace(/^[ \t]+|[ \t]+$/gm, '').replace(/\n\s*\n+/g, '\n').trim();

/** Many HTML emails carry a stub plain-text part ("View this email in your browser").
 *  Use the HTML's text whenever it carries more of the content (amounts, dates). */
export function bestText(text: string | undefined, html: string | undefined): string {
  if (!html) return text ?? '';
  const h = htmlToText(html);
  if (!text?.trim()) return h;
  const weight = (s: string) => (s.match(/\d[\d,.]*\d|\d/g)?.length ?? 0) + s.length / 400;
  return weight(h) > weight(text) * 1.15 ? h : text;
}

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
    text: bestText(email.text, email.html),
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
      base.attachments.push({ filename: a.filename ?? 'attachment', mimeType: a.mimeType, content: toBytes(a.content), contentId: (a as { contentId?: string }).contentId?.replace(/^<|>$/g, '') || undefined });
    }
  }
  const unwrapped = unwrapInlineForward(base);
  if (unwrapped || out.length === 0 || base.attachments.length || base.text.trim().length > 40) out.unshift(unwrapped ?? base);
  return out;
}

const emailIn = (s: string) => s.match(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/)?.[0]?.toLowerCase();

/** One header block of a forward: "From: … / Date: … / Subject: …" (Gmail, Outlook, Apple, Yahoo). */
function headerAt(text: string, at: number) {
  const block = text.slice(at, at + 1200);
  let block2 = block;
  const line = (k: string) => block2.match(new RegExp(`^[\\s>*]*${k}\\s*:\\s*(.+)$`, 'im'))?.[1]?.replace(/\*/g, '').trim();
  const fromRaw = line('from');
  if (!fromRaw) return undefined;
  const addr = emailIn(fromRaw);
  const name = fromRaw.replace(/<?mailto:[^>\s]*>?/gi, '').replace(/[<\[(]?[\w.+'-]+@[\w-]+(?:\.[\w-]+)+[>\])]?/g, '').replace(/["']/g, '').trim();
  const from = addr ? (name ? `${name} <${addr}>` : `<${addr}>`) : fromRaw;
  // The header ends at the first blank line after the From: line.
  const fromAt = block.search(/^[\s>*]*from\s*:/im);
  const blank = block.slice(Math.max(0, fromAt)).search(/\r?\n[ \t>]*\r?\n/);
  const headerEnd = blank < 0 ? block.length : Math.max(0, fromAt) + blank;
  block2 = block.slice(0, headerEnd);
  return { from, addr, subject: line('subject'), date: line('(?:date|sent)'), bodyAt: at + headerEnd };
}

/** Find every forwarded/quoted header in the mail and return the deepest original sender. */
export function unwrapInlineForward(m: ParsedMail): ParsedMail | undefined {
  const looksForwarded = /^\s*(fwd?|fw|tr|wg)\s*:/i.test(m.subject) || /forwarded message|original message|begin forwarded message|wrote:/i.test(m.text + (m.html ?? ''));
  if (!looksForwarded) return undefined;
  const sources = [m.text, m.html ? htmlToText(m.html) : ''].filter(Boolean);
  const self = emailIn(m.from ?? '');
  for (const text of sources) {
    const markers = [...text.matchAll(/-{2,}\s*(?:forwarded|original)\s+message\s*-{2,}|begin forwarded message:|^\s*from:\s*\*?[^\n]*@[^\n]*$/gim)].map(x => x.index!);
    const heads = markers.map(i => headerAt(text, i)).filter((h): h is NonNullable<ReturnType<typeof headerAt>> => !!h);
    // "On <date>, Name <addr> wrote:" (Gmail reply-style quote)
    for (const w of text.matchAll(/^On .{6,80}?,\s*(.+?)\s*<([^>]+@[^>]+)>\s*wrote:\s*$/gim)) heads.push({ from: `${w[1]} <${w[2].toLowerCase()}>`, addr: w[2].toLowerCase(), subject: undefined, date: undefined, bodyAt: w.index! + w[0].length });
    // Deepest header whose sender isn't the person who forwarded it.
    const orig = heads.filter(h => h.addr && h.addr !== self).sort((a, b) => b.bodyAt - a.bodyAt)[0];
    if (!orig) continue;
    let parsedDate: string | undefined;
    if (orig.date) { const d = new Date(orig.date.replace(/ at /, ' ').replace(/,(?=\s*\d{1,2}:\d{2})/, '')); if (!isNaN(+d)) parsedDate = d.toISOString(); }
    const subject = orig.subject ?? heads.map(h => h.subject).filter(Boolean).pop() ?? m.subject.replace(/^\s*((fwd?|fw|tr|wg)\s*:\s*)+/i, '');
    return { ...m, from: orig.from, subject: subject.replace(/^\s*((fwd?|fw)\s*:\s*)+/i, ''), date: parsedDate ?? m.date, text: text.slice(orig.bodyAt).trim() || m.text, forwardedBy: m.from };
  }
  return undefined;
}

export { htmlToText };
