import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';

// Emits a service worker that precaches the app shell (never the pictures).
function serviceWorker(): Plugin {
  return {
    name: 'shell-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = [
        './',
        'manifest.webmanifest',
        'icon-192.png',
        'icon-512.png',
        ...Object.keys(bundle).filter((name) => name !== 'index.html'),
      ];
      const version = createHash('sha256')
        .update(Object.values(bundle).map((f) => (f.type === 'chunk' ? f.code : String(f.source))).join(''))
        .digest('hex')
        .slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = 'shell-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then((hit) => hit || fetch(e.request)),
  );
});
`,
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
});
