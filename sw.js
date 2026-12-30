// MKM service worker v6.2.9 — offline shell + media cache + auto-update.
// Online: shell network-first (new deploys/content show immediately, no
// manual cache clear). Offline: app shell + Firebase SDK from cache, and
// Firestore persistence (index.html) shows last synced content; onSnapshot
// auto-syncs when connection returns.
// Media (v6.2.9): Cloudinary images/audio are (PDF excluded) cache-first in a separate
// cache that survives version bumps, so a file opened once plays/views
// offline and is not re-downloaded (saves Cloudinary bandwidth).
// Bump CACHE on every release; MEDIA_CACHE only if its format changes.
const CACHE = 'mkm-v6.2.9';
const MEDIA_CACHE = 'mkm-media-v1';
const MEDIA_MAX_ENTRIES = 200;
const MEDIA_MAX_BYTES = 30 * 1024 * 1024; // skip caching single files >30MB
const MEDIA_REVALIDATE_MS = 7 * 24 * 60 * 60 * 1000; // SWR refresh after 7 days
const SHELL = [
  './',
  'index.html',
  'config.js',
  'manifest.json',
  'logo.jpg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  // Firebase SDK (compat 10.12.2, same URLs as index.html) — cached so the
  // app can read its offline Firestore cache with no connection.
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js'
];
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(SHELL.map(u =>
        fetch(u, { cache: 'reload' }).then(res => { if (res.ok) return c.put(u, res); })
      )))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  // Delete old shell caches only — MEDIA_CACHE is kept across versions.
  // Purge any PDF entries cached by v6.2.8 (PDF removed from Lessons).
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys
      .filter(k => k !== CACHE && k !== MEDIA_CACHE)
      .map(k => caches.delete(k)))
  ).then(() => caches.open(MEDIA_CACHE))
   .then(async c => { for (const r of await c.keys()) {
      if (/\.pdf($|\?)/i.test(r.url)) await c.delete(r); } })
   .then(() => self.clients.claim()));
});

// ---- Cloudinary media: cache-first, stale-while-revalidate (weekly) ----
// Always fetch with CORS (Cloudinary sends Access-Control-Allow-Origin: *)
// so responses are readable/status-checked instead of opaque, and only a
// full 200 is ever cached. Range requests (audio seeking) are served by
// slicing the cached full file into a 206 response.
function mediaFetch(url) {
  return fetch(url, { mode: 'cors', credentials: 'omit' });
}
async function trimMediaCache(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MEDIA_MAX_ENTRIES; i++) {
    await cache.delete(keys[i]); // oldest first (insertion order)
  }
}
async function cacheMedia(cache, url, res) {
  const len = Number(res.headers.get('content-length') || 0);
  if (res.status !== 200 || len > MEDIA_MAX_BYTES) return;
  await cache.put(url, res.clone());
  await trimMediaCache(cache);
}
async function serveRange(res, rangeHeader) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((rangeHeader || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return res;
  const blob = await res.blob();
  const total = blob.size;
  let start, end;
  if (m[1] === '') { // suffix range: last N bytes
    start = Math.max(0, total - Number(m[2]));
    end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (start > end || start >= total) return res; // unsatisfiable: full body
  const headers = new Headers();
  const type = res.headers.get('content-type');
  if (type) headers.set('Content-Type', type);
  headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(end - start + 1));
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}
async function handleMedia(e) {
  const url = e.request.url;
  const range = e.request.headers.get('range');
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(url);
  if (hit) {
    // Stale-while-revalidate, throttled: Cloudinary URLs are versioned, so
    // only refresh in the background if the cached copy is over a week old.
    const date = Date.parse(hit.headers.get('date') || '');
    if (!date || Date.now() - date > MEDIA_REVALIDATE_MS) {
      e.waitUntil(mediaFetch(url)
        .then(res => cacheMedia(cache, url, res))
        .catch(() => {}));
    }
    return range ? serveRange(hit, range) : hit;
  }
  // Miss: fetch the full file (no Range header) so it can be cached whole,
  // then slice if this request asked for a range.
  const res = await mediaFetch(url);
  if (res.status === 200) {
    e.waitUntil(cacheMedia(cache, url, res.clone()).catch(() => {}));
    return range ? serveRange(res, range) : res;
  }
  return res; // non-200 (404 etc.) passes through, never cached
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname === 'res.cloudinary.com' && !/\.pdf$/i.test(url.pathname)) {
    e.respondWith(handleMedia(e).catch(() => fetch(e.request)));
    return;
  }
  const isSdk = url.origin === 'https://www.gstatic.com' &&
    url.pathname.indexOf('/firebasejs/') === 0;
  // Firebase/YouTube data goes straight to network; only same-origin
  // shell + Firebase SDK scripts + Cloudinary media are handled here.
  if (url.origin !== self.location.origin && !isSdk) return;
  if (isSdk) {
    // SDK version is pinned in the URL — cache-first is safe.
    e.respondWith(
      caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      }))
    );
    return;
  }
  e.respondWith(
    fetch(e.request, { cache: 'no-store' })
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })
        .then(hit => hit || (e.request.mode === 'navigate'
          ? caches.match('index.html').then(h => h || caches.match('./'))
          : undefined)))
  );
});
