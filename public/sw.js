/* Dabar service worker: makes the app installable and lets it work without internet.
   - The app itself (pages): network first, so updates arrive; the saved copy is used offline.
   - Bible text, study data, fonts and images: kept in a separate "data" cache that survives
     app updates, served from the saved copy and refreshed in the background.
   - "Download for offline" (in Profile) fills the data cache ahead of time.
   - Never caches /api/ (accounts, insights) or other websites. */
const VERSION = 'dabar-v14';
const DATA = 'dabar-data-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png', './img/hero.jpg', './img/logo.webp', './vendor/supabase.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put('./index.html', copy));
        return res;
      }).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  if (/\.(json|woff2?|jpg|jpeg|png|webp|svg|js|webmanifest)$/i.test(url.pathname)) {
    // sw.js and offline.json must always be fresh
    if (/\/(sw\.js|offline\.json)$/.test(url.pathname)) return;
    e.respondWith(
      caches.open(DATA).then((c) => c.match(req, { ignoreSearch: true }).then((hit) => {
        const net = fetch(req).then((res) => {
          if (res.ok) c.put(url.pathname, res.clone());
          return res;
        }).catch(() => hit || caches.match(req, { ignoreSearch: true }));
        return hit || net;
      }))
    );
  }
});
