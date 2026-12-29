// Vite inserts the version and exact list of public build files.
const cacheName = 'safespend-shell-' + __VERSION__;
const assets = __ASSETS__;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((key) => key.startsWith('safespend-shell-') && key !== cacheName);
      await Promise.all(old.map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/')
  )
    return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html', { cacheName })));
  } else if (assets.includes(url.pathname) && !url.search) {
    // Precache requests and module loads can differ in Origin headers (Vary: Origin).
    // Only these exact public files may ignore that header.
    event.respondWith(
      caches.match(url.pathname, { cacheName, ignoreVary: true }).then((hit) => hit || fetch(request))
    );
  }
});

// Deliberately generic: the OS notification must not expose personal finances.
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('SafeSpend', {
    body: 'Bạn có thông báo mới. Mở SafeSpend để xem.',
    icon: '/icon-192.png', badge: '/icon-192.png', tag: 'safespend-notification'
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/notifications', self.location.origin).href;
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const opened = windows.find(client => new URL(client.url).origin === self.location.origin);
    if(opened){await opened.navigate(target);return opened.focus();}
    return self.clients.openWindow(target);
  })());
});
