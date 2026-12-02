import { it, expect, describe } from 'vitest';
import { parseMime } from '../src/lib/ingest/mime';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';

const hdr = (subject: string, ct: string) => `From: Vinayak Chaudhary <vnkthere2u@gmail.com>\r\nTo: x@navras.org\r\nSubject: ${subject}\r\nMessage-ID: <${Math.random()}@t>\r\nDate: Wed, 02 Dec 2026 18:43:00 +0530\r\nMIME-Version: 1.0\r\nContent-Type: ${ct}\r\n\r\n`;

describe('forwarded mail finds the real sender', () => {
  it('Gmail plain text with *bold* names', async () => {
    const raw = hdr('Fwd: Vinayaj C, your Kerrato Hair Fibers order has been delivered!', 'text/plain; charset=utf-8') +
      '\r\n---------- Forwarded message ---------\r\nFrom: *Shiprocket* <info@net.shiprocket.in>\r\nDate: Fri, 6 Nov 2026 at 19:39\r\nSubject: Vinayaj C, your Kerrato Hair Fibers order has been delivered!\r\nTo: <vnkthere2u@gmail.com>\r\n\r\nYour order has been delivered! Order ID :#52041 Total Amount ₹9042.30\r\n';
    const [m] = await parseMime(raw);
    expect(m.from).toBe('Shiprocket <info@net.shiprocket.in>');
    expect(m.subject).toBe('Vinayaj C, your Kerrato Hair Fibers order has been delivered!');
  });
  it('HTML-only forward (no text part)', async () => {
    const raw = hdr('Fwd: Your order has been delivered', 'text/html; charset=utf-8') +
      '<div dir="ltr"><div class="gmail_quote"><div class="gmail_attr">---------- Forwarded message ---------<br>From: <strong class="gmail_sendername" dir="auto">Shiprocket</strong> <span dir="auto">&lt;<a href="mailto:info@net.shiprocket.in">info@net.shiprocket.in</a>&gt;</span><br>Date: Fri, 6 Nov 2026 at 19:39<br>Subject: Your order has been delivered<br>To: &lt;<a href="mailto:vnkthere2u@gmail.com">vnkthere2u@gmail.com</a>&gt;<br></div><br><p>Your Kerrato Hair Fibers package has been delivered!</p></div></div>';
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    expect(r.items[0].source.sender).toContain('shiprocket');
    expect(r.items[0].entity.data).toMatchObject({ status: 'delivered', merchant: 'Shiprocket' });
  });
  it('double forward → deepest original sender (Deem)', async () => {
    const raw = hdr('Fwd: Fwd: Deem Credit Card e-Statement - Deem World Mastercard - November 2026', 'text/plain; charset=utf-8') +
      '---------- Forwarded message ---------\r\nFrom: Vinayak Chaudhary <vinayakachaudhary@gmail.com>\r\nDate: Wed, 2 Dec 2026, 3:57 pm\r\nSubject: Fwd: Deem Credit Card e-Statement - Deem World Mastercard - November 2026\r\nTo: Vinayak Chaudhary <vnkthere2u@gmail.com>\r\n\r\n\r\n---------- Forwarded message ---------\r\nFrom: <no-reply@deem.io>\r\nDate: Sat, 28 Nov 2026, 2:42 am\r\nSubject: Deem Credit Card e-Statement - Deem World Mastercard - November 2026\r\nTo: <vinayakachaudhary@gmail.com>\r\n\r\nDear Valued Customer,\r\nPlease find enclosed your monthly e-statement for Deem Credit Card ending xxxxxxxxxxxx8586.\r\n';
    const [m] = await parseMime(raw);
    expect(m.from).toBe('<no-reply@deem.io>');
    expect(m.subject).toBe('Deem Credit Card e-Statement - Deem World Mastercard - November 2026');
    expect(m.text).toMatch(/^Dear Valued Customer/);
  });
});
