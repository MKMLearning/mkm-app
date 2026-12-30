// MKM service worker v6.2.7 — offline shell + auto-update.
// Online: network-first (new deploys/content show immediately, no manual
// cache clear). Offline: app shell + Firebase SDK served from cache, and
// Firestore persistence (enabled in index.html) shows last synced content;
// onSnapshot auto-syncs new content when connection returns.
// Bump CACHE on every release.
const CACHE = 'mkm-v6.2.7';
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
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isSdk = url.origin === 'https://www.gstatic.com' &&
    url.pathname.indexOf('/firebasejs/') === 0;
  // Firebase/Cloudinary/YouTube/audio data goes straight to network;
  // only same-origin shell + Firebase SDK scripts are handled here.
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
