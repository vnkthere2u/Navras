// Web Share Target hand-off: the service worker stores POSTed files in Cache Storage under
// /shared/*, then redirects to /?shared=1. The app reads and deletes them after unlocking.

const CACHE = 'navras-share';

export async function takeSharedFiles(): Promise<File[]> {
  if (!('caches' in globalThis) || !location.search.includes('shared=1')) return [];
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  const files: File[] = [];
  for (const req of keys) {
    const res = await cache.match(req);
    if (!res) continue;
    const blob = await res.blob();
    const name = decodeURIComponent(res.headers.get('x-filename') ?? 'shared');
    files.push(new File([blob], name, { type: blob.type }));
    await cache.delete(req);
  }
  history.replaceState(null, '', '/');
  return files;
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
