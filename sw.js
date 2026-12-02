// Offline support: precache the whole app on install, then serve from cache and refresh in the background
// (stale-while-revalidate), so updates land on the next launch without breaking offline use.
// Google Fonts are cached cache-first in their own cache the first time they load, so they also work offline.
const CACHE = 'nomen-v2';
const FONT_CACHE = 'nomen-fonts-v1';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const ASSETS = [
  './',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'js/cat.js',
  'js/fsrs.js',
  'js/db.js',
  'js/tts.js',
  'data/nouns.json',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fontResponse(req) {
  return caches.open(FONT_CACHE).then(async (cache) => {
    const cached = await cache.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      // The stylesheet <link> is a no-cors request, so its response is opaque (status 0) but still usable.
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
      return res;
    } catch {
      return new Response('', { status: 503 });
    }
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (FONT_HOSTS.includes(url.host)) return event.respondWith(fontResponse(req));
  if (url.origin !== self.location.origin) return;
  const key = req.mode === 'navigate' ? 'index.html' : req;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(key, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network);
        return cached;
      }
      return (await network) || new Response('Offline', { status: 503 });
    })
  );
});
