// Service worker: η εφαρμογή ανοίγει και χωρίς ίντερνετ.
// Άλλαξε το VERSION σε κάθε νέα έκδοση, ώστε τα κινητά να πάρουν τα νέα αρχεία.
const VERSION = 'fakeloi-v12';
const FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/model.js', 'js/seed.js', 'js/store.js', 'js/xlsx.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Πρώτα δίκτυο (για να έρχονται οι ενημερώσεις), αλλιώς από την cache.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
