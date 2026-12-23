import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// App files (scripts, styles, fonts) are served from static.navras.org (Cloudflare R2: free, and not
// counted against the Workers request allowance). index.html, the service worker and the PDF reader's
// worker stay on navras.org (a page's workers must come from its own address).
const STATIC = process.env.VITE_STATIC_ORIGIN?.replace(/\/$/, '');
const offsite = (f: string) => !!STATIC && f.startsWith('assets/') && !/worker/i.test(f);

export default defineConfig({
  // Published files carry no source maps (and the default minifier strips comments): the app's own
  // source and notes never ship. Kept explicit so a later change can't switch them on by accident.
  build: { sourcemap: false },
  experimental: { renderBuiltUrl: (filename: string) => (offsite(filename) ? `${STATIC}/${filename}` : undefined) },
  define: { __APP_VERSION__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',   // reloads are handled in src/lib/update.ts at a safe moment
      injectManifest: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // The offline copy is fetched from where the page loads it.
        manifestTransforms: [async (entries: any[]) => ({ manifest: entries.map(e => (offsite(e.url) ? { ...e, url: `${STATIC}/${e.url}` } : e)), warnings: [] })]
      },
      manifest: {
        name: 'Navras',
        short_name: 'Navras',
        description: 'Your private life dashboard — every due, trip, investment and reminder in one place.',
        theme_color: '#F6F1EC',
        background_color: '#F6F1EC',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
        ],
        // Long-press the app icon (Android) for these.
        shortcuts: [
          { name: 'Tell Navras', short_name: 'Tell', url: '/?tell=1', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Next 5 days', short_name: 'Next days', url: '/?go=timeline', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Cards & dues', short_name: 'Cards', url: '/?go=money', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Notes & IDs', short_name: 'Notes', url: '/?go=notes', icons: [{ src: '/icon-192.png', sizes: '192x192' }] }
        ],
        // Open navras.org links in the installed app where the phone allows it, and reuse the open window.
        handle_links: 'preferred',
        launch_handler: { client_mode: ['navigate-existing', 'auto'] },
        related_applications: [{ platform: 'webapp', url: 'https://navras.org/manifest.webmanifest' }],
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'files', accept: ['image/*', 'application/pdf', '.pdf', 'message/rfc822', '.eml', 'text/calendar', '.ics', 'text/vcard', 'text/x-vcard', '.vcf', '.xlsx', '.csv', 'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] }] }
        }
      } as any
    })
  ],
  test: { environment: 'node', include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'] }
} as any);
