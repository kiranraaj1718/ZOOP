# Installable app and offline behaviour

Updated on 23 December 2026 to reflect offline attendance queueing, mobile offline-banner layering, and fresh production-build verification.

## What was built

| Part | File | What it does |
| --- | --- | --- |
| Manifest | `frontend/public/manifest.webmanifest` | Name, colours, `display: standalone`, icons 192/512 px, maskable 512 px, SVG logo |
| Icons | `frontend/public/icon-*.png`, `apple-touch-icon.png` | Rendered from `favicon.svg` |
| Service worker | `frontend/public/sw.js` | Caches app shell files so the app opens without network |
| Registration | `frontend/src/pwa.js` (called from `main.js`) | Registers **only** in production builds (`vite build`) |
| Offline banner | `frontend/src/components/OfflineNotice.svelte` | Visible across desktop and mobile (`z-[1200]`, clears bottom quick nav bar) |
| Offline start | `frontend/src/App.svelte` | Shows `"You are offline"` instead of a generic server error when offline |
| Offline GPS queue | `frontend/src/services/gpsQueue.js` | Queues up to 2,000 driver GPS points in IndexedDB; retries idempotently via `eventId` |
| Offline attendance queue | `frontend/src/services/attendanceQueue.js` | Queues driver attendance marks in IndexedDB; deduplicates and flushes on reconnect |

## Temporary connection loss in the authenticated app

Parent Home, Parent Live Tracking and the office dashboard retain the last successful response in the active tab. The “Offline – as of” time is when the device received data. “Last seen” is the GPS timestamp. A stored bus marker is stationary and grey. Current estimates and absence actions are withheld while offline. Reconnection triggers a fresh request, and only a current location update can resume movement. A map may lack background tiles without a network connection.

The dashboard retains one city and school selection at a time. Changing session, account, school access or environment invalidates the snapshot. Authorization failures discard the affected view. A response from an earlier selection cannot restore it. Snapshots expire at school midnight in India or after twelve hours, whichever comes first. A reload or new tab needs authentication. No parent or office snapshot goes to device storage.

## What is cached vs never cached

- **Cached (app shell only):** `/`, `/index.html`, content-hashed `/assets/*` (max 80 entries), manifest, and icons.
- **Never cached:** `/api/*`, `/socket.io/*`, and map tiles. Student details, bus locations, and notifications are never saved in the service-worker cache.
- **Driver-only offline queues (IndexedDB):** GPS positions and attendance marks queue locally while offline and flush when connectivity returns; `DriverTripPage` warns before force-completing if queued items remain unsent, and queues clear on logout/401.

## Known limitations

- Browser GPS pauses when a phone screen locks or switches apps; there is no native background tracking.
- Camera QR scanning relies on the browser `BarcodeDetector` API (e.g. Chrome on Android); manual code entry always works as fallback.
- Physical iOS/Android installation and real-road screen-lock behaviour remain untested.

## Verification

- Unit tests (`frontend/tests/unit/pwa.test.js`): production-only registration, manifest icons, API never cached.
- Production preview offline reload (`vite preview` on port `4180`): service worker activates and controls page, caches contain zero `/api/` or `/socket.io` entries, offline reload opens cleanly showing the offline notice with zero page errors. Screenshot: [12-offline-production-mobile.png](screenshots/final/12-offline-production-mobile.png).

## Try it locally

```sh
npm run build -w frontend
npx --workspace frontend vite preview --port 4180
```

Open <http://localhost:4180> in Chrome or Edge (service workers require `localhost` or HTTPS).
