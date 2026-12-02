// Packs app/dist into src/manifest.js (text as strings, binaries as base64) for the navras-web Worker.
import { readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
const DIST = new URL('../app/dist', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' };
const BINARY = new Set(['.woff2', '.woff', '.png', '.ico']);
const files = [];
const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(DIST);
let src = 'const b = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));\nexport const FILES = {\n';
let n = 0;
for (const f of files) {
  const ext = extname(f);
  if (!TYPES[ext] || f.endsWith('.map')) continue;
  const key = '/' + relative(DIST, f);
  const body = BINARY.has(ext) ? `b(${JSON.stringify(readFileSync(f).toString('base64'))})` : JSON.stringify(readFileSync(f, 'utf8'));
  src += `  ${JSON.stringify(key)}: { type: ${JSON.stringify(TYPES[ext])}, body: ${body} },\n`;
  n++;
}
writeFileSync(new URL('./src/manifest.js', import.meta.url), src + '};\n');
console.log(`packed ${n} files`);
