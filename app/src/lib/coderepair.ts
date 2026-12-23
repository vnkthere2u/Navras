// Entry codes saved by older versions were pictures cut from the ticket page (or the image the email
// carried). Each is now checked: decoded and drawn again from its content when it is a real code; else
// read from the ticket's own PDF / photo; else removed (the ticket page is shown instead of a guess).
// Runs once per code, in the background after unlock.

import type { EntryCodeRef, EventTicket, Trip } from './types';
import { loadBlob } from './vault';

type Save = (bytes: Uint8Array) => Promise<string>;
const isDrawn = (c: { mime: string }) => c.mime === 'image/svg+xml';

/** The codes for one ticket or trip, all real: decoded and drawn again. Undefined = nothing to change. */
export async function repairCodes(item: Pick<EventTicket, 'qr' | 'codes' | 'files'> | Pick<Trip, 'codes' | 'files'>, dek: CryptoKey, save: Save): Promise<{ codes: EntryCodeRef[]; qr?: EntryCodeRef } | undefined> {
  const qr = (item as EventTicket).qr;
  const old: EntryCodeRef[] = [...(item.codes ?? []), ...(qr && !(item.codes ?? []).some(c => c.blobId === qr.blobId) ? [qr] : [])];
  if (!old.length || old.every(c => isDrawn(c) || c.checked)) return undefined;
  const { codesInImage, codesFromPdf, entryCodes } = await import('./ingest/codes');
  const out: EntryCodeRef[] = [];
  const add = async (c: { svg: string; text: string; format: string }, label?: string) => {
    if (out.some(o => o.text === c.text)) return;
    out.push({ blobId: await save(new TextEncoder().encode(c.svg)), name: `entry-code-${out.length + 1}.svg`, mime: 'image/svg+xml', text: c.text, format: c.format, label });
  };
  // 1. The saved picture itself, decoded (only a real code decodes).
  for (const c of old) {
    if (isDrawn(c)) { if (!out.some(o => o.text && o.text === c.text)) out.push(c); continue; }
    const bytes = await loadBlob(dek, c.blobId).catch(() => undefined);
    if (!bytes) continue;
    for (const d of entryCodes(await codesInImage(bytes).catch(() => []))) await add(d, c.label);
  }
  // 2. Nothing real in the pictures: read the ticket's own files.
  if (!out.length) for (const f of item.files ?? []) {
    const bytes = await loadBlob(dek, f.blobId).catch(() => undefined);
    if (!bytes) continue;
    const found = /pdf/i.test(f.mime) ? await codesFromPdf(bytes).catch(() => []) : /^image\//.test(f.mime) ? await codesInImage(bytes).catch(() => []) : [];
    for (const d of entryCodes(found)) await add(d);
  }
  // 3. Still nothing: the email's own code picture stays as it came (it is real, just not readable here);
  //    only pictures Navras cut from a page itself are dropped.
  if (!out.length) for (const c of old) if (!/^entry-code-\d+\.png$/i.test(c.name)) out.push({ ...c, checked: true });
  return { codes: out, qr: out[0] };
}
