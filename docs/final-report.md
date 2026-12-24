# Final report: Phases 9–15 and the integration round

## Pilot readiness enhancements, 24 December 2026 (branch `enhance/pilot-readiness`, read this first)

Approved change: `openspec/changes/prepare-pilot-readiness/` (all four areas, with the owner's decisions of 23 December). Built on its own branch from `398a941`, which stays the rollback baseline on `main`. Nothing was pushed, merged or deployed. On Atlas only the approved additions were made (below); no record was changed or removed.

### What was added

| Area | Result |
|---|---|
| 1. Login history and sessions (Super Admin only) | Role recorded also on failed logins and logouts of known accounts; device (browser and system) on every audit entry; User Sessions shows open, ended and expired sessions, who ended one and why, with search and filters by role, device and last activity; ended and expired sessions kept 90 days (the existing 7-day index is changed in place, nothing deleted). Older entries show "role not recorded" or "device not recorded"; nothing is filled in afterwards |
| 2. Simpler office screens | Dashboard starts with "Needs attention"; charts, map, activity and conditions are sections opened on demand (the map loads only when opened); seat allocation shows School, Direction and Search with the rest under "More filters"; plain words on AI Optimisation; notifications filtered by kind and marked read per kind; on phones a one-row top bar and scrolling tab strips |
| 3. Parent absence notice and contact | Parents tell the office a child is not travelling (morning, evening or both, today to 14 days ahead, optional reason) and can take it back until the trip starts; then they get the office number. The driver sees "Parent: not travelling" without the reason and confirms announced children absent in one tap (boarded children skipped). The office's Attendance page lists the day's notices with the reason and can show only those children. Optional transport office phone per school; a Transport office card for parents and students; no driver's own number |
| 4. Retention and storage | New audit entries kept 90 days (`AUDIT_RETENTION_DAYS`), new GPS history 30 days (`gpsRetentionDays`); existing records keep their own expiry. `npm run storage-report` (read-only) projects the databases against the Atlas Free tier. Railway plan added to [18 Deployment plan](18-deployment-plan.md) section 9 |

### Faults found and fixed during this work

| Fault | Fix |
|---|---|
| Two status messages announced at once in the new absence form (nested live regions) | Removed the extra roles; the message component already announces |
| The dashboard and analytics browser tests expected charts drawn on load (charts are now opened on demand) and checked the layout while a chart was still at print width after print emulation | The tests open the sections; the analytics test waits until the chart has been redrawn, then runs the same layout and accessibility checks |
| The database document said location access logs follow the GPS setting | They are kept a fixed 180 days; corrected |
| The storage report printed a long driver trace when it could not connect | One line with the host name only |

### Test results (24 December 2026, this computer; local MongoDB, isolated test copies)

| Suite | Result |
|---|---|
| Backend unit and integration | **1,751 passed**, 0 failed (46 files) |
| Frontend unit | **74 passed** |
| Scripts | **43 passed** |
| Python AI | **70 passed** |
| Browser (Playwright, phone, tablet and desktop; restored copies `bell_test` and `bell_test_sim`) | **243 passed, 0 failed, 12 skipped by design** (tests that change shared state run in one browser; phone-only layouts) |
| Lint (ESLint and Prettier) and production build | Clean; build succeeds |

New tests cover: login history and the three session views; refusal of every audit and session view to the five other roles through the API and the pages; the session index change keeping every document; parent ownership, other roles refused, city isolation, the 14-day and trip-started rules, cancelling, one-tap confirmation, audit entries without the reason, the daily limit, contacts, and deletion of a child's notices with the child's data; existing audit entries keeping their expiry after starting with 90 days; and the storage report changing nothing (database hashes and counts before and after).

### Storage (local copy of the migrated data, read-only)

83.4 MB of data and indexes now (16% of 512 MB). At the growth of the last 14 days, which is inflated by automated tests and simulations (for example 4,301 audit entries and 2,182 GPS points a day on average), the projection is 226 MB in 30 days, 428 MB in 90 days and the limit in about 217 days. A real school's day differs; measure again after a pilot week.

### Atlas verification (24 December 2026, approved additions; this computer's IP allowed)

| Step | Result |
|---|---|
| Connection | Atlas reachable from the newly allowed IP; round trip from this mobile network about 150 ms (73 to 228 ms) |
| Before any change | `bell` 33 collections, 274 documents; `bell_sim` 34 collections, 109,784 documents; counts, index lists and a hash of every record id written down |
| Backup | Fresh `mongodump` of both databases (`.data/backups/atlas-snapshot-2026-12-24T06-13-21-728Z`, not in Git), proven by restoring it into the local test copies: all 67 collections identical in count and id hash |
| Expected changes (dry check) | Exactly the approved ones, in both databases: the `absenceNotices` collection with its indexes, the sessions index on `revokedAt` + `lastUsedAt`, and the session expiry from 604,800 s (7 days) to 7,776,000 s (90 days) |
| Applied | `npm run prepare-database -- --apply`; the dry check then reports nothing missing |
| Records preserved | After the change every collection has the same count and the same record ids as before; the only differences are the three index changes above and the new empty collection |
| App on Atlas | Started from this branch; the backend's only database connections go to the three Atlas nodes |
| Browser tests on Atlas (tests that create only E2E records, removed afterwards; the notification test that would mark the demo notifications read was left out) | 20 of 21 passed on desktop: every role's home page, a typed address refused, login and logout, audit filters and download, ending a session, the session views, the retention notice, and Transport Admin, Transport Staff, Driver, Parent and Student refused the audit log and sessions. The parent absence flow passed on desktop and phone. The six-role login test passed in one run and ran out of its 30-second budget in the next: it logs in six people one after the other, at 2.0 to 2.7 s a login on this link |
| After the tests | Compared with the state after the change: only the audit log (+150), sessions (+83), login-limit counters (17, expire in 15 minutes) and today's 32 planned trips grew. No E2E record is left; the absence notices the tests made were removed (the browser test cleanup gained that step today) |
| Storage on Atlas | 87.7 MB of data and indexes (17% of 512 MB). New audit entries now expire after 90 days and ended sessions after 90 days; older audit entries keep their December 2027 date |

### Faster parent pages on a distant database

The parent's children list read its data in a chain of about ten database round trips. The reads that do not need each other's answers now run at the same time. Measured on Atlas from this computer at a similar round trip: warm calls 890 ms instead of 1,550 to 2,070 ms; the first call of a day, which also plans the day, 4.2 s instead of 5.7 s. Same answers: the family, student portal, absence, notification, operations, tracking and multi-city suites pass.

### Remaining drawbacks found today

- **Atlas latency from this computer:** logins take 2.0 to 2.7 s and pages 1 to 2.5 s at about 150 ms a round trip. The dashboard after a reload is close to 5 s. Deploying the app next to the Atlas cluster removes most of this; measure there before deciding on more work (login and dashboard queries can be combined in the same way as above).
- **Free tier growth:** at the last 14 days' rate, inflated by automated tests on the shared copy (up to 20,517 audit entries on one day), Atlas would pass 512 MB in about 87 days. Audit entries are 60% of the data. Keep browser tests on the local copies. The test-generated audit entries of 17 to 23 December are kept, as decided on 24 December; storage is watched with `npm run storage-report -- --target atlas`.
- **Older test leftovers in `bell_sim`:** the 81 test records were removed with approval (see below). The 2 trips left running from 18 and 21 December stay open, unchanged; their closure is handed to `enhance/safety-security`.
- **One intermittent backend test:** see the follow-up checks below; not reproduced in 12 later runs.

### Approved cleanup and final verification, 24 December 2026 (evening)

Details are in [test-results/bell-sim-test-leftovers-2026-12-24.md](test-results/bell-sim-test-leftovers-2026-12-24.md).

**Cleanup:** the 81 approved test records were removed from Atlas `bell_sim`:
- 9 deletion requests;
- 6 attendance records;
- 66 notifications.

How it was done:
- a fresh backup, proven by a local restore (69 of 69 collections identical);
- a dry run against the exact ids, with every record still matching its evidence and no document in either database mentioning any of them;
- deletion by id in one transaction, recorded in the audit log as `data.test_records_removed`.

The other 65 collections and the live `bell` database are unchanged, and the 21 relations have no orphans.

**Audit history:** every entry kept, with its expiry unchanged.

**Two trips left running:** not closed, needs the owner's decision. Each was started by the simulation with 39 and 42 children on board and has no boarding or drop-off mark. Completing either would tell all 81 families "Trip completed" today.

**Verification on Atlas after the cleanup:**

| Check | Result |
|---|---|
| Browser tests on Atlas (the same 21 as in the morning) | **21 of 21 passed**. The six-role login test took 21 s against its 30 s limit; Atlas now answers this computer in about 60 ms, against 150 ms in the morning |
| Parent absence flow on Atlas, desktop and phone | 2 of 2 passed |
| Direct API calls, all six roles | Every role logs in and reads its own account. Only Super Admin gets the audit log, its download and the sessions (200). Transport Admin, Transport Staff, Driver, Parent and Student are refused all three (403). Super Admin sees the cleanup entry |
| After the tests | Only the audit log (+142), sessions (+49) and login-limit counters (42, expire after 15 minutes) grew. No E2E record is left. Relations have no orphans. Demo database ready |

Side effects:
- my first API check used wrong demo usernames, so it recorded six failed logins (two each for `driver1`, `parent436` and `student334`) in the audit log;
- my check script left its sessions open (corrected in the final maintenance section below).

### Final maintenance, 24 December 2026 (late evening)

**Closing the two trips left running: stopped, because the app has no suitable way.**

The approval asked for an administrative closure with no message to families, without presenting the trips as completed. Every existing way breaks one of those conditions:

| Existing action | What it does to these trips | Why it was not used |
|---|---|---|
| Complete (office, with a reason) | Status "completed"; sends "Trip completed" to 52 + 56 = 108 parents | Messages families, and records the trips as completed journeys |
| Interrupt, then cancel (office, with a reason) | Interrupting sends no message. Cancelling sends "<trip> was cancelled. <reason>" to the same 108 parents | Messages families |
| Interrupt only | Quiet, with the reason and an audit entry | The trip stays unfinished: it still counts as running for its bus and driver |

So nothing was changed: no backup, no dry run, no write. Writing a status directly in MongoDB, or changing the code, was ruled out. The trips are as before: running, 3 history entries, 91 GPS points each, and no notification, attendance or incident record.

A clean closure needs a small code change after the freeze, for example a cancellation by the office that tells no one for trips from an earlier day, with its own audit entry. That needs approval.

**Leftover Super Admin sessions: ended.**
- I corrected my earlier report of one leftover session. My check script's logout calls had sent no login cookie, so they ended nothing.
- All four Super Admin sessions it opened (device "node", 11:32 to 11:33 UTC) were still open. They were ended through the account's own "end one of my sessions" action at 11:39 UTC: four `auth.session_ended` entries, reason "ended by the user". (The administrators' session ending refuses one's own account.)
- That run logged itself out properly with the cookie.
- The six failed-login entries are kept.
- The other nine sessions the same script opened were ended after approval. Each was rechecked before ending: device "node", opened 11:32:30 to 11:33:16 UTC, still open.

  | Account | Sessions |
  |---|---:|
  | Transport Admin `admin1` | 3 |
  | Transport Staff `staff1` | 3 |
  | `driver1` | 1 |
  | `parent436` | 1 |
  | `student334` | 1 |

  The 13 successful logins in that window match these nine plus the four above. They were ended by Super Admin through the sessions page action (`DELETE /sessions/:id`): nine `user.session_ended` entries, reason "ended by an administrator". No other session was ended; 31 other open sessions from older scripts were left alone.

**Outstanding: closing trips left running.** Two simulation trips stay "in progress", unchanged, as decided:
- `6b24c7cdc6840fba4a0b8940`, 14 Tollgate, 18 December;
- `6b295db90e9819d2ce4ccf34`, 16 Appanaickenpalayam, 21 December.

The app has no way to close a running trip without messaging families or recording it as completed. That function is handed to the drawback rectification work on `enhance/safety-security`.

**Freeze:** `enhance/pilot-readiness` is frozen with this commit for later integration with `enhance/safety-security`. It is not pushed or merged; `main` stays at `398a941`. The demo app keeps running on Atlas.

The live `bell` database was not touched by any of this.

### Follow-up checks, 24 December 2026 (afternoon, read-only on Atlas)

**Atlas browser test timeout: network latency multiplied by sequential round trips.** It is not a test-design or functional fault. The test "each role logs in and sees its home" logs in all six roles in turn:
- locally it takes 6.2 to 6.6 s;
- on Atlas it takes 31 to 37 s, against its 30 s limit.

Server-side, a login on Atlas took a median of 2,240 ms (90th percentile 3,027 ms):
- the password check (bcrypt cost 12) takes 319 ms and does not depend on the database;
- the rest is about 13 database steps that run one after another (user, rate-limit counters, a transaction writing the session and the audit entry, limiter release, loading the actor), each paying one round trip of 60 to 150 ms from this computer.

The test was not changed. Each role's login also passes separately on Atlas. The fix, if hosting near Atlas does not remove it, is to combine those login steps.

**Intermittent backend test:** "the live list and the history of a trip need the right to track all buses, and each look is recorded" (`backend/tests/integration/tracking.test.js`).
- It failed once, at about 12:10 IST, and its failure output was not kept.
- It has since passed in every run:
  - 2 reruns of the same seven-suite group;
  - 2 runs of the tracking suite alone (27 of 27);
  - 8 back-to-back runs of the seven-suite group (82 of 82 each);
  - the full backend suite (1,751 of 1,751).
- The code it tests waits for the access record before answering, so no cause was found and no code was changed.

Four other failures in the first repeat loop came from the computer sleeping, 13:01 to 16:23 ("server monitor timeout"), not from the code.

**Test leftovers and test audit entries:** an exact inventory and a cleanup proposal are in [test-results/bell-sim-test-leftovers-2026-12-24.md](test-results/bell-sim-test-leftovers-2026-12-24.md). They cover:
- 81 test records with ids and evidence, none referred to by any other record;
- 2 trips left running;
- 41,547 audit entries made by or about tests, 67% of the audit log.

Nothing was deleted.

**Storage:** 87.6 MB of 512 MB (17%) on 24 December. For real use, one bus with 40 children needs about 42 MB at steady state (GPS 30 days, audit and notifications 90 days), plus 4.6 MB a year of trips. The free tier therefore holds a pilot of about 9 buses; a larger fleet needs a paid tier or a longer GPS interval. The calculation is in the same document.

### Remaining performance and verification limits

- **Atlas latency from this computer:** about 60 ms per round trip on the current network, up to 150 ms earlier.
  - Server medians on Atlas: dashboard 3.1 s, seat allocation summary 2.9 s, driver trips 2.2 s, parent children 0.9 s (after the change above), session check 0.6 s.
  - Hosting next to the cluster should remove most of this, but it has not been measured there.
- **Mobile network IP changes:** Atlas refused this computer three times on 23 and 24 December because the public IP changed after a reconnect or sleep. The demo needs a current Atlas access entry. Railway's Hobby plan has no fixed outgoing IP.
- **Not verified:**
  - Redis on Linux (only Memurai on Windows has been tested);
  - background GPS on real phones;
  - real buses and real devices;
  - Railway hosting.

## 0. Final verification, 23 December 2026

Everything in this section was run on 23 December 2026 against `main` at `7dd1369` plus the fixes listed below. Coimbatore is the demonstration city; Chennai data and its OSRM router are kept and were not changed.

### State

| Area | State |
|---|---|
| Features (all portals and workflows) | **Complete and verified locally**: see the test results and coverage below |
| MongoDB Atlas | **Migrated and connected** (`MONGODB_TARGET=atlas`, approved 23 December). 108,248 documents in 63 collections copied; counts, `_id` hashes, index names, 21 relations and full document contents verified. The app read and wrote Atlas with local MongoDB stopped. Reverified the night of 23 December (0 records missing, indexes and relations identical) and the app runs on it. This computer's mobile IP changes, so a temporary `0.0.0.0/0` access entry is in place for 6 hours: remove it afterwards |
| Deployment | **Not deployed.** Plan updated: [18 Deployment plan](18-deployment-plan.md) |
| Git | `main`, local commits only, never pushed: `c051504`, `12fc25a`, `4ed53bf`, `d8f71aa`, `b114e78`, `0def337`, `f6bd5e2` and the final documentation commit |

### Faults found today and fixed

| # | Fault | Effect | Fix |
|---|---|---|---|
| 1 | `backend/src/config/env.js` defined `OSRM_CITY_URLS` twice (added by the 23 December Chennai OSRM commit) | `npm run lint` failed (`no-dupe-keys`); both definitions were identical, so runtime behaviour was unaffected | Duplicate removed |
| 2 | `npm run restore-check` chose the newest backup folder by name, so the `demo-json-coimbatore-…` export folder won over timestamped backups | "No complete backup found" right after a successful backup: the restore proof could not run | Only folders containing an archive of every database are considered |
| 3 | `transfer-to-atlas` created collections that are not application models without their indexes | On Atlas, `bell_sim.externalDataCache` would have lost its unique `key` index and its TTL expiry index | Missing source indexes are recreated on the target before documents are copied |
| 4 | `transfer-to-atlas` verification compared counts, `_id` hashes and relations but not indexes | Index loss (fault 3) would have passed unnoticed | Index names of every collection are now compared too |
| 5 | Uncommitted README/architecture text claimed "67 pages" and "frozen for submission" | Inaccurate documentation | Corrected to 64 pages and the verified status |

No test was weakened, skipped or removed.

### Test results (23 December 2026, this computer)

| Suite | Result |
|---|---|
| Lint (ESLint + Prettier) | Clean (after fix 1) |
| Scripts (`node --test`) | **38 passed**, 0 failed |
| Backend (Vitest, real MongoDB test databases, Redis enabled) | **1,658 passed** (43 files), 0 failed, 270 s; includes multi-city isolation, RBAC/REST/Socket.IO permission, cache and Redis-fallback tests |
| Frontend unit (Vitest) | **70 passed** (11 files) |
| Python AI/ML (pytest) | **70 passed** |
| Browser (Playwright, installed Chrome, mobile 390 px, tablet 820 px, desktop 1440 px) | **201 passed, 6 skipped, 0 failed** (5.3 min). The skips are by design: optimisation and the live simulator run on desktop only (one at a time); the quick-menu test is mobile only |
| Accessibility | axe-core WCAG 2.0/2.1/2.2 A and AA scan plus horizontal-overflow check inside `expectGoodLayout`, called 84 times across the suites, on all three screen sizes: **0 violations**. The accessibility, notification-panel and offline-bar failures reported on 21 December no longer occur |
| Production build (`npm run build -w frontend`) | Succeeds (1.7 s) |
| Backup / restore | `npm run backup` then `npm run restore-check`: `bell` 33 collections / 270 documents, `bell_sim` 34 / 120,715, counts, `_id` checksums and indexes match |
| Atlas transfer rehearsal (temporary empty local MongoDB) | 108,243 documents copied; counts, `_id` hashes, index names and 21 relations match |
| Secrets | Atlas password and TomTom key appear in no tracked file and nowhere in Git history; `.env`, `.env.demo`, `.env.admin`, `docs/demo-credentials.md` are gitignored |

Browser coverage of the requested workflows: login of all six roles and student portal (`student-portal.spec.js`), accounts, roles, sessions and audit (`accounts.spec.js`), school/bus/driver/student/parent management, CSV import and duplicate checks (`management.spec.js`), routes, versions, seat sharing and capacity (`planning.spec.js`), AI optimisation and approval (`optimisation.spec.js`), driver GPS through a lost connection, live map, delay contributors (`tracking.spec.js`), parent tracking, stale positions, two children, deactivation (`parent.spec.js`), attendance by hand, by QR card and offline queue sync, concerns, deletion requests, analytics and notifications (`operations.spec.js`), AI performance (`ai-performance.spec.js`), simulator (`simulator.spec.js`), and role refusals on typed addresses in every area.

**Live public API checks (running app, simulated data, real network):** Open-Meteo weather for Coimbatore (26.2 °C) and Chennai; Nominatim found "Ukkadam Bus Stand"; TomTom traffic live for Coimbatore (5 roads, 10 incidents, 6 of 2,500 daily requests used). Chennai weather failed once (transient network delay) and recovered after the designed 2-minute back-off. Health: database, cache, routing (Coimbatore and Chennai) and AI all `up`.

### Atlas migration record (23 December 2026, approved)

1. **Preflight:** `npm run check-atlas` passed at 11:44 IST: connection, authentication, TLS, replica set `atlas-6lusae-shard-0` (MongoDB 8.0.40, AWS Mumbai `ap-south-1`), committed and rolled-back transactions, change stream.
2. **Existing Atlas data found:** `bell` 210 and `bell_sim` 92,048 documents, an older copy whose newest record was from 21 December. Backed up to `.data/backups/atlas-snapshot-2026-12-23T06-16-17-720Z` and proven by restoring into scratch databases (identical to Atlas). Every Atlas document was classified: 68,970 identical to current local records, 4,023 older versions of local records, 19,265 identical in the preserved local backup of 21 December, **0 found nowhere else**.
3. **Count discrepancy resolved:** the earlier 121,189 figure was MongoDB's *estimated* count from collection metadata, which drifted locally (for example `schools` estimated 64, actually 2), consistent with the unplanned power-offs. Exact counts are authoritative; no data was missing.
4. **Local backup:** `.data/backups/2026-12-23T06-21-13-013Z` (`bell` 273, `bell_sim` 122,390 documents), restore-verified. `restore-check` was fixed again so it only considers timestamped backup folders (the Atlas snapshot folder had been picked as "newest").
5. **Replacement:** with your approval, only the Atlas databases `bell` and `bell_sim` were dropped; then `node scripts/transfer-to-atlas.mjs --apply --confirm bell,bell_sim` ran with only local MongoDB running. Result: exit 0, 108,248 documents (sessions and login counters skipped by design), **all counts, `_id` hashes, index names and 21 relations match**; existing orphans preserved (6, 6, 27).
6. **Full-content check:** a hash of every document, local against Atlas: all identical except the 6 `roles` documents per database, where only `updatedAt` differs (set by the role upsert that runs after the copy and at every start). Permissions are identical.
7. **Switch:** `MONGODB_TARGET=atlas` in `.env`. Health: database `up`, replica set `atlas-6lusae-shard-0`. The project's local MongoDB (port 27018) was then shut down and the app stayed ready. Three office logins through the app added 3 audit records and 3 sessions on Atlas. First readiness after start takes about 50 s while collections and indexes are checked over the network.
8. **Local databases and backups** are kept unchanged. Since the switch, new writes exist only on Atlas.

**Browser tests against Atlas (desktop, `E2E_ON_ATLAS=true`): 58 passed, 10 failed, 1 skipped.** All ten pass against local MongoDB. The failures are 5-second assertion and 30-second test time limits: from this computer each Atlas round trip takes 80–150 ms and pages make 10–25 sequential queries, so idle API requests took 1–4 s (median 842 ms during the run). Rerun one at a time, 9 still failed in the same way. One failure ("0 of N routes on a Sunday") came from E2E routes that a timed-out optimisation test had not yet removed; no E2E records remained on Atlas afterwards. The rerun of the two suspicious tests alone was cut off when the computer slept. Nothing was changed in the tests. On a server in the same region as Atlas, round trips are about 1–2 ms; the full suite should be rerun there before go-live.

**Rollback:** set `MONGODB_TARGET=local` and `npm restart`. The local copy lacks only what was written on Atlas after 12:07 IST (test sessions and audit records).

### Evening, 23 December 2026: audit log, user sessions, Atlas performance

**Audit log and session monitoring.** Analysis found most of it already built (logins and failures with reasons, logout, session end, token reuse, access denials, about 70 change events written in the same transaction as the change, own-session list, "end all sessions", Audit Logs page, 365-day expiry, network cut to /24, no GPS or read logging). Missing and now added under `openspec/changes/add-audit-session-monitoring/` (validated with `openspec validate --strict`): role and city on each entry, search by person, role and record-type filters, CSV download (newest 10,000, itself audited), **Administration → User Sessions** (open sessions of everybody, login counts for 24 hours and 7 days, end one session with confirmation), the session's network, and `AUDIT_RETENTION_DAYS`. Details: [09 Authentication](09-authentication.md). Later the same night the owner decided that global audit access is Super Admin only by default (see below).

**Atlas performance.** Measured with the real backend against a copy of the data behind a proxy that adds 100 ms per round trip (as measured from this computer to Atlas), 5 runs per page, median:

| Page request | Before (time, DB messages) | After | Change |
|---|---|---|---|
| `/me` | 372 ms, 5 | 248 ms, 3 | −33 % |
| `/dashboard` | 1992 ms, 53 | 1242 ms, 47 | −38 % |
| `/trips` | 995 ms, 13 | 868 ms, 10 | −13 % |
| `/trips/summary` | 746 ms, 11 | 618 ms, 7 | −17 % |
| `/schedules` | 1124 ms, 22 | 995 ms, 20 | −11 % |
| `/allocations/students` | 1244 ms, 29 | 1122 ms, 26 | −10 % |
| `/waiting-list` | 1366 ms, 25 | 1239 ms, 22 | −9 % |
| `/buses` | 621 ms, 8 | 500 ms, 6 | −19 % |
| `/students` | 621 ms, 9 | 497 ms, 6 | −20 % |
| `/routes` | 1121 ms, 21 | 995 ms, 19 | −11 % |
| `/notifications` | 497 ms, 7 | 371 ms, 5 | −25 % |
| `/audit-logs` | 372 ms, 7 | 249 ms, 3 | −33 % |
| `/sessions` | 559 ms, 13 | 434 ms, 9 | −22 % |

Changes: every signed-in request now checks its session, person and role in one database call instead of two in a row (`authService.loadActor`, `$lookup`); the dashboard runs independent counts together and replaced two dependent driver lookups with one; planning a day writes its trips together instead of one by one (`tripPlanner.planDay`). Indexes were not changed and not exhaustively reviewed: the time is set by the number of sequential round trips (the message counts above), not by slow queries. The connection pool is the driver default (up to 100 connections); requests here wait on round trips, not on free connections. No time limit or assertion was changed. Planning, seats and waiting-list pages still need about 20 sequential calls; that costs about 1 s at 100 ms and about 40 ms at the 1–2 ms expected on a Mumbai server. **That server figure is an expectation, not a measurement:** rerun `E2E_ON_ATLAS=true` browser tests on the server before go-live.

**Atlas access (open):** this computer's public IP changed again (mobile network) and Atlas refuses it (TLS alert 80), so the ten earlier Atlas browser failures could not be rerun yet. Nothing on Atlas was changed in the evening.

**Tests (evening, after all changes):** backend **1,690 passed** (44 files, full run) plus the 2 tests added afterwards to the audit file (file rerun: 13 of 13 passed); frontend **70 passed**; scripts **38 passed**; Python **70 passed** (morning, AI code unchanged since); lint clean; build succeeds; browser (local, isolated copy `bell_test`/`bell_test_sim` restored from the verified backup) **207 passed, 8 skipped, 1 failed** on the first run. The failure was a real accessibility fault on the new Sessions page (invalid list markup and a button name not matching its text); after the fix the accounts suite passed **65 of 65** (4 skipped). The rest of the suite was not affected by that fix.

### Final verification, 23 December 2026 (night)

**Access control (owner decision, commit `f6bd5e2`):** `audit.read` was removed from the default Transport Admin role, and ending a single session now needs `audit.read` as well as `users.manage`. Audit Logs, per-user activity, who-viewed-locations and User Sessions are Super Admin only; Transport Admin keeps account management, including "end all sessions" of an account. Verified:
- **Backend:** default Transport Admin gets 403 on `/audit-logs`, `/audit-logs/export`, `/sessions`, `DELETE /sessions/:id`, `/users/:id/activity` and `/tracking/access`; a custom role holding both permissions still cannot end a Super Admin's session; drivers and staff are refused.
- **Frontend:** a Transport Admin sees no Audit Logs or User Sessions tab and gets "No access" on both addresses; the user page shows no Activity card.
- **Existing databases:** roles are only inserted when missing, so stored roles keep `audit.read` until a Super Admin removes it on the Roles page. Rehearsed on the isolated copy through the Roles API (HTTP 200, audited); applied on Atlas (`bell_sim`) the same night, see the Atlas verification below.

**Results (this computer, after all changes):**

| Suite | Result |
|---|---|
| Backend (Vitest, real MongoDB, Redis) | **1,693 passed**, 0 failed (44 files) |
| Frontend unit | **70 passed** |
| Scripts | **38 passed** (evening; scripts unchanged since) |
| Python AI/ML | **70 passed** (morning; AI code unchanged since) |
| Lint, production build | Clean; build succeeds |
| Browser, full suite, 3 screen sizes, local isolated copy `bell_test`/`bell_test_sim` restored from the verified backup | **211 passed, 0 failed, 8 skipped** (5.3 min; skips by design). Includes the accessibility fix on the Sessions page, audit search/filter/CSV download, ending a session, and the Transport Admin refusal. axe-core scans: 0 violations |
| Audit retention | Integration test: entries expire after the configured `AUDIT_RETENTION_DAYS` (90 tested; default 365) |
| Session revocation | Integration tests: one session ends (401 on that token), the other keeps working, live connection closed, audited, second attempt NOT_FOUND |

**Atlas verification (23 December, 19:13–20:25 IST).** The owner added this computer's IPv4 address, and later, because the mobile network switches between 106.192.173.207 and 27.61.52.86, a temporary `0.0.0.0/0` entry for 6 hours (remove it when no longer needed).

| Check | Result |
|---|---|
| Connectivity | DNS, TCP and TLS to all three nodes; ping 54–119 ms. Before the allow-list fix the TLS handshake was refused (alert 80) although DNS and TCP worked |
| Data integrity, read-only against the preserved local copy | **0 migrated records missing** on Atlas; index names identical in all 67 collections; orphan counts identical for all 42 relation checks. Differences are only records written since the switch: auditLogs +528, locationAccessLogs +35, notifications +15, sessions 129 (local sessions are not copied by design). Atlas total 108,955 documents |
| App on Atlas | Started with local MongoDB stopped (port 27018 closed); health `ready`: database `up` on replica set `atlas-6lusae-shard-0`, cache, routing and AI `up`. Reconnected by itself after the IP change |
| Approved role change | Transport Admin in `bell_sim` on Atlas: `audit.read` removed through the Roles API as Super Admin (HTTP 200, 15 permissions remain). Audit entry `role.updated`, success, by `super_admin`, 14:04:25 UTC. Live `bell` has no users yet, so its stored role still has `audit.read`: remove it on the Roles page after creating the first real Super Admin |
| Access (API smoke test on Atlas) | **17 of 17 checks passed**: Super Admin reads the audit log, downloads CSV, sees sessions (124 open; 1,817 successful and 13 failed logins in 24 h, mostly test runs) and per-user activity; Transport Admin gets 403 on `/audit-logs`, `/audit-logs/export`, `/sessions`, `/users/:id/activity`, `/tracking/access` and on ending a session, and still manages users |
| Session ending on Atlas | Super Admin ends one of two sessions of a demo driver: that token 401, the other 200, `user.session_ended` recorded, a second attempt 404; no password or token in audit output. One failed driver login (wrong password in the first smoke script) is recorded in the audit log |
| The ten earlier Atlas browser failures (desktop, `E2E_ON_ATLAS=true`) | **7 passed, 3 failed** with 4 workers; the 3 rerun one at a time: **2 passed, 1 failed**. In total 9 of 10 have passed on Atlas |
| Remaining failure | `optimisation.spec.js:8`: the approval succeeded (audited `optimisation.approved`), and the failure screenshot shows the "Approved" badge, but it appeared after the 5-second assertion limit. Cause: about 100 ms per database round trip from this computer; not changed in the test |
| Found during the Atlas run | `management.spec.js:64` failed once: the maintenance dialog's Save was clicked while the bus list was still loading, so the required Bus field held only "Choose a bus" and the browser blocked the save (nothing sent, no data affected; saving again works). Appears only with slow loading. Not fixed because development is frozen; small fix (keep Save disabled until the bus list has loaded) proposed for approval |
| Test leftovers | E2E cleanup ran: 0 E2E schools, routes, stops, buses, students or users remain on Atlas. Their audit entries stay, by design |

### Final correction phase (23 December 2026, late night; approved)

| # | Change | Commit | Verified by |
|---|---|---|---|
| 1 | Maintenance dialog: Save stays disabled until the bus list has loaded and a listed bus is chosen; "Loading buses…" while loading; an error with "Try again" if loading fails | `d725983` | 4 unit tests; new browser test (failure, retry, choose, save enabled) on 3 screen sizes |
| 2 | **Defect found while investigating:** every office page was built and loaded twice after login or refresh when `/cities` answered after the page had mounted (any remote database; with a saved non-default city the first load came from the wrong city). Pages now render once the city is known | `8cbb6cf` | On Atlas: bus-list requests per page load 2 → 1 (5 of 5 runs each); "a list is loaded once" passes on Atlas |
| 3 | **Defect found while investigating:** a bus position stored while a parent's connection subscribed to a child (after the view was read, before the trip's room was joined) was lost, so the child showed "GPS signal lost" until the next position. The view is read again after joining | `1605ece` | New integration test that stores a position exactly in that gap: fails without the fix ("expected null not to be null"), passes with it |
| 4 | Optimisation test waits for the approval response (status 200, ceiling 30 s) instead of a fixed 5 s, and prints the time. Family preparation (about 20 API calls) gets its own 2-minute ceiling, the steps under test keep their budget, and the time is printed. No assertion was removed or loosened | `5009b50` | Measured on Atlas: approval 5.0–6.5 s; family preparation 23–31 s (locally well under 1 s) |
| 5 | Tokens kept out of test output: requests carrying a token or cookie strip them from Playwright's error | `5009b50` | Simulated Playwright error redacted; 0 tokens in all later logs |

**Exposed tokens.** Five access tokens were found in local Playwright logs (one from the failure reported earlier, four from the morning's Atlas runs). All five were already refused by the API (401, expired). The session behind the evening token no longer existed (its E2E user was deleted); the four morning sessions of the demo Transport Admin were still open and were ended through `DELETE /sessions/:id` as Super Admin (204 each, audited). The tokens were replaced in the three logs, the Playwright trace archive was deleted, and a temporary copy of `.env` in the scratch folder was removed. Backend logs contain no tokens (the logger hides sensitive fields). Remaining: Playwright traces (kept on failure, local, gitignored, overwritten each run) still record request headers.

**Live `bell` role (proposal, not applied).** Why it still grants the audit log: `prepareDatabase` inserts a system role only when it is missing (`$setOnInsert`), so that changes made on the Roles page are never overwritten; the live roles were inserted on 17 December with the old default. The default itself is correct since `f6bd5e2` (a new database gets Transport Admin without `audit.read`, covered by integration tests). Live has **0 users**, so nobody holds the permission today. Proposed correction, for approval: after the first real Super Admin is created with `npm run create-admin`, that person removes "View the audit log" from Transport Admin on the Roles page (validated and audited, as was done in the demo data). Not recommended: editing `bell.roles` directly, which would bypass validation and the audit log.

**Results after the corrections**

| Suite | Result |
|---|---|
| Backend | **1,694 passed**, 0 failed (44 files) |
| Frontend unit | **74 passed** |
| Lint, production build | Clean; succeeds |
| Browser, full local suite (isolated `bell_test`/`bell_test_sim`) | **214 passed, 0 failed, 8 skipped** |
| The ten earlier Atlas failures (desktop, `E2E_ON_ATLAS=true`, 4 workers) | **10 of 10 passed** |
| Data integrity, local copy against Atlas | 0 migrated records missing; 42 of 42 relation checks identical; index differences only the two indexes added by the audit feature (`actorRole_1_at_-1__id_-1`, `revokedAt_1_expiresAt_1_lastUsedAt_-1`). Changed fields explained: the approved Transport Admin edit; `updatedAt` from start-up; demo logins (`lastLoginAt`); code counters for stops, students and routes and two role `guard` counters advanced by test records; one demo parent's version number. No E2E records left |

Development is frozen at `5009b50` plus documentation.

### Demonstration logins

Open <http://127.0.0.1:5273> after `npm start`, tick **Use simulated data**, and log in. Office accounts use email (`superadmin1@example.com`, `admin1@example.com`, `staff1@example.com`); drivers, parents and students also accept their demo username. All share one password, kept in the gitignored `.env.demo`; the full account list is in the gitignored `docs/demo-credentials.md`. The live database (`bell`) has no users yet and refuses demo accounts: create the first real administrator with `npm run create-admin`.

### Viewing the databases (after the Atlas migration)

- **Atlas Data Explorer:** cloud.mongodb.com → project **bell** → **Database** (Clusters) → cluster **bell** → **Browse Collections** → choose `bell` or `bell_sim` → a collection. Filters such as `{ "status": "in_progress" }` work in the filter box. Avoid editing records there: corrections go through the app or an approved script.
- **MongoDB Compass:** install Compass, choose **New connection**, paste the same `mongodb+srv://…` string as in `.env` (do not save it in shared places), **Connect**, then open `bell` or `bell_sim`. Compass also shows indexes (**Indexes** tab) and sizes. Your current IP must be on the Atlas IP Access List for both.
- **Local MongoDB (now):** Compass with `mongodb://127.0.0.1:27018/?directConnection=true` while `npm start` is running (port 27017 is another installation and is never used).

### Additional known limitations (23 December)

- **Redis in production is unverified.** Only Memurai Developer Edition 8.2.3 was tested on Windows (local/demo licence; automatic shutdown after 10 days, no production use). Official Redis 8 on Linux has not been run; the platform works with `REDIS_ENABLED=false`.
- **Background GPS:** the browser stops sending GPS when the driver's phone locks or switches app. A native app or a background-location wrapper is needed for real operation; drivers must keep the trip screen open.
- **Real-world testing:** no real phone, vehicle or road trip has been tested. A supervised pilot (one bus, one route, a few days) is required before real use, including GPS accuracy, geofence/dwell tuning and ETA accuracy on real roads.
- The AI health line shows `etaMethod: baseline` until the first live prediction loads the model (models load lazily); it then shows `model`.
- Atlas Free tier (512 MB) holds today's 84 MB; 90 days of real GPS history will not fit.
- Test leftovers in `bell_sim` (9 E2E deletion requests, 6 orphan attendance records, 66 orphan notifications, 2 trips from 18 and 21 December still `in_progress`) are kept until you approve their removal.

### Future enhancements (not in today's scope)

SMS, email and mobile push notifications; native driver app with background GPS; real-vehicle pilot and ETA retraining on real trips; paid Atlas tier with backups and alerts; container images and CI deployment; parent complaint workflow extensions; further cities.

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
