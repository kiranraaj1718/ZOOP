/**
 * The installable app (docs/17-pwa-and-offline.md). The service worker runs only in a production build: in
 * development it would keep old files and hide changes.
 */
export function registerServiceWorker({ production = import.meta.env.PROD, navigator: nav = globalThis.navigator } = {}) {
  if (!production || !nav?.serviceWorker) return false;
  globalThis.addEventListener?.('load', () => {
    nav.serviceWorker.register('/sw.js').catch((error) => console.warn('Offline support is not available', error));
  });
  return true;
}
