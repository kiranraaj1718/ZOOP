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
