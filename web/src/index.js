import { FILES } from './manifest.js';

const SECURITY = {
  // Not for training AI models or for scraping (honoured by the main AI crawlers; the rest are blocked
  // by Cloudflare's AI-bot protection on the zone).
  'x-robots-tag': 'noai, noimageai',
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'strict-transport-security': 'max-age=31536000; includeSubDomains'
};

// Search engines may list the site; AI crawlers and dataset builders may not read it at all.
const AI_BOTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'CCBot', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'Google-Extended', 'GoogleOther', 'PerplexityBot', 'Perplexity-User', 'Bytespider', 'Amazonbot', 'Applebot-Extended', 'meta-externalagent', 'FacebookBot', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot', 'ImagesiftBot', 'Omgilibot', 'omgili', 'YouBot', 'AI2Bot', 'Ai2Bot-Dolma', 'Timpibot', 'Kangaroo Bot', 'PetalBot', 'Scrapy', 'DataForSeoBot'];
const ROBOTS = [...AI_BOTS.map(b => `User-agent: ${b}\nDisallow: /\n`), 'User-agent: *\nAllow: /$\nDisallow: /assets/\nDisallow: /src/\n'].join('\n');

export default {
  async fetch(req) {
    const url = new URL(req.url);
    // Share target before the service worker is installed: just open the app.
    if (req.method === 'POST' && url.pathname === '/share-target') return Response.redirect(`${url.origin}/`, 303);
    if (url.pathname === '/robots.txt') return new Response(ROBOTS, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400', ...SECURITY } });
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
