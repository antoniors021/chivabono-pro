const CACHE_NAME = 'chivabono-pro-v3.4-layout-fix';
const ALLOWED_CDN = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'www.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([
      './', './index.html', './manifest.json',
      './iconos/icon-192.png', './iconos/icon-512.png', './iconos/icon-maskable-512.png',
      './js/app.js', './js/state.js', './js/calc.js', './js/firebase.js', './js/render/ventas.js'
    ]).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const sameOrigin = url.origin === self.location.origin;
  const allowedCdn = ALLOWED_CDN.includes(url.hostname);
  if (!sameOrigin && !allowedCdn) return;

  const isHtml = sameOrigin && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'));
  if (isHtml) {
    event.respondWith(
      fetch(new Request(event.request, { cache: 'no-store' }))
        .then((res) => {
          if (res && res.ok) { const clone = res.clone(); caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => {}); }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) { const clone = res.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {}); }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
