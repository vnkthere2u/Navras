/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Share target: files shared from other apps are parked locally until the vault is unlocked.
self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith((async () => {
      const form = await event.request.formData();
      const cache = await caches.open('navras-share');
      let i = 0;
      for (const f of form.getAll('files')) {
        if (!(f instanceof File)) continue;
        await cache.put(`/shared/${Date.now()}-${i++}`, new Response(f, { headers: { 'content-type': f.type, 'x-filename': encodeURIComponent(f.name) } }));
      }
      // Text shared from WhatsApp etc. ("Pay maid 5000 on 1st").
      const text = [form.get('title'), form.get('text'), form.get('url')].filter(x => typeof x === 'string' && x.trim()).join('\n');
      if (text) await cache.put(`/shared/${Date.now()}-text`, new Response(text, { headers: { 'content-type': 'text/x-navras-instruction', 'x-filename': 'shared-text' } }));
      return Response.redirect('/?shared=1', 303);
    })());
  }
});

// Reminders delivered by the relay (decrypted by the browser; the relay never saw the text).
self.addEventListener('push', (event: PushEvent) => {
  let msg: { title?: string; body?: string; tag?: string; urgent?: boolean; kind?: string } = {};
  try { msg = event.data?.json() ?? {}; } catch { msg = { title: 'Navras', body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(msg.title ?? 'Navras reminder', {
    body: msg.body ?? '',
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: msg.tag,
    renotify: true,
    requireInteraction: !!msg.urgent,
    vibrate: msg.urgent ? [400, 200, 400, 200, 800] : [200, 100, 200],
    timestamp: Date.now(),
    data: { url: msg.kind === 'mail' ? '/?open=updates' : '/' }
  } as NotificationOptions));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url: string = (event.notification.data as any)?.url ?? '/';
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all[0]) {
      if (url.includes('open=updates')) all[0].postMessage({ type: 'navras-open', route: 'updates' });
      return (all[0] as WindowClient).focus();
    }
    return self.clients.openWindow(url);
  })());
});
