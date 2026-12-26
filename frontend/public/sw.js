/*
 * Service worker of the installed app. It keeps only the application itself (the page, scripts, styles, icons)
 * so that it opens without a connection and says it is offline. It never stores answers of the server (/api,
 * /socket.io) or map tiles: children's data and bus positions stay off the device, and a logout leaves nothing.
 * Registered only in a production build (src/pwa.js).
 */
const SHELL = 'bell-shell-v1';
const ASSETS = 'bell-assets-v1';
const MOST_ASSETS = 80;
const SHELL_FILES = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(SHELL_FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => ![SHELL, ASSETS].includes(name)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function trim() {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST_ASSETS)).map((key) => cache.delete(key)));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io')) return;

  // Pages: the newest from the server; without a connection, the stored application.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match('/index.html', { cacheName: SHELL })) ?? Response.error()),
    );
    return;
  }
  // Built files have the content in their name, so a stored one is always right.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request, { cacheName: ASSETS }).then(
        (stored) =>
          stored ??
          fetch(request).then(async (response) => {
            if (response.ok) {
              const cache = await caches.open(ASSETS);
              await cache.put(request, response.clone());
              trim();
            }
            return response;
          }),
      ),
    );
    return;
  }
  if (SHELL_FILES.includes(url.pathname))
    event.respondWith(fetch(request).catch(async () => (await caches.match(request, { cacheName: SHELL })) ?? Response.error()));
});

/*
 * Phone alerts (DR-08, add-notification-channels 1.3, infrastructure verification D5), from whichever push service
 * the server uses. The server's message holds only the title and text the app itself shows, so this shows them
 * unchanged and adds nothing, such as a child's name. One alert is shown once: its ID is the tag, so a copy sent
 * again replaces it, and so does the server's "Resolved" replacement once the incident is over. An urgent alert
 * stays until the person closes it. A tap opens ZOOP, never another site. After showing an alert, the worker sends
 * the alert's signed receipt, which is how the delivery report knows that this browser displayed it.
 */
self.addEventListener('push', (event) => {
  let message;
  try {
    message = event.data?.json() ?? {};
  } catch {
    message = { notification: { body: event.data?.text?.() ?? '' } };
  }
  const shown = message.notification ?? {};
  const data = message.data ?? {};
  const title = shown.title || data.title || 'ZOOP';
  const urgent = data.urgent === 'true';
  const resolved = data.resolved === 'true';
  const options = {
    body: shown.body ?? data.text ?? '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { kind: data.kind ?? null },
    requireInteraction: urgent && !resolved,
    silent: resolved,
  };
  if (data.notificationId) {
    options.tag = data.notificationId;
    // A replaced urgent alert alerts again; the "Resolved" replacement replaces it quietly.
    options.renotify = urgent && !resolved;
  }
  const receipt = typeof data.receipt === 'string' && data.receipt ? data.receipt : null;
  event.waitUntil(
    self.registration.showNotification(title, options).then(() =>
      receipt
        ? fetch('/api/v1/push-receipts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bell' },
            body: JSON.stringify({ receipt }),
            credentials: 'omit',
          }).catch(() => {})
        : undefined,
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow('/');
    }),
  );
});
