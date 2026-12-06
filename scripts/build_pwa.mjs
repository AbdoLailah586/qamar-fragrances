import fs from 'node:fs';

const swCode = `/* Qamar Fragrances Installable App Service Worker */
const CACHE_NAME = 'qamar-app-v4';
const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/pwa/favicon-48.png',
  '/pwa/favicon-96.png',
  '/pwa/favicon-144.png',
  '/pwa/favicon-192.png',
  '/pwa/icon-192.png',
  '/pwa/icon-512.png',
  '/pwa/apple-touch-icon.png',
  '/qamar-images/626c06f2fe557fd9.webp'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never serve stale API responses from Service Worker
  if (url.pathname.startsWith('/api/')) return;

  // App navigation: always fetch fresh HTML so hashed Vite bundles never mismatch after deploys
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        return (await caches.match('/offline.html')) || Response.error();
      })
    );
    return;
  }

  // Static images & PWA icons: Cache first with background refresh (never intercept /assets/ hashed JS/CSS)
  if (
    url.pathname.startsWith('/qamar-images/') ||
    url.pathname.startsWith('/pwa/')
  ) {
    event.respondWith(
      caches.match(req).then(cached => {
        const net = fetch(req).then(res => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && ct.startsWith('image/')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          if (!res.ok && cached) return cached;
          return res;
        }).catch(() => cached || Response.error());
        return cached || net;
      })
    );
  }
});
`;

if (fs.existsSync('dist')) fs.writeFileSync('dist/sw.js', swCode);
if (fs.existsSync('public')) fs.writeFileSync('public/sw.js', swCode);
console.log('PWA service worker built.');
