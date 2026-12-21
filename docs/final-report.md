# Final report: Phases 9–15 and the integration round

Date: 21 December 2026. Demonstration city: **Coimbatore** only (Chennai data and earlier results kept, not used). All figures below were measured on this computer; nothing is estimated unless it says so.

## 1. Where the work is

| Item | State |
|---|---|
| `main` | Everything: Phases 1–15 (merged from `phase-10-13` by fast-forward on 21 December) and the integration round (section 12). Local commits only, not pushed |
| Branch `draft/other-session-phases-10-13` | The unfinished parallel draft of Phases 10–13 by an earlier session, kept unchanged as a branch (also in `refs/backup/other-session-draft`). Not used. Delete it only if you decide to |
| Branch `phase-10-13` and worktree `.claude/worktrees/p10` | Merged into `main`; kept until you decide to remove them |

## 2. Completed and pending

| Phase | Requirement | State |
|---|---|---|
| 9 | LightGBM ETA in the app, baseline fallback, AI performance page | **Done** |
| 10 | Delays over 5 minutes with stable IDs; approaching, arrived, started, completed, cancelled, recovered; in-app notifications with history and read state; outbox with retries; one notification per event and person; parents only about their own children | **Done** (in-app only) |
| 11 | Attendance (boarded, got off, absent, by the driver, with times, parent told, office history) | **Done** |
| 11 | Analytics: utilisation, occupancy, optimisation savings, completed and delayed trips, attendance, ETA accuracy, estimated fuel, Chart.js | **Done**; fuel is the optimiser's estimate and labelled so |
| 12 | Driver and parent on phones; offline GPS queue, connection loss, reconnection, retries, duplicates, old positions | **Done** (built in Phase 5, checked again). Installable app and offline opening **done** in the integration round; push **pending** |
| 13 | Parents only their children, drivers only their trips; live location only in the running trip and until the child got off; access log; deletion requests decided by the office, scoped and verified; REST and Socket.IO permission tests | **Done** |
| 14 | Integration testing on Coimbatore against the requirement table | **Done**, see section 4 |
| 15 | README, installation, architecture, database (ER diagram checked against the schemas), API, AI/ML, results, demonstration guide, limitations | **Done** |
| – | **Redis** | **Done (local/demo).** Signed Memurai Developer Edition 8.2.3 (Redis-compatible 8.2.13) is extracted into `.tools/redis/8.2.3` and enabled with `REDIS_ENABLED=true`. Latest position and ETA are cached for 15 s under environment-labelled keys, with MongoDB fallback. Verified by `cache.test.js`, `redis-fallback.test.js` and a manual stop/restart of Memurai during a live test trip. Developer licence: automatic shutdown after 10 days and no production use |
| – | Integration round (section 12) | **Done:** MongoDB Atlas support (not connected: no credentials yet), weather, place search, traffic (needs a key), weather ML experiment, parent concerns, installable app and offline, QR attendance, dashboard limited to Coimbatore |
| – | **Pending** | Docker (Docker is not installed and no global install is allowed); browser push and email (need VAPID keys or an email account, and your decision); real-device testing; cloud deployment (needs approval). Atlas credentials are still not in `.env` |
| Follow-up | Mandatory features completed | Configurable arrival dwell, sixteen printable and downloadable reports, inferred delay contributors, and candidate ETA retraining from the dashboard. See section 13. |

## 3. AI results

**Route optimisation (Phase 8.1, Coimbatore, revised method file version 2): met.** In every repetition the optimiser is shorter in every comparison where both have a valid plan: 871.0 km against 752.5 km, a **13.6 %** saving. With five buses the optimiser finds valid plans where the baseline finds none; one scenario has too few seats and is proven infeasible. 0 capacity violations in every plan that passes the checks. The original registered criterion and method version 1 remain **not met** and are reported unchanged ([Phase 8.1 report](phase-8.1-report.md), [revised evaluation](test-results/phase-8.1-revised-evaluation.md)).

**ETA, LightGBM `eta-lgbm 1.0.0` (Phase 9):** trained once and tested once on held-out days of a Coimbatore dataset (740 simulated trips, 20 buses, 152 pickup locations, 230,047 positions).

| Measure | Baseline | Model |
|---|---:|---:|
| MAE (trips weighted equally) | 81.6 s | **79.0 s** |
| RMSE | **126.6 s** | 133.3 s |
| MAE, over 15 min remaining | **122.0 s** | 127.9 s |

Criterion (MAE below the baseline) **met by 3.2 %, but not statistically certain**: the 95 % range of the difference is −17.6 to +15.3 s. The model is worse for estimates more than 15 minutes ahead. In the app, the model is used only when the bus is on its route and the model answers within 1.5 s; otherwise the baseline is used. Details: [04 AI integration contract §4](04-ai-integration-contract.md).

**ETA-4 uncertainty check (21 December 2026):** the three held-out test days differ in their trip-weighted MAE improvement (baseline minus model): +15.3 s on 28 October, −17.6 s on 29 October and +10.0 s on 30 October, with a day-level standard deviation of 17.7 s. Reusing those three days cannot narrow the interval. With the same spread, roughly 12 unseen test days would be needed for a ±10 s half-width and about 48 for ±5 s. More simulated days from the same generator could narrow the uncertainty about the simulator, but not about real roads; resolving real-road accuracy needs real trips, which are not available. ETA-4 therefore remains **met by the registered criterion, not statistically certain**.

## 4. Requirement table (Phase 14)

| Requirement | Result | Evidence |
|---|---|---|
| 20 buses, 1,000 students | 20 buses, 1,000 students, 160 locations, 24 drivers, 1,328 parents | `data/demo/coimbatore` |
| Dataset ≥ 150 locations, 5 buses, 100 trips | 152 locations, 20 buses, 740 trips | Phase 9 dataset |
| GPS every 10 s | Every 10 s from the driver's phone and the simulator | Load test below |
| Parent update latency under 5 s | **Met**: 12,000 of 12,000 parent updates, median 38 ms, p99 126 ms, max 166 ms; 0 over 5 s | `npm run test:gps-load`, 21 Dec |
| Zero capacity violations | 0 (database validator, transactional allocations; 0 in every optimisation plan) | Backend tests; Phase 8.1 evaluation |
| Validated savings | 13.6 % on comparable plans (method v2); original criterion not met | Section 3 |
| ML MAE below baseline | 79.0 s against 81.6 s, not statistically certain | Section 3 |
| Delays over 5 minutes detected | Yes; exactly 5:00 is not late, 5:01 is; recovery at 4:00; stable IDs match the contract | Unit and integration tests |
| Notification deduplication | One per event and person, also when processed again | Integration tests |
| Late GPS never replaces a newer position | Conditional update; also a late child view in the parent app (fixed in Phase 14) | Integration and browser tests |
| No unauthorised parent tracking | Other children, stops and buses never reach the parent; no bus after drop-off, also on an open connection | Integration (REST and Socket.IO) and browser tests |
| Scoped, verified deletion | Only the child removed; shared trips and GPS kept and counted; verification stored | Integration and browser tests |

**Load test (21 December, current code, test databases, 10 minutes):** 20 buses, a position every 10 s, 5 office screens, 200 parents. 1,200 of 1,200 positions accepted, 0 request failures; storing p95 90 ms (p99 221 ms); office screens p95 65 ms; parents p95 72 ms; 0 messages to a parent about another bus; 0 disconnections; backend 6.2 % of one processor core on average, memory at most 238 MB. Deliveries are a little slower than in Phase 6 (parents p95 50 ms then), as each position now also judges delays and arrivals. The script fills the test databases with both cities' demonstration data, as in earlier phases. Full output: [phase-14.md](test-results/phase-14.md).

## 5. Automated and browser tests (branch `phase-10-13`, 21 December)

| Suite | Result |
|---|---|
| Lint (ESLint, Prettier) | Clean |
| Scripts | 35 passed |
| Backend (Vitest, MongoDB, Redis enabled) | 1,447 passed (40 files), including cache and fallback tests |
| Frontend unit | 64 passed |
| Browser, after the analytics and Socket.IO changes | Operations and management: 36 passed |
| Python (pytest) | 70 passed |
| Browser (Playwright, desktop, tablet, mobile) | Full run on 21 December after the Redis changes: 182 passed, 4 skipped, 0 failed (7.3 min). The 4 skips are by design (optimisation and a live simulation run on desktop only) |

An earlier full browser run was cut short when the computer shut down; it is not counted.

**Faults found and fixed in Phase 14:** analytics counted Chennai data in the same database (now limited to the configured city's schools), the per-route chart was unreadable with many routes (it now grows with its rows); and earlier: a menu group split in two (duplicate key error), an empty link name and a scrollable list without keyboard access (accessibility), and a parent-tracking race in which a view read just before a newer position moved the bus back. The race failed the parent test about 1 time in 4. After the fix, 15 runs passed; the 3 that did not pass hit the login rate limit, because one test was repeated many times within a minute.

## Screenshots

[`docs/screenshots/phase-10-13`](screenshots/phase-10-13): analytics, attendance, deletion requests, office notifications and AI performance (desktop); a parent's records and privacy, notifications and live tracking (mobile). Taken on 21 December from the simulation data. Earlier phases: `docs/screenshots/phase-2` to `phase-8`.

## 6. Database collections

32 collections, checked against the code: [03 Database](03-database.md) (ER diagram and fields). New in Phases 9–13: `modelVersions`, `notifications` (also the outbox), `attendance`, `deletionRequests`; in the integration round: `concerns`. Not built as planned: `notificationOutbox` (merged into `notifications`), `transportAttendance` (now `attendance`), `delayEvents` (delay state with the latest position).

While it ran, the earlier parallel draft may have created its own collections in the databases (for example `notificationOutbox`). Nothing was deleted; list and remove them only if you decide to.

## 7. Technology

Node.js 24, Express, Mongoose 9, Socket.IO; MongoDB 9 single-node replica set (port 27018); Redis-compatible cache via Memurai Developer Edition 8.2.3 (local/demo only); Svelte 5, Tailwind, Leaflet, Chart.js; Python 3.13, FastAPI, OR-Tools, LightGBM; OSRM (Coimbatore). No TypeScript; no other persistent database.

## 8. Known limitations

- Redis uses Memurai Developer Edition, which is for local development and demonstrations only: its licence stops it automatically after 10 days and forbids production use. Use official Redis on Linux or a licensed Memurai in production; the platform also works without Redis.
- Notifications are in-app only: no email, SMS or push. A parent without the app open sees them at the next visit.
- Browser GPS stops when the driver's phone locks the screen or switches app; the installable app has no background mode.
- Offline, the app opens but shows no data; only the driver's GPS positions are queued. Attendance and other changes need a connection.
- QR scanning with the camera needs a browser with `BarcodeDetector` (for example Chrome on Android); elsewhere the code is typed. Not tried on a real phone.
- The weather ETA model (`eta-lgbm-weather 1.0.0`) is better on simulated data only and is not used in the app.
- Traffic needs a free TomTom key; without it the traffic card explains how to get one.
- The ETA model's advantage is small and not statistically certain; it is worse beyond 15 minutes.
- Fuel figures are estimates from road distance and the bus's stated consumption.
- Single MongoDB node: transactions but no failover.
- All people, trips and positions are synthetic. Nothing was tested with real phones on real roads.
- Delays and notifications are judged from estimates of the live trip; the simulator's delays are simulated.

## 9. Side effects during testing

- Running `gps-sender` for the Phase 9 check marked the regular simulated trip "16 Foreshore Estate Link" (21 December) `ready`.
- An end-to-end trip from 20 December (`6b27fb5c6314d002c36de13f`) was left `in_progress` in the simulation database.
- Demonstration runs added two E2E schools to `bell_sim`.
- Browser tests on 21 December, run before the test cleanup covered the new collections, left 6 attendance records (and some E2E deletion requests and notifications) whose trips, students and schools were already removed. Analytics leaves them out, because it counts only the city's existing schools.

- On 21 December at 12:26:54 (local time) every service, MongoDB included, ended during a browser test run. The Windows System log shows why: "The process Explorer.EXE has initiated the power off of computer … on behalf of user …" (event 1074, reason "Other (Unplanned)"), then a fresh start at 13:20. MongoDB recovered normally; both databases kept their 33 collections. That run is not counted.
- The next full browser run (13:27 to 14:27) was interrupted twice by Windows Modern Standby (Kernel-Power 506/507: 13:29:11 to 14:14:24 and 14:14:24 to 14:22:46). The backend and MongoDB logs have gaps at exactly those times, and one login request took 494 s. The 6 tests that timed out in those windows passed when rerun; the other 5 failures were real faults, fixed (section 12).
- A read-only dry run on 21 December listed what tests left behind ([test-records-dry-run.md](test-results/test-records-dry-run.md)): in `bell_sim`, 9 E2E deletion requests, 6 attendance records and 66 notifications whose students or trips no longer exist, 4 regular simulated trips of 18 December still `in_progress`, and the empty collection `notificationOutbox`. `bell` had none. **Nothing was deleted**: it waits for your approval.

All are in the simulation database. None was corrected, because corrections in the database need your approval.

## 10. Commits (local, not pushed)

`main`, all local: Phase 9 `59fd019`; Phases 10–15 `78084cc`, `d85786c`, `557c8db`; integration round `ffbcb1d` (weather experiment registered before training), `0afc59d` (Atlas, dry run, weather, places, traffic, weather ML), `dcb448f` (parent concerns), `d3a690e` (installable app), `19cf599` (QR attendance, dashboard for the city, experiments kept out of live use, panel fix), and `ba9260c` (deviation events and backup verification).

Local follow-up commits include `8fce415` and `2223376` for arrival dwell and formatting, `c7391dd` and `197297a` for the reports, `46a5179` for inferred delay causes, `b0d6a4b` for dashboard retraining, and `5563f80` for regression coverage.

The Redis/Memurai integration and this documentation update are in the final local commit of this round (not pushed).

## 11. Start and demonstrate

```sh
npm start      # MongoDB, OSRM, AI service, backend, frontend
npm run seed   # once
npm stop
```

Open <http://127.0.0.1:5273>, "Use simulated data", `admin1@example.com` with the password from `.env.demo`. The full flow: [demonstration guide](demonstration-guide.md).

## 12. Integration round (21 December 2026)

Governed by the "Final Integration, MongoDB Atlas & Public API Enhancement" prompt. Coimbatore only.

### MongoDB Atlas: ready, not connected

- **Where to configure:** in `.env` at the project root (never committed), set `MONGODB_TARGET=atlas` and `MONGODB_ATLAS_URI=mongodb+srv://<db_username>:<db_password>@bell.vjnyjwy.mongodb.net/`. Keep `MONGODB_URI` as the local database. `MONGODB_TARGET=local` (the default) goes back to local MongoDB. Use the existing cluster; no second cluster is needed.
- **Obtaining the credentials (exact steps):** in Atlas open project **bell** → cluster **bell** → **Connect** → **Drivers** → Node.js and copy the connection string. In **Database Access** create or confirm a database user with read/write access to `bell`, `bell_sim` and the scratch database `bell_connection_check` (for example `readWrite` on those databases, or `readWriteAnyDatabase`). In **Network Access** add this computer's current public IP address (**My Current IP Address**). Replace the user and password placeholders in the string; percent-encode special characters such as `@` as `%40`; leave the database name out. Put the string in `.env` as `MONGODB_ATLAS_URI=...`, keeping `MONGODB_TARGET=local` until the checks pass. Never commit `.env`.
- The same database names are used on both: `bell` (real data) and `bell_sim` (simulation). With Atlas selected, `npm start` does not start local MongoDB. Tests always use the local `bell_test` databases, and the browser tests refuse to run against Atlas unless `E2E_ON_ATLAS=true`. Connections without TLS are refused.
- **Check before use:** `npm run check-atlas` tests the connection, TLS, transactions (commit and rollback), change streams and the space used. It prints only the host name, never the password. **Not run yet:** there are no credentials in `.env` (`MONGODB_ATLAS_URI` is empty, `MONGODB_TARGET=local`).
- **Local preflight (21 December 2026, read-only):** 33 collections (32 models plus the leftover empty `notificationOutbox`) and 140 indexes in each database. `bell`: 210 documents, 0.92 MB with indexes. `bell_sim`: 104,094 documents, 68.14 MB with indexes. Total **69.06 MB** of the 512 MB Free tier limit. No unique-index conflicts; existing `bell_sim` orphans (28 `trips.driverId`, 6 `attendance.tripId`, 6 `attendance.studentId`, 27 `notifications.userId`) are preserved. Details: [Atlas migration preflight](test-results/atlas-preflight.md).
- **Dry run and transfer:** `node scripts/transfer-to-atlas.mjs` (or `npm run transfer-to-atlas`) shows a plan only. **Blocked on credentials:** it exits with `MONGODB_ATLAS_URI is empty in .env.` A local rehearsal against a temporary empty MongoDB copied 210 + 92,048 documents (skipping sessions and rate limits), including the empty `notificationOutbox` after a fix, and matched all counts, `_id` hashes and 21 relations; the temporary server was removed. The real Atlas dry run, existing-data check and copy have not run and wait for credentials and your approval.
- **Copy rules:** `--apply --confirm bell,bell_sim` refuses Atlas databases that are not empty, keeps original IDs, skips sessions and rate limits, and compares counts, ID checksums and 21 relations afterwards. Nothing on Atlas is overwritten or deleted.
- Details: [16 Atlas and public APIs](16-atlas-and-public-apis.md). Deployment architecture, environment variables and the production checklist: [18 Deployment plan](18-deployment-plan.md). Nothing has been deployed.

### Deployment preparation (21 December 2026)

A deployment plan was prepared without creating resources or deploying anything: [18 Deployment plan](18-deployment-plan.md). Recommended option: one small Linux VPS (2 vCPU / 4 GB RAM, roughly USD 6-15 per month) running Caddy for HTTPS and the static Svelte build, one Node.js backend, the Python AI service, self-hosted OSRM for Coimbatore and official Redis 8, using the existing Atlas cluster and keeping local MongoDB as rollback. The plan covers hosting alternatives, required environment variables, AI artifact/dataset and OSRM map provisioning, reverse-proxy/WebSocket/cookie requirements, production database preparation, backups and rollback. Blockers: Atlas credentials, explicit migration/deployment approval, server/domain and production secrets, and container files if Docker is chosen; the local Memurai Developer Edition is not for production.

### Redis cache with signed Memurai (local/demo)

- **Installed:** the official Memurai download-link API returned `Memurai-for-Redis-v8.2.3.msi` (14,639,104 bytes, SHA-256 `52fac211f47c74c16d2ef026ab7a91ae54bba02bde9aa92de959271fae85ee55`). Authenticode is valid for `memurai.exe`, `memurai-cli.exe`, `memurai-check-aof.exe` and `memurai-check-rdb.exe` (signer `CN="Janea Systems, Inc."`, issuer `GlobalSign GCC R45 EV CodeSigning CA 2020`, valid to 18-09-2027). It was extracted with `msiexec /a` into `.tools/redis/8.2.3/Memurai`; nothing was installed system-wide. The old community 8.12.2 build remains in `.tools/redis/8.12.2` but is not used.
- **Integrated:** `config/tools.json` pins Memurai 8.2.3 and its checksum; `scripts/setup-tools.mjs` supports the vendor download link and administrative MSI extraction; `scripts/lib/paths.mjs` and `scripts/lib/service-list.mjs` start and stop `memurai.exe`/`memurai-cli.exe`; `.env` has `REDIS_ENABLED=true`. The server reports `memurai_version:8.2.3`, `redis_version:8.2.13`, listens only on 127.0.0.1:6379 with a password, and writes nothing to disk.
- **Application cache:** `backend/src/services/latestPositionCache.js` caches the `LatestPosition` document (position and ETA) for 15 seconds under `latest-position:<environment>:<tripId>`. `trackService.js` refreshes it after GPS writes and acknowledgements; `tripService.js` invalidates it on status changes and reassignments; `tripService.js`, `familyService.js` and dashboard summaries read through it. MongoDB remains the source of truth; reads fall back to MongoDB when Redis is unavailable.
- **Verification:** `backend/tests/integration/cache.test.js` and `redis-fallback.test.js` passed against real Redis (cached read, Redis unavailable mid-trip, MongoDB fallback, cache refilled after recovery). A manual check stopped the running Memurai service during a live test trip: the next GPS point was accepted (HTTP 200), the trip read came from MongoDB (`live`, `ok`, moved position), and after restarting Memurai the cache filled again. The running backend logged `Redis unavailable; continuing without the cache` and later `Redis connected`.
- **Licence limit:** the included Developer Edition log states production use is not allowed and the licence enforces automatic shutdown after 10 days. This is a local development/demo installation only; production needs official Redis on Linux or a licensed Memurai.

### Public services

| Service | Use | State |
|---|---|---|
| Open-Meteo | Coimbatore weather on the admin dashboard, with its source and time; historical weather for ML | **Working** (live check: 26.4 °C, clear). Free, non-commercial, no key, CC BY 4.0 |
| Nominatim (OpenStreetMap) | Search places and addresses in Coimbatore when adding a stop, shown on the map | **Working**. At most 1 request per second, cached for 24 h; emails and phone numbers are refused; manual positions still work |
| TomTom Traffic Flow | Speed and congestion on 5 main roads | **Built, needs a free key** (`TOMTOM_API_KEY`); without one the card explains the setup. Cached 10 min, never per GPS point |
| FakerAPI, RandomUser, Mockaroo | Synthetic people | **Not used**: the existing synthetic data is enough, and RandomUser's photos show real people |

### ETA with weather (simulated data only)

Registered before training (commit `ffbcb1d`), trained and tested once. Trips weighted equally:

| Model | MAE | RMSE |
|---|---:|---:|
| Baseline | 81.6 s | 126.6 s |
| `eta-lgbm 1.0.0` | 79.0 s | 133.3 s |
| `eta-lgbm-weather 1.0.0` | **56.9 s** | **95.1 s** |

The registered criterion was met: 28.0 % better than 1.0.0, and the 95 % range of the improvement on the baseline is 13.8 to 31.3 s. **Caveats:** the weather and its effect on speed are simulated (factors 1, 0.88 and 0.72 for clear, rain and heavy rain); the validation and test days were all clear. This says nothing about real roads. The model is not used in the app, because live weather is not yet passed to the AI service. The existing model, baseline and results are unchanged.

### New in the app

- **Parent concerns:** a parent raises a concern about their own child; the office replies and resolves it. Only that parent is told; there are at most 5 open concerns per parent. Concerns are deleted with the child on an approved deletion request.
- **Installable app and offline:** a manifest and a service worker that keeps only the application files, never server answers. [17](17-pwa-and-offline.md).
- **QR attendance:** the office prints a transport card; the driver scans it (camera or typed code) to record boarding, then getting off. [15](15-operations-and-privacy.md#qr-transport-cards-added-21-december-2026).
- **Dashboard:** without a chosen school it now counts only Coimbatore schools (and students without a school), as analytics already did. Before, the simulation data's Chennai schools were counted too.

### Tests of this round

All on the isolated test databases (`bell_test`, `bell_test_sim`) unless stated; measured on 21 December 2026.

| Suite | Result |
|---|---|
| Lint (ESLint, Prettier) | Clean |
| Scripts (`node --test`) | 35 passed |
| Backend (Vitest with MongoDB, Redis enabled) | 1,447 passed (40 files), 0 skipped |
| Frontend unit | 64 passed |
| Python (pytest) | 70 passed |
| Browser (Playwright, desktop, tablet, mobile, simulation database) | **182 passed, 4 skipped, 0 failed** (7.3 min), after the Redis changes. The 4 skips are by design: optimisation and a live simulation run on desktop only |

**Live checks** (running app, simulation data, Coimbatore):
- **Weather against the real network:** a real Open-Meteo reading (29.4 °C, clear sky); a second request within 15 minutes came from the cache. With the network cut and the clock moved 16 minutes on, the last reading stayed, marked old, with "Open-Meteo did not answer", and no new request was made for 2 minutes. Without any earlier reading the answer was "not available", with the reason, and no error.
- **Place search:** "Ukkadam bus stand" returned Ukkadam Bus Stand (10.9883, 76.9619); a search for an email address was refused (`PERSONAL_DATA`).
- **Traffic:** "not available" with the setup explanation (no TomTom key).
- **ETA models:** `eta-lgbm 1.0.0` active and offered; `eta-lgbm-weather 1.0.0` listed as not offered; activating it was refused (`NOT_OFFERED`).
- **Deviation events in the browser run:** 9 early arrivals (test trips run ahead of their timetable), each told to the 5 office users; no route deviations, unexpected stops or missed stops were raised by the simulated trips.
- **Backup and restore:** both databases backed up (`bell` 199 documents, `bell_sim` 94,373, 11.4 MB compressed) and restored completely into scratch databases (section 13, OPS-1).
- **Atlas:** **not connected.** `MONGODB_TARGET=local` and `MONGODB_ATLAS_URI` is empty, so all data is in local MongoDB.

**Faults found in this round and fixed:**
- The weather experiment was registered automatically from the artifacts folder. Its results have another shape, so the AI performance page failed to render. It could also have been switched on, although live estimates do not provide its rain input. Now the AI service offers only models on its current features, the backend refuses to activate any other, and the page explains it.
- The notification panel stayed open when the page changed without a click, so it repeated the page's content (one browser test failed by timing). It now closes on every page change.
- The offline bar, written with `<svelte:window>` handlers, made that same browser test fail every time. The cause was not found; plain listeners removed the failure.
- The dashboard counted the simulation data's Chennai schools; it now counts the configured city's schools only. Students without a school are still counted.

### Follow-up verification on 21 December 2026

A simulated administrator started ETA training from the dashboard. Candidate `eta-lgbm 71c4f09da4374dea8b1fedf0f215ea54` appeared for review after evaluation. On the same 111 held-out simulated trips as the registered experiment, it reproduced the model MAE of 79.0 s and baseline MAE of 81.6 s. Activation remains a separate administrator action.

Mobile Chrome displayed all sixteen reports with repeated route names in the data, applied a bus filter, passed the automated accessibility check and generated a PDF. The browser regression tests also cover CSV downloads, print layout, and a GPS-inferred contributor shown separately from a driver's account.

### Needs your answer

1. Delete the test records listed by the dry run (section 9)?
2. Put the Atlas credentials in `.env` (`MONGODB_ATLAS_URI`, and `MONGODB_TARGET=atlas` when you want to use it). Then approve the transfer after `npm run check-atlas` passes?
3. Optional: a free TomTom key in `TOMTOM_API_KEY` to show live traffic.
4. Change the 4 simulated trips of 18 December that are still `in_progress`?

For deployment, choose official Redis on Linux or a licensed Memurai; the current Developer Edition is local/demo only.

## 13. Mandatory requirements against the specification (checked 21 December 2026)

The 48 mandatory requirements of [01 Requirements §1](01-requirements.md), checked against the code and tests of `main`. **Partial** and **not built** are stated plainly; nothing is counted as done without a test or a measurement.

| ID | State | Evidence or what is missing |
|---|---|---|
| AUT-1–3 | Done | Login, revocable sessions, five roles on every route, ownership over REST and Socket.IO (integration tests) |
| FLT-1–2, DRV-1–2 | Done | Fleet and driver records, expiry, availability, no conflicting assignment (integration and browser tests) |
| STU-1–2 | Done | Students, guardians, map positions; CSV import of 1,000 rows with row errors |
| SEA-1–3 | Done | Allocation, waiting list, refusals; capacity never exceeded (concurrency test and database validator) |
| RTE-1 | Done | Route editing, ordered stops, versions |
| OPT-1–4 | Done; acceptance: revised method met, original criterion not met | Section 3 and the Phase 8.1 report |
| TRP-1–2 | Done | Lifecycle with interrupted and cancelled; planned against actual |
| GPS-1–4 | Done | 10 s from the phone, offline queue, invalid and late points (tests) |
| TRK-1–2 | Done | Live map; parents updated within 5 s (load test: 12,000 of 12,000, max 166 ms) |
| PAR-1 | Done | Children, bus, times, ETA, delays, history, **concerns** (this round), deletion requests |
| SIM-1–2 | Done | Seeded simulator; dataset of 152 locations, 20 buses, 740 trips |
| ETA-1–3 | Done | One baseline in both languages; fallback; trained and tested on whole held-out days |
| ETA-4 | Met, not statistically certain | 79.0 s against 81.6 s (section 3) |
| ETA-5 | Done | Settings managers can start and monitor candidate training from AI performance. Each version uses the registered simulation dataset and requires a separate activation decision. |
| DLY-1 | Done | Predicted delay above 5:00, stable event IDs (boundary tests) |
| DLY-2 | Done (this round) | Delay and recovery earlier; now also early arrival (over 5 min), route deviation, unexpected stop (3 min still away from the stops) and missed stop, told to the office and to the family of a missed stop. Unit boundary tests cover each event; the integration test in `tracking.test.js` drives simulated GPS positions for all four events, including early arrival added on 21 December. The live simulator engine still has no detour or stop-skip fault, so one-click simulator scenarios per event remain a documented gap |
| DLY-3 | Done | Trip details show evidence of a late start, an off-route episode or an extended stop as possible contributors when a trip is delayed. Driver reports appear separately. |
| GEO-1 | Done | Arrival requires consecutive positions inside the accuracy-adjusted geofence and the configured minimum dwell time. |
| GEO-2 | Done | Only the driver (by hand or by card) records boarding |
| NTF-1 | Done in the app | History, read state, channel choice saved; email and phone channels are not sent (pending) |
| NTF-2 | Done | One document per event and person, retries, delivery state |
| ATT-1 | Done | Driver-confirmed boarding, drop-off and absence with times; also by QR card (this round) |
| REP-1 | Done | Sixteen tables, each with CSV export, plus a print view. Period, school, bus, driver and route filters narrow trip reports. School approvals and model evaluations are labelled with their own scope. |
| PWA-1 | Done (this round) | Installable, offline shell, GPS queue sent when back online; not tried on a real phone |
| PRV-1–2 | Done | Deletion with verification; location access log; retention settings |
| SEC-1 | Done | Validation, rate limits, Helmet, CORS, injection protection, internal key for the AI service |
| OPS-1 | Done (this round) | Health checks, structured logs, timeouts; **backup and a real restore**: `npm run backup`, then `npm run restore-check` restored all 33 collections of both databases (199 and 94,373 documents) into scratch databases, with matching counts, ID checksums and indexes, and removed them again |
| OPS-2 | Done | Redis (Memurai Developer Edition 8.2.3) caches latest positions and ETA for 15 s with environment-labelled keys; `cache.test.js` and `redis-fallback.test.js` verify cached reads, stopping Redis mid-trip, MongoDB fallback and recovery, plus a manual service stop/restart during a live test trip |
| UIX-1 | Done | Automated accessibility checks on three screen sizes in every browser test |
| DOC-1 | Done | Documents 00-18, reports and guides, updated in this round |

**Summary of the 48:** 47 done, one met with statistical uncertainty (ETA-4), and none pending. DLY-2 still lacks one-click simulator scenarios per event; its four events are covered by unit and integration tests using simulated GPS positions.
