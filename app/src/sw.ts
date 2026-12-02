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
      return Response.redirect('/?shared=1', 303);
    })());
  }
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all[0]) return (all[0] as WindowClient).focus();
    return self.clients.openWindow('/');
  })());
});
