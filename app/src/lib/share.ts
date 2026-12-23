// Web Share Target hand-off: the service worker stores POSTed files in Cache Storage under
// /shared/*, then redirects to /?shared=1. The app reads them after unlocking.
//
// That holding area is also the queue every shared or uploaded file waits in until it has been read
// and saved: a file is removed only once its result is in the vault, so closing Navras mid-way loses
// nothing — the queue is picked up again the next time Navras opens, however it is opened.

const CACHE = 'navras-share';
export interface Queued { key: string; file: File; text: boolean }

/** Everything waiting in the queue (nothing is removed here). */
export async function queuedFiles(): Promise<Queued[]> {
  if (!('caches' in globalThis)) return [];
  const cache = await caches.open(CACHE);
  const out: Queued[] = [];
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (!res) continue;
    const blob = await res.blob();
    const name = decodeURIComponent(res.headers.get('x-filename') ?? 'shared');
    out.push({ key: new URL(req.url).pathname, file: new File([blob], name, { type: blob.type || res.headers.get('content-type') || '' }), text: (res.headers.get('content-type') ?? blob.type) === 'text/x-navras-instruction' });
  }
  if (location.search.includes('shared=1')) history.replaceState(null, '', '/');
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

/** Removes a file from the queue (its result is saved). */
export async function dropQueued(key: string): Promise<void> {
  if ('caches' in globalThis) await (await caches.open(CACHE)).delete(key).catch(() => false);
}

/** Puts picked files (Upload document) in the same queue, so they survive the app closing too. */
export async function queueFiles(files: File[]): Promise<string[]> {
  if (!('caches' in globalThis)) return [];
  const cache = await caches.open(CACHE);
  const keys: string[] = [];
  for (const [i, f] of files.entries()) {
    const key = `/shared/${Date.now()}-u${i}-${Math.random().toString(36).slice(2, 8)}`;
    await cache.put(key, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-filename': encodeURIComponent(f.name) } }));
    keys.push(key);
  }
  return keys;
}


/** Lines that mail, PDF and scanner apps add when they share something — never the user's content. */
const BOILERPLATE: RegExp[] = [
  /^(?:emailing|sending|sharing|attached|attachment)\s*:?\s*\S.*\.(?:pdf|jpe?g|png|heic|docx?|xlsx?|csv|txt|zip)\s*$/i,
  /^\S+\.(?:pdf|jpe?g|png|heic|docx?|xlsx?|csv)\s*$/i,
  /edit,?\s+sign\s+and\s+share\s+pdf/i, /download\s+the\s+(?:adobe\s+)?acrobat/i, /adobe\s*acrobat|adobeacrobat\.app\.link/i,
  /^sent\s+(?:from|via|with|using)\s+/i, /^get\s+outlook\s+for/i, /^(?:shared|scanned|created)\s+(?:via|from|with|using|by)\s+/i,
  /camscanner|adobe\s+scan|microsoft\s+lens|google\s+(?:drive|files|photos)\s+link/i,
  /^https?:\/\/\S*(?:app\.link|play\.google\.com|apps\.apple\.com|aka\.ms|onelink\.me|bit\.ly)\S*\s*$/i,
  /^(?:download|get)\s+(?:the\s+)?\w+\s+app\b/i
];

/** Shared text without the sharing app's own lines (subject "Emailing X.pdf", app promos). */
export function cleanSharedText(text: string): string {
  return text.split(/\r?\n/).map(l => l.replace(/https?:\/\/adobeacrobat\.app\.link\/\S*/gi, '').trim())
    .filter(l => l && !BOILERPLATE.some(re => re.test(l))).join('\n').trim();
}

/** Short lines read as things to add ("Pay maid 5000 on 1st"); anything longer is a message or
 *  email body and is read the way an email is (bills, trips, orders…). */
export function looksLikeInstructions(text: string): boolean {
  const lines = text.split(/\n/).filter(l => l.trim());
  return lines.length <= 5 && text.length <= 400 && lines.every(l => l.length <= 140);
}

/** The text only names an attachment that didn't come along ("Emailing ticket.pdf"). */
export const namesMissingFile = (text: string) => /^(?:emailing|sending|sharing|attached)\s*:?\s*\S.*\.(?:pdf|jpe?g|png|docx?|xlsx?)\s*$/im.test(text);
