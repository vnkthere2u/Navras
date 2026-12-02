import { it, expect, describe } from 'vitest';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { gmailFilterXml } from '../src/lib/filters';

const mail = (from: string, subject: string, body: string, id: string) =>
  `From: ${from}\r\nTo: x@navras.org\r\nSubject: ${subject}\r\nMessage-ID: <${id}@t>\r\nDate: Wed, 02 Dec 2026 10:00:00 +0530\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`;
const ctx = () => ({ channel: 'email' as const, identity: {}, senders: [], seen: new Set<string>() });

describe('delivery emails reach Orders', () => {
  it('plain "Your item delivered" from any sender', async () => {
    const r = await ingestRawEmail(mail('Shop <orders@someshop.in>', 'Your item delivered', 'Hi, your order #SH12345 has reached you. Thanks for shopping!', 'd1'), ctx());
    expect(r.items[0]?.entity.data).toMatchObject({ status: 'delivered', orderId: 'SH12345' });
  });
  it('Amazon "Delivered:" subject', async () => {
    const r = await ingestRawEmail(mail('Amazon.in <shipment-tracking@amazon.in>', 'Delivered: "Prestige Induction Cooktop"', 'Your package was delivered. Order #408-9988776-1234567', 'd2'), ctx());
    expect(r.items[0].entity.data).toMatchObject({ status: 'delivered', items: 'Prestige Induction Cooktop' });
  });
  it('out-for-delivery with a delivery OTP: order kept, code removed', async () => {
    const r = await ingestRawEmail(mail('Flipkart <no-reply@flipkart.com>', 'Out for delivery: Redmi Note 14 Pro', 'Your order OD432198765432109876 is out for delivery today.\nShare OTP 4821 with the delivery agent to receive your package.', 'd3'), ctx());
    expect(r.blocked).toHaveLength(0);
    expect(r.items[0].entity.data.status).toBe('out_for_delivery');
    expect(JSON.stringify(r.items)).not.toContain('4821');
    expect(r.log.join(' ')).toMatch(/Delivery code removed/);
  });
  it('a real account OTP is still destroyed', async () => {
    const r = await ingestRawEmail(mail('Amazon.in <account-update@amazon.in>', 'Your Amazon OTP', '482913 is your one time password to sign in. Do not share it.', 'd4'), ctx());
    expect(r.blocked).toHaveLength(1);
    expect(r.items).toHaveLength(0);
  });
  it('future tense is not "delivered"', async () => {
    const r = await ingestRawEmail(mail('Myntra <updates@myntra.com>', 'Your order has been shipped', 'It will be delivered by Friday. Courier: Ekart. Tracking ID: FMPC2345678901', 'd5'), ctx());
    expect(r.items[0].entity.data.status).toBe('shipped');
  });
  it('Gmail filter file now has a shipment rule', () => {
    const x = gmailFilterXml('a@navras.org');
    expect(x.match(/<entry>/g)).toHaveLength(3);
    expect(x).toContain('out for delivery');
  });
});
