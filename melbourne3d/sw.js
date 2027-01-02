// Service worker: caches the game for fast repeat loads and offline start. Relative URLs only (works under /<repo>/melbourne3d/).
// Bump VERSION on each deploy; only explicitly compatible assets survive. The new worker claims clients at once.
const VERSION = 'v224';
const CACHE = `gta-melb-${VERSION}-callum`;
const CDN = 'https://cdn.jsdelivr.net/';
// v221 -> v222 changed no assets, models, textures, characters or vendor files.
// Explicit version guard: a future release MUST verify the directory diff and set a new pair;
// simply bumping VERSION safely disables reuse rather than serving stale assets.
const REUSE_FROM = VERSION === 'v224' ? 'gta-melb-v223-callum' : null;
const scope = new URL(self.registration.scope);
const repo = new URL('../', scope);
const assetPrefixes = ['assets/', 'vendor/'].map(p => new URL(p, scope).href)
  .concat(['assets/', 'models/', 'textures/', 'characters/'].map(p => new URL(p, repo).href));
function canReuse(req) {
  return REUSE_FROM && assetPrefixes.some(p => req.url.startsWith(p));
}


self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest']).catch(() => {})).then(() => self.skipWaiting()));
});
let cleanup;
function cleanCaches() {
  return cleanup ||= caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gta-melb-') && k !== CACHE && k !== REUSE_FROM).map(k => caches.delete(k))))
    .catch(() => { cleanup = null; });
}
self.addEventListener('activate', (e) => {
  e.waitUntil(cleanCaches().then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./index.html')) || Response.error();
  }
}
// A file that fails or never answers would stop the game loading for good (one lost module is enough), so it is asked for
// again: a server error, a dropped connection, or no answer in 20 s. The last try has no time limit (a very slow line).
const TRIES = 3, WAIT = 20000;
async function fetchRetry(req, init) {
  for (let i = 1; ; i++) {
    const last = i === TRIES, stop = new AbortController();
    const timer = last ? 0 : setTimeout(() => stop.abort(), WAIT);
    try {
      const res = await fetch(req, { ...init, signal: stop.signal });
      if (last || (res.status < 500 && res.status !== 429)) return res;
    } catch (err) {
      if (last) throw err;
    } finally { clearTimeout(timer); }
    await new Promise((r) => setTimeout(r, 400 * i));
  }
}
async function cacheFirst(req, event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  // Reuse only byte-identical asset directories from the immediately preceding release.
  // Move an inherited item in the background, avoiding a second full copy of the cache.
  if (canReuse(req)) {
    const old = await caches.match(req, { cacheName: REUSE_FROM });
    if (old) {
      event.waitUntil(cache.put(req, old.clone()).then(async () => {
        const previous = await caches.open(REUSE_FROM);
        await previous.delete(req);
      }).catch(() => {}));
      return old;
    }
  }
  // (ask the server whether the browser's own copy is still good: for ten minutes after an update that copy may be the last version's,
  // and would otherwise be kept here until the next one: new voices silent, old scenes.)
  const res = await fetchRetry(req, req.url.startsWith(self.location.origin) ? { cache: 'no-cache' } : undefined);
  if (res.ok && res.status === 200) cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // A worker can restart before serving a client; cleanup is idempotent and never blocks responses.
  e.waitUntil(cleanCaches());
  const url = new URL(req.url);
  if (req.headers.has('range')) return; // media range requests go to the network
  if (url.pathname.includes('/assets/audio/radio/')) return; // radio tracks (32 MB) stream from the network, never cached
  if (url.origin === self.location.origin) {
    const path = url.pathname;
    if (req.mode === 'navigate' || path.endsWith('/') || path.endsWith('/index.html') || path.endsWith('/manifest.webmanifest') || path.endsWith('/sw.js')) {
      e.respondWith(networkFirst(req));
    } else if (/\.(js|mjs|css|glb|gltf|bin|gz|json|png|jpe?g|webp|ktx2|hdr|exr|wav|mp3|ogg|m4a|svg|woff2?|wasm)$/i.test(path)) {
      e.respondWith(cacheFirst(req, e));
    }
  } else if (url.href.startsWith(CDN) && /\.m?js$/.test(url.pathname)) {
    e.respondWith(cacheFirst(req, e));
  }
});
