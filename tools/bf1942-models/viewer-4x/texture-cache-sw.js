// Keeps /textures/ in Cache Storage (features/texture-cache). Each store file is
// named by a hash and never changes in place, but at 300-400 MB a level the
// browser's HTTP cache evicted them, so every level opened downloaded them again.
// Cache Storage is not evicted that way: a texture is fetched once, ever.
//
// Bump CACHE if store files are ever rewritten in place under the same name (a
// re-install of the 4x upscales does that); activate drops the old cache.
const CACHE = 'textures-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/textures/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url.pathname);
    if (hit) return hit;
    const res = await fetch(req);
    // Only a whole 200: a 206 or an error must not be kept for a year.
    if (res.status === 200) event.waitUntil(cache.put(url.pathname, res.clone()).catch(() => {}));
    return res;
  })());
});
