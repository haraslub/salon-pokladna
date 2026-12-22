// The preview fills in the build hash and the closed list of static files.
// An update waits until open windows close, keeping each build consistent.
const root = new URL(self.registration.scope);
const prefix = root.pathname === '/' ? 'salon-practice-' : 'salon-sub-' + root.pathname + '-';
const cacheName = prefix + 'BUILD_ID';
const files = ASSET_URLS.map(path => new URL('.' + path, root).pathname);

self.addEventListener('install', event => {
  // A login redirect must never replace a working offline installation.
  const requests = files.map(path => new Request(new URL(path, root), {
    cache: 'reload', credentials: 'same-origin', redirect: 'error'
  }));
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !files.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(url.pathname) ?? fetch(event.request);
  })());
});
