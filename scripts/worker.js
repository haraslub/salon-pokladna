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

// Without Web Locks a newly opened window cannot tell whether an older
// one is asleep with a payment held only in memory. Ask every open
// checkout in this scope. Silence never authorises another payment.
const unanswered = new Set();
function available(client, drawer) {
  return new Promise(resolve => {
    const check = { id: client.id, ask };
    const replies = [];
    const timer = setTimeout(() => finish(false), 1500);
    function finish(ok) {
      if (!unanswered.delete(check)) return;
      clearTimeout(timer);
      for (const port of replies) port.close();
      resolve(ok);
    }
    function ask() {
      const { port1, port2 } = new MessageChannel();
      replies.push(port1);
      port1.onmessage = event => finish(event.data === true);
      try { client.postMessage({ type: 'payment-in-progress', drawer }, [port2]); }
      catch { finish(false); }
    }
    unanswered.add(check);
    ask();
  });
}

self.addEventListener('message', event => {
  if (event.data?.type === 'checkout-ready') {
    // The first question may have arrived before the checkout listener
    // existed. Readiness is never approval. Require an actual answer from
    // that same window without extending the original deadline.
    for (const check of unanswered) if (check.id === event.source?.id) check.ask();
    return;
  }
  if (event.data?.type !== 'check-windows' || !event.source?.id || !event.ports[0]) return;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const others = clients.filter(client => client.id !== event.source.id &&
      [root.pathname, root.pathname + 'index.html'].includes(new URL(client.url).pathname));
    const replies = await Promise.all(others.map(client => available(client, event.data.drawer)));
    event.ports[0].postMessage(replies.every(Boolean));
  })());
});
