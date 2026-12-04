import { it, expect, describe } from 'vitest';
import { extractGeneric } from '../src/lib/ingest/extract';
import { expectedDate, detectStatus } from '../src/lib/ingest/orders';
import { ingestRawEmail } from '../src/lib/ingest/pipeline';
import { sampleEmails } from '../src/lib/demo';
import { extractJsonLd } from '../src/lib/ingest/jsonld';
import { ldToOrder } from '../src/lib/ingest/orders';

describe('orders', () => {
  it('Amazon shipped email', () => {
    const e = extractGeneric('Amazon.in <shipment-tracking@amazon.in>', 'Your Amazon.in order of "Prestige Induction Cooktop" has shipped', 'Arriving tomorrow\nOrder #408-9988776-1234567\nCarrier: Delhivery Tracking ID: 1490812345678\nOrder Total: ₹2,899.00', '2026-12-02T10:00:00Z');
    expect(e!.section).toBe('orders');
    expect(e!.entity.data).toMatchObject({ status: 'shipped', orderId: '408-9988776-1234567', items: 'Prestige Induction Cooktop', expected: '2026-12-03', courier: 'Delhivery', trackingNo: '1490812345678', amount: 2899 });
  });
  it('Flipkart out for delivery', () => {
    const e = extractGeneric('Flipkart <no-reply@flipkart.com>', 'Out for delivery: Redmi Note 14 Pro', 'Your order OD432198765432109876 is out for delivery. Ekart agent will reach you today.', '2026-12-02T07:00:00Z');
    expect(e!.entity.data).toMatchObject({ status: 'out_for_delivery', orderId: 'OD432198765432109876', expected: '2026-12-02', courier: 'Ekart' });
  });
  it('Swiggy delivered = food', () => {
    const e = extractGeneric('Swiggy <noreply@swiggy.in>', 'Your order from Meghana Foods was delivered', 'Enjoy your meal! Bill total: ₹642', '2026-12-01T15:30:00Z');
    expect(e!.entity.data).toMatchObject({ status: 'delivered', kind: 'food', amount: 642 });
  });
  it('weekday and explicit expected dates', () => {
    expect(expectedDate('Expected delivery by Friday', '2026-12-02T00:00:00Z')).toBe('2026-12-04');
    expect(expectedDate('Delivery by Mon, 7 Dec', '2026-12-02T00:00:00Z')).toBe('2026-12-07');
    expect(expectedDate('Estimated delivery: 05/12/2026', '2026-12-02T00:00:00Z')).toBe('2026-12-05');
  });
  it('status words', () => {
    expect(detectStatus('Order Confirmed', 'Thank you for your order')).toBe('ordered');
    expect(detectStatus('Your item has been cancelled', '')).toBe('cancelled');
    expect(detectStatus('Delivered: your package', '')).toBe('delivered');
  });
  it('schema.org ParcelDelivery', () => {
    const html = '<script type="application/ld+json">{"@context":"http://schema.org","@type":"ParcelDelivery","expectedArrivalUntil":"2026-12-06T20:00:00+05:30","carrier":{"@type":"Organization","name":"Blue Dart"},"trackingNumber":"BD123456789IN","itemShipped":{"@type":"Product","name":"Kindle Paperwhite"},"partOfOrder":{"@type":"Order","orderNumber":"402-111-222","merchant":{"@type":"Organization","name":"Amazon"},"orderStatus":"http://schema.org/OrderInTransit"}}</script>';
    expect(ldToOrder(extractJsonLd(html)[0], '2026-12-02T00:00:00Z')).toMatchObject({ status: 'shipped', expected: '2026-12-06', courier: 'Blue Dart', items: 'Kindle Paperwhite', merchant: 'Amazon' });
  });
  it('pipeline: shipment email becomes an order draft', async () => {
    const raw = sampleEmails().find(s => s.label.startsWith('Amazon shipment'))!.raw;
    const r = await ingestRawEmail(raw, { channel: 'email', identity: {}, senders: [], seen: new Set() });
    expect(r.items[0]).toMatchObject({ section: 'orders' });
    expect(r.items[0].entity.type).toBe('order');
  });
});

describe('progress tracker is not the status', () => {
  it('Amazon "Ordered:" mail with a 4-stage tracker stays Ordered', () => {
    const body = 'Thanks for your order!\nOrdered\nShipped\nOut for\ndelivery\nDelivered\nArriving Wednesday\nOrder # 404-0000000-1111111\nTotal ₹954.00';
    expect(detectStatus('Ordered: "Vastu Vardan Combo of Vastu..."', body)).toBe('ordered');
    expect(detectStatus('Your Amazon.in order', 'Ordered Shipped Out for delivery Delivered\nThanks for your order')).toBe('ordered');
    expect(detectStatus('Shipped: "Kettle"', 'Ordered Shipped Out for delivery Delivered')).toBe('shipped');
    expect(detectStatus('Out for delivery: "Kettle"', 'Ordered Shipped Out for delivery Delivered')).toBe('out_for_delivery');
  });
});
