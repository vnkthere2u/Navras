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
