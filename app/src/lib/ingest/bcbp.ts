// Boarding passes of every airline carry the same barcode format (IATA "Bar Coded Boarding Pass",
// BCBP: the PDF417 / Aztec / QR code on the pass). Its fixed fields give the booking reference, the
// passenger, and each flight's route, airline, flight number, day and seat — so any boarding pass is
// read exactly from its code, whatever the airline's layout.
//
//   M1CHAUDHARY/VINAYAK   EN36WY5 AUHCCU3L 0166 337Y012A0045 100
//   │└ legs  └ name (20)        └ PNR (7) └from└to└airline(3) └flight(5) └day of year(3) └class └seat(4) └seq(5)

export interface BcbpLeg { pnr: string; from: string; to: string; carrier: string; flight: string; dayOfYear: number; cabin?: string; seat?: string; seq?: string }
export interface Bcbp { passenger: string; legs: BcbpLeg[] }

const AIRPORT = /^[A-Z]{3}$/;

export function parseBcbp(raw: string): Bcbp | undefined {
  const s = raw.replace(/\r?\n/g, '');
  if (!/^M[1-4]/.test(s) || s.length < 58) return undefined;
  const n = Number(s[1]);
  const passenger = s.slice(2, 22).trim().replace(/\s+/g, ' ');
  const legs: BcbpLeg[] = [];
  let at = 23;
  for (let i = 0; i < n; i++) {
    const m = s.slice(at, at + 37);
    if (m.length < 37) break;
    const leg: BcbpLeg = {
      pnr: m.slice(0, 7).trim(), from: m.slice(7, 10), to: m.slice(10, 13), carrier: m.slice(13, 16).trim(),
      flight: m.slice(16, 21).trim().replace(/^0+(?=\d)/, ''), dayOfYear: Number(m.slice(21, 24)),
      cabin: m.slice(24, 25).trim() || undefined, seat: m.slice(25, 29).trim().replace(/^0+(?=\d)/, '') || undefined, seq: m.slice(29, 34).trim().replace(/^0+(?=\d)/, '') || undefined
    };
    if (!AIRPORT.test(leg.from) || !AIRPORT.test(leg.to) || !/^[A-Z0-9]{2,3}$/.test(leg.carrier) || !(leg.dayOfYear >= 1 && leg.dayOfYear <= 366)) break;
    legs.push(leg);
    // Each further leg starts after this one's conditional section (its size is hex in the 2 characters after the fixed part).
    const cond = parseInt(m.slice(35, 37), 16);
    at += 37 + (Number.isFinite(cond) ? cond : 0);
  }
  if (legs.length) return { passenger, legs };
  // Some airlines' codes are a character off the standard widths: the first flight read by pattern instead.
  const m = s.match(/^M[1-4](.{14,24}?)\s*E?([A-Z0-9]{5,7})\s+([A-Z]{3})([A-Z]{3})([A-Z0-9]{2,3})\s*0*(\d{1,4}[A-Z]?)\s*(\d{3})([A-Z])0*(\d{1,3}[A-Z])/);
  if (!m) return undefined;
  const day = Number(m[7]);
  if (!(day >= 1 && day <= 366)) return undefined;
  return { passenger: m[1].trim().replace(/\s+/g, ' '), legs: [{ pnr: m[2], from: m[3], to: m[4], carrier: m[5], flight: m[6], dayOfYear: day, cabin: m[8], seat: m[9] }] };
}

/** The calendar date of a day-of-year: the year that puts it nearest to `near` (the document's date or today). */
export function dateOfDay(dayOfYear: number, near: string): string {
  const base = new Date(`${near.slice(0, 10)}T00:00:00Z`);
  let best = '', diff = Infinity;
  for (const y of [base.getUTCFullYear() - 1, base.getUTCFullYear(), base.getUTCFullYear() + 1]) {
    const d = new Date(Date.UTC(y, 0, 1)); d.setUTCDate(dayOfYear);
    if (d.getUTCFullYear() !== y) continue;
    const delta = Math.abs(+d - +base);
    if (delta < diff) { diff = delta; best = d.toISOString().slice(0, 10); }
  }
  return best;
}
