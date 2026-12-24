// Prima la rete (cosi' gli aggiornamenti arrivano subito), poi la copia salvata se sei offline.
const CACHE = 'conti-miei-v3';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'lib.js', 'db.js', 'lock.js', 'icons.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('conti-miei-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    });
    if (!saved) return net;
    net.catch(() => {});
    const slow = new Promise(res => setTimeout(() => res(saved), 2500));
    return Promise.race([net.catch(() => saved), slow]);
  })());
});
