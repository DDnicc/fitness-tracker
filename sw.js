// Service worker: makes the app work fully offline.
// Cache-first for every app file. When you change any app file, bump VERSION so
// phones fetch the new files; old caches are deleted when the new version takes over.
// tests/sw.test.js fails if a file in css/, js/ or icons/ is missing from ASSETS.

const VERSION = 'v3';
const CACHE = `fitness-${VERSION}`;

const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/backup.js',
  'js/data-tab.js',
  'js/diet.js',
  'js/import/csv.js',
  'js/import/import-ui.js',
  'js/import/parser.js',
  'js/records.js',
  'js/share.js',
  'js/storage.js',
  'js/timer.js',
  'js/util.js',
  'js/weight.js',
  'js/workouts.js',
  'icons/apple-touch-icon.png',
  'icons/icon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 'reload' skips the browser's HTTP cache, so a new version never caches stale files.
    await cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('fitness-') && n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Any page load inside the app (e.g. "./?source=homescreen") gets the app shell.
    const hit = req.mode === 'navigate'
      ? await cache.match('./', { ignoreSearch: true })
      : await cache.match(req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
