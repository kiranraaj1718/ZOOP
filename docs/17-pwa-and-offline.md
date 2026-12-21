# Installable app and offline behaviour

Added on 21 December 2026 (priority item 3 of the integration prompt).

## What was built

| Part | File | What it does |
|---|---|---|
| Manifest | `frontend/public/manifest.webmanifest` | Name, colours, `display: standalone`, icons 192 and 512 px, a maskable 512 px icon and the SVG logo |
| Icons | `frontend/public/icon-*.png`, `apple-touch-icon.png` | Rendered from `favicon.svg` (same drawing) |
| Service worker | `frontend/public/sw.js` | Keeps the application files so it opens without a connection |
| Registration | `frontend/src/pwa.js`, called from `main.js` | Only in a production build (`vite build`); in development it would keep old files |
| Offline bar | `frontend/src/components/OfflineNotice.svelte` | Shown while the device has no connection |
| Start page offline | `frontend/src/App.svelte` | "You are offline" instead of "The server cannot be reached" when the browser reports no connection |

## What is kept on the device, and what is not

- **Kept:** the page (`/`, `/index.html`), the built scripts and styles under `/assets/` (at most 80, names contain their content hash), the manifest and the icons.
- **Never kept:** anything under `/api/` or `/socket.io`, and map tiles. Children's details, other buses' positions and notifications therefore do not stay on the device. The service worker does not handle these requests at all.
- **Separate, built earlier:** a driver's own GPS positions wait in IndexedDB (`frontend/src/services/gpsQueue.js`, at most 2,000) until the server confirms them, and are removed on logout. This is not part of the service worker.
- Pages are fetched from the server first; the stored copy is used only when that fails. A new build is therefore picked up at the next visit with a connection.

## Offline behaviour

The app opens and shows the offline bar. Data needs the server: lists show their normal "could not load" message, and changes are not saved (attendance and other changes are not queued offline). The exception is the driver's GPS positions, which are queued as above and sent when the connection returns.

## Checked

- Unit tests `frontend/tests/unit/pwa.test.js`: registration only in production, manifest icons, API never stored.
- In Chrome against the production build (`vite preview` on port 4180, run once and stopped): the page was controlled by the service worker; the caches held only the files above (no `/api/`); with the network switched off a reload opened the app and showed the offline bar, with no console errors. Screenshot: `docs/screenshots/pwa/offline-desktop.png`.
- Not checked: installing on a real phone (real-device testing is still pending).

## Try it

```
npm run build --workspace frontend
npx --workspace frontend vite preview --port 4180
```

Open http://localhost:4180 in Chrome or Edge; the address bar offers to install the app. Service workers need `localhost` or HTTPS.
