/* Pásalo — service worker. Subir CACHE en cada entrega. */
const CACHE = 'pasalo-v5';
const ARCHIVOS = ['./', 'index.html', 'app.css', 'app.js', 'tienda.css', 'marcelino.js', 'img/m/espera_1.webp', 'img/m/espera_2.webp', 'img/m/espera_3.webp', 'img/m/espera_4.webp', 'img/m/espera_5.webp', 'img/m/feliz_1.webp', 'img/m/feliz_2.webp', 'img/m/feliz_3.webp', 'img/m/feliz_4.webp', 'img/m/feliz_5.webp', 'img/m/error_1.webp', 'img/m/error_2.webp', 'img/m/error_3.webp', 'img/m/error_4.webp', 'img/m/error_5.webp', 'lib/peerjs.min.js', 'lib/qrcode.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/gatito.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  // Primero internet (para que siempre llegue la versión nueva); sin internet, lo guardado.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
