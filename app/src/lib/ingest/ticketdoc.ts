// Entry codes for ticket PDFs that came with an email (when the email itself showed none): decoded from
// each page and drawn again from their content (see codes.ts), stored encrypted with the ticket.

import type { EventTicket } from '../types';
import type { PdfCell } from './pdf';
import { codesFromPdf, entryCodes, type EntryCode } from './codes';
import { ticketLineOnPage } from './eventticket';

type Saver = (bytes: Uint8Array) => Promise<string>;

export async function saveCodes(found: EntryCode[], save: Saver, cells?: PdfCell[]): Promise<NonNullable<EventTicket['codes']>> {
  const out: NonNullable<EventTicket['codes']> = [];
  for (const [i, c] of found.entries()) {
    const blobId = await save(new TextEncoder().encode(c.svg));
    out.push({ blobId, name: `entry-code-${i + 1}.svg`, mime: 'image/svg+xml', text: c.text, format: c.format, label: ticketLineOnPage(cells, c.page) ?? (found.length > 1 ? `Ticket ${i + 1} of ${found.length}` : undefined) });
  }
  return out;
}

export async function codesFromTicketPdfs(pdfs: { bytes: Uint8Array; password?: string; cells?: PdfCell[] }[], save: Saver): Promise<NonNullable<EventTicket['codes']>> {
  const out: NonNullable<EventTicket['codes']> = [];
  for (const p of pdfs) {
    const found = entryCodes(await codesFromPdf(p.bytes, p.password).catch(() => [] as EntryCode[]));
    for (const c of await saveCodes(found, save, p.cells)) if (!out.some(o => o.text && o.text === c.text)) out.push(c);
  }
  return out;
}
