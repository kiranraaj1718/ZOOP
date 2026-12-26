# Offline views for parents and the office

## Implementation status on 26 December 2026

The freeze implements the approved Parent Home, Parent Live Tracking and office dashboard requirements. Read the [offline behaviour](17-pwa-and-offline.md) and the offline-views OpenSpec for the implemented rules. The retained proposal below also considered office fleet tracking and persistent parent storage. Neither is enabled. Both parent and office snapshots are kept only in memory for the active session, for at most 12 hours and never beyond school midnight. A disconnected view withholds estimates until fresh data arrives.

## Historical proposal

26 December 2026. Status: **plan only, awaiting the owner's approval.** Final audit classification: P2, after the
pilot. Source: the approved `add-notification-channels` proposal, tasks 5.1 and 6.2 ("as of" label, "last seen"
wording, never "live" while offline).

## 1. What changes for users

| Screen | Today without a connection | After this change |
| --- | --- | --- |
| Parent Home (`ParentHome.svelte`) and the parent's bus view | Error or empty screen | The last good answer, under a banner "Offline – as of 08:12". The bus shows "Last seen 08:11", greyed; no ETA countdown |
| Office dashboard (`AdminHome.svelte`) | Error | The last good figures, under the same banner; no action buttons that need the server |
| Office live tracking (`LiveTrackingPage.svelte`) | Error, map frozen | Each bus "Last seen 08:11", greyed; the list is marked "Offline – as of 08:12" |

Rules that hold everywhere:

1. **Never "live" while offline.** Live labels, pulsing markers and ETA countdowns are hidden. An ETA is shown only
   as "Estimate made at 08:12", never counting down.
2. **Two different times, both shown.** "As of" is when this device last received an answer (the device clock).
   "Last seen" is the bus's own position time (`recordedAt` from the server). The older one is never shown as current.
3. **Stale location while online.** The existing "Updated N ago" stays. Past 60 s (the same threshold as the GPS
   delay alert) the marker greys and the text becomes "Last seen 08:11 (3 min ago)".
4. **Back online.** The banner goes and fresh data replaces the copy at once. A failed reload keeps the banner.
5. **Only network failures count as offline.** A 401 or 403 ends the session as today and clears the copy (section 3).
   A 5xx shows the copy with "Server unavailable – as of 08:12".

## 2. Design

- **Where the copy lives.** In the page, not in the service worker. `frontend/public/sw.js` keeps its rule of never
  storing `/api` answers, so nothing outside the logged-in app can read them.
- **`createResource` (`stores/resource.svelte.js`)** gains an optional `offline: { view, pick, maxAgeHours }`. After
  a successful load it stores `pick(data)`. When a load fails with a network error it returns the stored copy with
  `asOf`, and the page shows the banner. Pages without the option behave exactly as today.
- **Storage.** One IndexedDB database `bell-offline`, following the pattern of `attendanceQueue.js`, with an
  in-memory fallback when IndexedDB is unavailable. One record per view and account:
  `{ key, userId, environment, savedAt, data }`.
- **Connection state.** A small `connection` store from `navigator.onLine`, the Socket.IO connection and fetch
  errors (`TypeError`), shown by one `OfflineBanner` component.
- **No server change** is needed: positions already carry `recordedAt` and `tracking.ageSeconds`.

## 3. Account isolation and safe handling of cached data

Cached answers hold children's names and bus positions: personal data under the DPDP Act.

1. **Keyed to the account.** The key is `view + userId + environment` (live or simulation). A copy is shown only when
   all three match the logged-in user. A different person, or the simulation account of the same person, never sees it.
2. **Cleared at the end of a session.** On logout, on a session that ended (`whenSessionEnds`), on any 401 or 403,
   and when another tab logs in as someone else (the existing `BroadcastChannel` message). The deletion is awaited
   before the guest screen shows.
3. **Kept for a short time.** At most 12 hours, and never past the end of the local school day. An expired copy is
   deleted when read and never shown, even offline.
4. **Only what the screen shows.** Each view's `pick` is an allow-list. Phone numbers, addresses, medical notes,
   photos and tokens are never stored. The office live view stores bus positions and counts only, no student lists.
5. **Office computers can be shared** (decision O-1). Recommended: office views keep their copy in memory only, so it
   survives a lost connection but not a closed tab. Parents' and students' own phones use IndexedDB.
6. **No other copy.** Nothing goes to `localStorage`, the service worker cache or logs. Clearing site data in the
   browser removes everything.

## 4. Tests

| Level | Cases |
| --- | --- |
| Unit (Vitest) | Key isolation (user, environment); expiry at 12 h and at the day's end; the allow-list drops fields it does not name; network error versus 401/403/5xx; logout and ended session clear the store; memory fallback |
| Browser (Playwright, `context.setOffline`) | Parent Home and bus view: banner, "Last seen", no "Live" text, no countdown; reconnect removes the banner. A second parent logs in on the same browser offline: sees nothing of the first. Office dashboard and live tracking: same, and nothing is left after closing the tab (O-1). At 390, 820 and 1440 px, English and Tamil, with no axe violations; the CSP suite stays clean |
| Review | New texts in `ta.js` with a regenerated `docs/26-tamil-review.md`; the log-privacy check |

## 5. Estimate and order

About 2 to 2.5 days: storage and `createResource` with unit tests (0.75 d); banner, wording and the four screens
(0.75 d); browser tests in both languages (0.5 d); Tamil drafts, review file and documentation (0.25 d). Build only
after the owner approves this plan and the decisions below, on its own branch from the verified baseline.

## 6. Decisions for the owner

| No. | Question | Recommendation |
| --- | --- | --- |
| O-1 | Office copies in memory only (shared computers) or also stored? | Memory only |
| O-2 | The longest a copy may be shown | 12 hours, never past the school day |
| O-3 | Show an ETA while offline? | No: "Estimate made at 08:12" only, without a countdown |
| O-4 | Include the parent's notification list? | Not in this change |

## 7. Accepted when

- No screen shows "live", a moving marker or an ETA countdown while offline, and every cached view shows its "as of" time.
- No cached data is shown to another account or environment, after logout, after 12 hours or after the school day.
- The safety features are unchanged: SOS, urgent alerts, the driver's offline queue and push delivery.
- Unit, browser (both languages, three sizes), CSP, axe, lint and the Tamil review all pass.
