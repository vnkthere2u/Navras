// Indian Railways tickets: IRCTC ERS PDFs (old and new layouts), IRCTC booking emails and the
// tickets apps like ConfirmTkt / ixigo / MakeMyTrip forward. Reads the PNR, train, class, quota,
// stations, departure/arrival, every passenger with age, booking and current status (coach,
// berth, berth type), catering, fare and transaction id.

import type { FlightLeg, Trip } from '../types';
import { normalizeGlyphs } from './extract';

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const title = (s: string) => s.trim().split(/\s+/).map(w => (/^[A-Z]{2,4}$/.test(w) && !/[AEIOU]/.test(w) && !/^(?:JN|RD|CNTT|CANTT|STN)$/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');

/** "10-Dec-2026", "10 Dec 2026", "10/12/2026", "10-12-2026" → 2026-12-10 */
function day(s?: string): string | undefined {
  if (!s) return undefined;
  let m = s.match(/(\d{1,2})[-\s/.]([A-Za-z]{3})[A-Za-z]*[-\s/.,]+(\d{4})/);
  if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${pad(MON[m[2].toLowerCase()])}-${pad(+m[1])}`;
  m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return undefined;
}
const when = (s?: string) => {
  const t = s?.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  const d = day(s);
  return d ? (t ? `${d}T${pad(+t[1])}:${t[2]}` : d) : undefined;
};

/** "SEALDAH (SDAH)" → { code: SDAH, name: Sealdah } */
const station = (s?: string) => {
  const m = s?.match(/([A-Z][A-Z .'-]*?)\s*\(\s*([A-Z]{2,5})\s*\)/);
  return m ? { code: m[2], name: title(m[1]) } : undefined;
};

const CLASS: Record<string, string> = { '1A': 'First AC', '2A': 'Second AC', '3A': 'Third AC', '3E': 'Third AC Economy', CC: 'AC Chair Car', EC: 'Executive Chair Car', SL: 'Sleeper', '2S': 'Second Sitting', FC: 'First Class', EA: 'Executive Anubhuti', VS: 'Vistadome' };
const BERTH: Record<string, string> = { LB: 'Lower', MB: 'Middle', UB: 'Upper', SL: 'Side Lower', SU: 'Side Upper', SLB: 'Side Lower', SUB: 'Side Upper', WS: 'Window', MS: 'Middle', AS: 'Aisle' };

/** "CNF/A3/43/LOWER" → "A3 · 43 · Lower"; "WL/12" → "Waitlist 12"; "RAC/7" → "RAC 7" */
export function seatStatus(raw: string): { status: string; seat?: string } {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  const wl = s.match(/^(?:CK|GN|PQ|RL|RS|TQ|PT)?WL\/?(\d+)/);
  if (wl) return { status: `Waitlist ${wl[1]}` };
  const rac = s.match(/^RAC\/?(\d+)/);
  if (rac && !s.includes('/', s.indexOf(rac[1]))) return { status: `RAC ${rac[1]}` };
  if (/^CAN/.test(s)) return { status: 'Cancelled' };
  const m = s.match(/^(CNF|RAC|CONFIRMED)?\/?([A-Z]{1,2}\d{1,2})\/(\d{1,3})(?:\/([A-Z ]+))?/);
  if (m) {
    const berth = m[4] ? (BERTH[m[4]] ?? title(m[4].replace(/([A-Z])(?=[A-Z])/g, '$1').replace(/SIDE/, 'SIDE '))) : undefined;
    return { status: m[1] === 'RAC' ? 'RAC' : 'Confirmed', seat: [m[2], m[3], berth].filter(Boolean).join(' · ') };
  }
  if (/^CNF/.test(s)) return { status: 'Confirmed' };
  return { status: raw.trim() };
}

export const TRAIN_V = 1;

export const looksLikeTrainTicket = (t: string) => /Electronic Reservation Slip|IRCTC|Indian Railways|Train\s*(?:No|Number|#)/i.test(t) && /\bPNR\b/i.test(t);

export function parseTrainTicket(raw: string): Omit<Trip, 'id' | 'source' | 'createdAt'> | null {
  const t = normalizeGlyphs(raw);
  if (!looksLikeTrainTicket(t)) return null;
  const lines = t.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const cells = (l: string) => l.split(/\s{3,}|\t/).map(c => c.trim()).filter(Boolean);
  /** Value under a header cell (new ERS: labels on one line, values on the next) or after "Label:". */
  const under = (label: RegExp): string | undefined => {
    for (let i = 0; i < lines.length; i++) {
      const hs = cells(lines[i]);
      const k = hs.findIndex(h => label.test(h));
      if (k < 0) continue;
      const own = hs[k].replace(label, '').replace(/^[\s:*.-]+/, '').trim();
      if (own) return own;
      const vs = i + 1 < lines.length ? cells(lines[i + 1]) : [];
      if (vs.length >= hs.length && vs[k]) return vs[k + vs.length - hs.length] ?? vs[k];
      if (vs.length === hs.length) return vs[k];
    }
    return undefined;
  };

  const pnr = t.match(/\bPNR(?:\s*(?:No\.?|Number))?\s*[:\-]?\s*(\d{10})\b/i)?.[1] ?? (() => { const v = under(/^PNR(?:\s*No\.?)?$/i); return v?.match(/^\d{10}/)?.[0]; })();
  const trainCell = t.match(/Train\s*(?:No\.?|Number)\s*(?:[&/]|and)?\s*(?:Name)?\s*[:\-]\s*(\d{5})\s*[/\-]?\s*([A-Z][A-Z0-9 .'-]+)/i) ?? under(/^Train\s*No\.?\s*\/?\s*Name$/i)?.match(/(\d{5})\s*\/?\s*(.+)/);
  const number = trainCell?.[1];
  const name = trainCell?.[2] ? title(trainCell[2].replace(/\s{2,}.*$/, '')) : undefined;
  const cls = (t.match(/\bClass\s*[:\-]\s*([^\n]+?)(?:\s{3,}|\n|$)/i)?.[1] ?? under(/^Class$/i))?.trim();
  const clsCode = cls?.match(/\(([1-3][AE]|CC|EC|SL|2S|FC|EA|VS)\)/)?.[1] ?? cls?.match(/^([1-3][AE]|CC|EC|SL|2S|FC)$/)?.[1];
  const cabin = clsCode ? `${CLASS[clsCode] ?? clsCode} (${clsCode})` : cls ? title(cls) : undefined;
  const quota = (t.match(/\bQuota\s*[:\-]\s*([A-Z][A-Z ()]+?)(?:\s{3,}|\n|$)/i)?.[1] ?? under(/^Quota$/i))?.replace(/\s*\([A-Z]{2}\)/, '').trim();
  const dist = +(t.match(/\bDistance\s*[:\-]?\s*(\d{2,5})\s*KM/i)?.[1] ?? under(/^Distance$/i)?.match(/(\d+)/)?.[1] ?? NaN);

  // Stations: "Booked From / To" table (new ERS) or "From: … To: … Boarding At: …".
  const stations = [...t.matchAll(/([A-Z][A-Z .'-]{1,40}?)\s*\(\s*([A-Z]{2,5})\s*\)/g)].map(m => ({ code: m[2], name: title(m[1]) }));
  const fromL = station(t.match(/\bFrom\s*[:\-]\s*([^\n]+?\([A-Z]{2,5}\))/i)?.[1]);
  const toL = station(t.match(/\bTo\s*[:\-]\s*([^\n]+?\([A-Z]{2,5}\))/i)?.[1]);
  const boardL = station(t.match(/\bBoarding\s*(?:At|Point|Station)?\s*[:\-]\s*([^\n]+?\([A-Z]{2,5}\))/i)?.[1]);
  // New ERS row "SEALDAH (SDAH)   SEALDAH (SDAH)   NEW DELHI (NDLS)" = booked from, boarding, to.
  const row = lines.map(l => [...l.matchAll(/([A-Z][A-Z .'-]{1,40}?)\s*\(\s*([A-Z]{2,5})\s*\)/g)]).find(r => r.length >= 2);
  const rowSt = row?.map(m => ({ code: m[2], name: title(m[1]) }));
  const from = boardL ?? (rowSt && rowSt.length >= 3 ? rowSt[1] : rowSt?.[0]) ?? fromL ?? stations[0];
  const to = toL ?? rowSt?.[rowSt.length - 1] ?? stations[stations.length - 1];
  if (!pnr || !from || !to || from.code === to.code) return null;

  const depart = when(t.match(/\bDeparture\*?\s*[:\-]?\s*([^\n]*?\d{4})/i)?.[1]) ?? when(t.match(/(?:Date\s+of\s+Journey|Start\s+Date|Journey\s+Date)\*?\s*[:\-]?\s*([^\n]{6,30})/i)?.[1]);
  const arrive = when(t.match(/\bArrival\*?\s*[:\-]?\s*([^\n]*?\d{4})/i)?.[1]);
  if (!depart) return null;
  const minutes = depart.length > 10 && arrive && arrive.length > 10 ? Math.round((Date.parse(`${arrive}:00Z`) - Date.parse(`${depart}:00Z`)) / 60000) : undefined;

  // Passengers: "1. NAME   AGE   M   [catering]   BOOKING STATUS   CURRENT STATUS"
  const passengers: NonNullable<Trip['passengers']> = [];
  let catering: string | undefined;
  for (const l of lines) {
    const m = l.match(/^(\d{1,2})[.)]?\s+([A-Z][A-Z .'-]+?)\s{2,}(\d{1,3})\s{2,}(M|F|T|MALE|FEMALE|TRANSGENDER)\b\s*(.*)$/i);
    if (!m) continue;
    const rest = cells(m[5]);
    const food = rest.find(c => /FOOD|VEG|MEAL|TEA|NO\s+FOOD/i.test(c) && !/\//.test(c));
    if (food) catering ??= title(food);
    const st = rest.filter(c => c !== food);
    const booked = st[0] ? seatStatus(st[0]) : undefined;
    const cur = st[st.length - 1] ? seatStatus(st[st.length - 1]) : booked;
    passengers.push({ name: title(m[2]), age: +m[3], gender: m[4][0].toUpperCase(), status: cur?.status, bookedStatus: booked && booked.status !== cur?.status ? booked.status : undefined, seat: cur?.seat ?? booked?.seat });
  }
  const amount = +(t.match(/Total\s+Fare[^\n₹\d]*(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]?.replace(/,/g, '') ?? NaN);
  const txn = t.match(/Transaction\s*ID\s*[:\-]?\s*(\d{8,20})/i)?.[1];
  const leg: FlightLeg = {
    from: from.code, to: to.code, fromName: from.name, toName: to.name, depart, arrive,
    number, carrier: name, cabin, minutes: minutes && minutes > 0 ? minutes : undefined,
    meal: catering, quota: quota ? title(quota) : undefined, distanceKm: Number.isFinite(dist) ? dist : undefined
  };
  return {
    mode: 'train', title: `${from.name} → ${to.name}`, carrier: name, number, pnr, bookingNo: txn,
    from: from.code, to: to.code, start: depart, end: arrive, legs: [leg], passengers,
    seat: passengers[0]?.seat, amount: Number.isFinite(amount) ? amount : undefined, currency: Number.isFinite(amount) ? 'INR' : undefined,
    provider: /IRCTC/i.test(t) ? 'IRCTC' : undefined, status: passengers.length && passengers.every(p => p.status === 'Cancelled') ? 'cancelled' : 'confirmed',
    parsedV: TRAIN_V, sourceText: t.slice(0, 80000)
  };
}
