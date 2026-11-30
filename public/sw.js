// ProofLens service worker: cache-first for same-origin GET requests so the
// app shell, OCR engine and demo assets keep working with no network.
// Firebase / Google API calls are cross-origin and are never cached.
const CACHE = 'prooflens-v2';
const PRECACHE = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest',
  '/tesseract/worker.min.js', '/tesseract/lang/eng.traineddata.gz'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE).catch(() => undefined)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__/')) return; // Firebase Hosting reserved URLs
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
      if (hit) {
        net.catch(() => undefined);
        return hit;
      }
      return net.catch(() => (req.mode === 'navigate' ? caches.match('/index.html') : Response.error()));
    }),
  );
});
