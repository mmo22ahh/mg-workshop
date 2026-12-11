const OTA_CACHE = 'motakhasses-ota-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_OTA') {
    caches.delete(OTA_CACHE);
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const lookupPath = url.pathname === '/' ? '/index.html' : url.pathname;
  event.respondWith(
    caches.open(OTA_CACHE).then((cache) =>
      cache.match(lookupPath).then((cached) => {
        if (cached) return cached;
        return fetch(req);
      })
    )
  );
});
