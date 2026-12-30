// Service worker: lets the quest open with weak or no signal (e.g., basements)
// after the first visit. Network-first so updates arrive whenever online;
// falls back to the cached copy if the network is slow (> 4 s) or offline.
// Caches only this site's own files. Bump VERSION when files change.
const VERSION = 'rq-v10';
const SHELL = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'js/state.js',
  'js/hash.js',
  'js/avatar.js',
  'js/map.js',
  'js/geo.js',
  'js/scanner.js',
  'js/sprites.js',
  'data/config.json',
  'data/locations.json',
  'data/professors.json',
  'data/map-meta.json',
  'data/map-labels.json',
  'assets/icon.svg',
  'assets/fonts/press-start-2p-latin-400-normal.woff2',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/jsqr/jsQR.js',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => Promise.all(SHELL.map((u) => cache.add(u).catch(() => null)))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);
      // Revalidate app files with the server (skip the 10-minute HTTP cache)
      // so a new version shows up right away. Map tiles can use the HTTP cache.
      const isTile = url.pathname.includes('/assets/tiles/');
      const network = fetch(isTile ? req : new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' })).then((res) => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      });
      const timeout = new Promise((resolve) => setTimeout(resolve, 4000));
      try {
        const res = await Promise.race([network, timeout]);
        if (res) return res;
      } catch {
        /* offline */
      }
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      return network;
    })()
  );
});
