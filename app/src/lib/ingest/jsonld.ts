// schema.org extraction from HTML email. Airlines, OTAs, e-commerce and many billers embed
// JSON-LD (or microdata) for Gmail — it works for senders we have never seen before.

export interface LdEntity { '@type': string; [k: string]: any }

function flatten(node: any, out: LdEntity[]) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(n => flatten(n, out)); return; }
  if (node['@graph']) flatten(node['@graph'], out);
  if (typeof node['@type'] === 'string' || Array.isArray(node['@type'])) {
    const t = Array.isArray(node['@type']) ? node['@type'][0] : node['@type'];
    out.push({ ...node, '@type': String(t).replace(/^.*[/#]/, '') });
  }
}

export function extractJsonLd(html: string | undefined): LdEntity[] {
  if (!html) return [];
  const out: LdEntity[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = m[1].replace(/<!--|-->/g, '').trim();
    try { flatten(JSON.parse(raw), out); } catch { /* malformed — ignore */ }
  }
  out.push(...extractMicrodata(html));
  return out;
}

// Minimal microdata reader: itemscope itemtype=".../FlightReservation" with itemprop children.
function extractMicrodata(html: string): LdEntity[] {
  const out: LdEntity[] = [];
  const re = /itemtype=["']https?:\/\/schema\.org\/(\w+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const type = m[1];
    if (!/Reservation|Invoice|Order/.test(type)) continue;
    const slice = html.slice(m.index, m.index + 6000);
    const props: Record<string, string> = {};
    const pre = /itemprop=["'](\w+)["'][^>]*?(?:content=["']([^"']*)["']|>([^<]*)<)/gi;
    let p: RegExpExecArray | null;
    while ((p = pre.exec(slice))) if (!(p[1] in props)) props[p[1]] = (p[2] ?? p[3] ?? '').trim();
    out.push({ '@type': type, ...props });
  }
  return out;
}

const str = (v: any): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return v.name ?? v.iataCode ?? v['@id'] ?? undefined;
};

export function ldToTrip(e: LdEntity) {
  const t = e['@type'];
  if (t === 'FlightReservation') {
    const f = e.reservationFor ?? {};
    const from = f.departureAirport?.iataCode ?? str(f.departureAirport) ?? e.departureAirport;
    const to = f.arrivalAirport?.iataCode ?? str(f.arrivalAirport) ?? e.arrivalAirport;
    const carrier = str(f.airline) ?? e.airline;
    const num = f.flightNumber ? `${f.airline?.iataCode ?? ''}${f.flightNumber}` : e.flightNumber;
    return {
      mode: 'flight' as const, title: `${from ?? '?'} → ${to ?? '?'}`, carrier, number: num,
      pnr: e.reservationNumber, from, to,
      start: f.departureTime ?? e.departureTime, end: f.arrivalTime ?? e.arrivalTime,
      seat: e.airplaneSeat ?? e.reservedTicket?.ticketedSeat?.seatNumber, checkInUrl: e.checkinUrl
    };
  }
  if (t === 'TrainReservation' || t === 'BusReservation') {
    const f = e.reservationFor ?? {};
    const from = str(f.departureStation ?? f.departureBusStop);
    const to = str(f.arrivalStation ?? f.arrivalBusStop);
    return {
      mode: t === 'TrainReservation' ? 'train' as const : 'bus' as const,
      title: `${from ?? '?'} → ${to ?? '?'}`, carrier: str(f.provider), number: f.trainNumber ?? f.busNumber,
      pnr: e.reservationNumber, from, to, start: f.departureTime, end: f.arrivalTime
    };
  }
  if (t === 'LodgingReservation') {
    return { mode: 'hotel' as const, title: str(e.reservationFor) ?? 'Hotel stay', pnr: e.reservationNumber, start: e.checkinDate ?? e.checkinTime, end: e.checkoutDate ?? e.checkoutTime, to: e.reservationFor?.address?.addressLocality };
  }
  if (t === 'EventReservation') {
    return { mode: 'event' as const, title: str(e.reservationFor) ?? 'Event', pnr: e.reservationNumber, start: e.reservationFor?.startDate, end: e.reservationFor?.endDate };
  }
  return undefined;
}

export function ldToInvoice(e: LdEntity) {
  if (e['@type'] !== 'Invoice') return undefined;
  const amount = Number(e.totalPaymentDue?.price ?? e.totalPaymentDue?.value ?? e.minimumPaymentDue?.price ?? NaN);
  return {
    payee: str(e.provider) ?? str(e.broker) ?? 'Biller',
    amount: Number.isFinite(amount) ? amount : undefined,
    minDue: Number(e.minimumPaymentDue?.price ?? e.minimumPaymentDue?.value) || undefined,
    dueDate: e.paymentDueDate ?? e.paymentDue,
    reference: e.accountId ?? e.confirmationNumber,
    paid: /PaymentComplete/i.test(e.paymentStatus ?? '')
  };
}
