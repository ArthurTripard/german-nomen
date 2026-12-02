// Offline support: precache the whole app on install, then serve from cache and refresh in the background
// (stale-while-revalidate), so updates land on the next launch without breaking offline use.
// When a background refresh brings in a file that differs from the cached one (or a new worker replaces an
// old one), open pages get an 'update-ready' message so they can offer a reload instead of waiting a launch.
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

// True when this worker replaces an older one, i.e. the page that's open runs the previous version.
let upgrading = false;

async function notifyUpdate() {
  for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'update-ready' });
}

async function differs(a, b) {
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]).then((bufs) => bufs.map((buf) => new Uint8Array(buf)));
  if (x.length !== y.length) return true;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return true;
  return false;
}

self.addEventListener('install', (event) => {
  upgrading = !!self.registration.active;
  // cache: 'reload' skips the browser's HTTP cache so a new worker never precaches stale copies.
  const requests = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => upgrading && notifyUpdate())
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
      const before = cached?.clone();
      // no-cache revalidates with the server, so a fresh deploy isn't hidden behind the browser's HTTP cache.
      // (A navigation Request can't be re-issued with options, so refetch it by URL.)
      const network = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' })
        .then(async (res) => {
          if (!res.ok) return res;
          await cache.put(key, res.clone());
          if (before && (await differs(before, res.clone()))) await notifyUpdate();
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
