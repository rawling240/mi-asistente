// Hace la app instalable y que abra sin conexión.
const VERSION = 'pv-v5';
const CDN = 'pv-cdn-v1';
const CASCARON = [
  './', './index.html', './css/app.css', './manifest.webmanifest',
  './js/app.js', './js/util.js', './js/config.js', './js/firebase.js', './js/store.js',
  './js/google.js', './js/demo.js', './js/ia.js', './js/semilla.js', './js/ia-local.js', './js/internet.js', './js/outlook.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CASCARON)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    // Solo borra cachés antiguas de la propia app ("pv-…"); el modelo de IA descargado no se toca.
    caches.keys().then((claves) => Promise.all(claves.filter((k) => k.startsWith('pv-') && k !== VERSION && k !== CDN).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Código de Firebase (CDN): se guarda para poder abrir sin conexión.
  if (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(
      caches.open(CDN).then(async (cache) => {
        const guardado = await cache.match(req);
        if (guardado) return guardado;
        const r = await fetch(req);
        if (r.ok) cache.put(req, r.clone());
        return r;
      })
    );
    return;
  }
  // Solo los archivos de la propia app. Las API de Google nunca pasan por la caché.
  if (url.origin !== location.origin) return;
  // Siempre pregunta al servidor si hay una versión nueva (así las actualizaciones llegan al momento)
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((r) => {
        if (r.ok) caches.open(VERSION).then((c) => c.put(req, r.clone()));
        return r;
      })
      .catch(() => caches.match(req).then((g) => g || caches.match('./index.html')))
  );
});
