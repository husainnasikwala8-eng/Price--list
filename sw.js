/* Raj Traders Wholesale Catalogue — Service Worker (v5)
 * Handles:
 * 1. Fresh offline-safe caching (cache bumped to v5 so new RT logo & index.html load immediately)
 * 2. Background Push Notifications from Cloudflare Worker (rt-push) with new RT Logo (?v=3)
 * 3. Notification click -> opens or focuses the Raj Traders app
 */

const CACHE_NAME = 'rt-catalogue-v6';
const APP_URL = 'https://husainnasikwala8-eng.github.io/Price--list/';
const ICON_URL = './image.png?v=3';
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './image.png?v=3',
  './image-192.png?v=3'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(PRECACHE_URLS.map(u => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never cache live APIs (Apps Script, Firebase, Cloudflare Worker, Google APIs)
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML pages so updates & BUILD checks always arrive fresh
  const isNav = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (isNav) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
    );
    return;
  }

  // Stale-while-revalidate for icons, manifest & local images
  event.respondWith(
    caches.match(req).then(cached => {
      const net = fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});

/* ---------- Push Notifications (FCM WebPush) ---------- */
self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { notification: { title: 'Raj Traders', body: event.data ? event.data.text() : 'New catalogue update!' } };
  }

  const n = payload.notification || {};
  const d = payload.data || {};
  const title = n.title || d.title || 'Raj Traders';
  const body = n.body || d.body || 'Updated wholesale prices & stock are now live.';
  const targetUrl = (payload.fcmOptions && payload.fcmOptions.link) || d.url || APP_URL;
  const tag = 'rt-alert-' + (d.topic || 'general');

  const options = {
    body,
    icon: ICON_URL,
    badge: ICON_URL,
    tag,
    renotify: true,
    vibrate: [150, 80, 150],
    data: { url: targetUrl }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || APP_URL;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url && client.url.startsWith(APP_URL) && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
