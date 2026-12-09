import { FILES } from './manifest.js';

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'strict-transport-security': 'max-age=31536000; includeSubDomains'
};

export default {
  async fetch(req) {
    const url = new URL(req.url);
    // Share target before the service worker is installed: just open the app.
    if (req.method === 'POST' && url.pathname === '/share-target') return Response.redirect(`${url.origin}/`, 303);
    let path = url.pathname === '/' ? '/index.html' : url.pathname;
    let file = FILES[path];
    if (!file && !path.includes('.')) { path = '/index.html'; file = FILES[path]; } // SPA fallback
    if (!file) return new Response('Not found', { status: 404 });
    const immutable = path.startsWith('/assets/');
    return new Response(file.body, {
      headers: {
        'content-type': file.type,
        'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        ...(path === '/sw.js' ? { 'service-worker-allowed': '/' } : {}),
        ...SECURITY
      }
    });
  }
};
