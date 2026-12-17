// A ticket file (PDF, photo or screenshot) → an event ticket: its details read from the ticket, its
// entry code(s) cut out, and the file itself kept (encrypted) with the ticket. Used when a ticket is
// shared to Navras, attached in "Add event", or arrives as a PDF on a ticket email.

import type { EventTicket } from '../types';
import type { EngineReader } from '../engine';
import { checkResult } from '../engine';
import { extractPdfText, type PdfCell } from './pdf';
import { parseEventTicket, looksLikeEventTicket, ticketLineOnPage, providerOf, type ParsedEvent } from './eventticket';
import { codesFromPdf, codesFromImage, type FoundCode } from './codes';

export type TicketData = Partial<Omit<EventTicket, 'id' | 'createdAt' | 'source'>>;
type Saver = (bytes: Uint8Array) => Promise<string>;
export interface TicketRead { data: TicketData; complete: boolean; text: string; locked?: boolean }

export const isImageFile = (name: string, type: string) => /^image\//i.test(type) || /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i.test(name);
export const isPdfFile = (name: string, type: string) => /pdf/i.test(type) || /\.pdf$/i.test(name);

/** The parsed ticket as stored data. */
export function ticketData(ev: ParsedEvent): TicketData {
  const d: TicketData = { kind: ev.kind, title: ev.title, provider: ev.provider, venue: ev.venue, start: ev.start, doors: ev.doors, category: ev.category, seats: ev.seats, quantity: ev.quantity, ref: ev.ref, amount: ev.amount, currency: ev.currency, holder: ev.holder };
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && v !== '')) as TicketData;
}

/** Codes saved (encrypted), each labelled with the ticket it belongs to. */
export async function saveCodes(found: FoundCode[], save: Saver, cells?: PdfCell[]): Promise<NonNullable<EventTicket['codes']>> {
  const out: NonNullable<EventTicket['codes']> = [];
  for (const [i, c] of found.entries()) {
    const blobId = await save(new Uint8Array(await c.image.arrayBuffer()));
    out.push({ blobId, name: `entry-code-${i + 1}.png`, mime: 'image/png', text: c.text, label: ticketLineOnPage(cells, c.page) ?? (found.length > 1 ? `Ticket ${i + 1} of ${found.length}` : undefined) });
  }
  return out;
}

/** The engine fills what the ticket's own labels didn't give (only what it can show in the text). */
async function withEngine(d: TicketData, text: string, name: string, read?: EngineReader): Promise<TicketData> {
  if (!read || (d.title && d.start)) return d;
  const er = await read({ from: name, subject: d.title ?? name, text: text.slice(0, 6000), hint: 'event_ticket' }).catch(() => undefined);
  if (!er || er.kind !== 'event_ticket') return d;
  const r = checkResult(er, text).result;
  const e: TicketData = { title: r.event_name ?? r.title, venue: r.venue, start: r.event_start, seats: r.seats, quantity: r.quantity, ref: r.booking_ref, amount: r.amount ?? r.total_due, currency: r.currency, provider: r.company, kind: (r.event_kind as any) || undefined };
  for (const [k, v] of Object.entries(e)) if (v != null && v !== '' && (d as any)[k] == null) (d as any)[k] = v;
  return d;
}

/**
 * Read a ticket file. `force`: the person said it is a ticket ("Add event"), so whatever can be read
 * is used; otherwise it must look like an event ticket. Returns undefined when it isn't one.
 */
export async function readTicketFile(file: { name: string; type: string; bytes: Uint8Array }, o: { save?: Saver; identity?: any; ocr?: (b: Blob) => Promise<string>; read?: EngineReader; force?: boolean; text?: string; cells?: PdfCell[]; password?: string }): Promise<TicketRead | undefined> {
  const pdf = isPdfFile(file.name, file.type), image = isImageFile(file.name, file.type);
  if (!pdf && !image) return undefined;
  let text = o.text ?? '', cells = o.cells, password = o.password;
  if (pdf && !o.text) {
    const r = await extractPdfText(file.bytes, o.identity ?? {});
    if (r.locked) return { data: {}, complete: false, text: '', locked: true };
    text = r.text; cells = r.cells; password = r.usedPassword;
  }
  if (image && !text && o.ocr) text = await o.ocr(new Blob([file.bytes as BlobPart], { type: file.type || 'image/png' })).catch(() => '');
  const ticketish = looksLikeEventTicket(text);
  if (!o.force && !ticketish) return undefined;
  const found = await (pdf ? codesFromPdf(file.bytes, password) : codesFromImage(new Blob([file.bytes as BlobPart], { type: file.type || 'image/png' }))).catch(() => [] as FoundCode[]);
  // A photo with no readable ticket text and no code is not a ticket.
  if (!o.force && !found.length && !ticketish) return undefined;
  const ev = parseEventTicket(text, cells, file.name);
  let data: TicketData = ev ? ticketData(ev) : { provider: providerOf(`${text}\n${file.name}`) };
  data = await withEngine(data, text, file.name, o.read);
  if (o.save) {
    const codes = await saveCodes(found, o.save, cells);
    if (codes.length) { data.codes = codes; data.qr = { blobId: codes[0].blobId, name: codes[0].name, mime: codes[0].mime }; data.ticketsAt = 'attachment'; }
    if (file.bytes.length <= 15e6) data.files = [{ blobId: await o.save(file.bytes), name: file.name || (pdf ? 'ticket.pdf' : 'ticket.png'), mime: pdf ? 'application/pdf' : (file.type || 'image/png') }];
  }
  data.kind ??= 'other';
  return { data, complete: !!(data.title && (data.start || data.ref)), text };
}

/** Codes on ticket PDFs that came with an email (when the email itself showed none). */
export async function codesFromTicketPdfs(pdfs: { bytes: Uint8Array; password?: string; cells?: PdfCell[] }[], save: Saver): Promise<NonNullable<EventTicket['codes']>> {
  const out: NonNullable<EventTicket['codes']> = [];
  for (const p of pdfs) {
    const found = await codesFromPdf(p.bytes, p.password).catch(() => [] as FoundCode[]);
    out.push(...await saveCodes(found, save, p.cells));
  }
  return out;
}
