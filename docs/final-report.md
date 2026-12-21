# Final report: Phases 9–15 (fast track)

Date: 21 December 2026. Demonstration city: **Coimbatore** only (Chennai data and earlier results kept, not used). All figures below were measured on this computer; nothing is estimated unless it says so.

## 1. Where the work is

| Item | State |
|---|---|
| `main` | Phases 1–9, up to commit `59fd019` |
| Branch `phase-10-13` | Phases 10–15 on top of `main` (local commits only, not pushed, not merged) |
| Uncommitted files in the main working folder | An unfinished parallel draft of Phases 10–13 by an earlier session. **Not used and not changed.** A copy is kept in the local ref `refs/backup/other-session-draft`. It must be discarded or kept by you before the branch is merged |

## 2. Completed and pending

| Phase | Requirement | State |
|---|---|---|
| 9 | LightGBM ETA in the app, baseline fallback, AI performance page | **Done** |
| 10 | Delays over 5 minutes with stable IDs; approaching, arrived, started, completed, cancelled, recovered; in-app notifications with history and read state; outbox with retries; one notification per event and person; parents only about their own children | **Done** (in-app only) |
| 11 | Attendance (boarded, got off, absent, by the driver, with times, parent told, office history) | **Done** |
| 11 | Analytics: utilisation, occupancy, optimisation savings, completed and delayed trips, attendance, ETA accuracy, estimated fuel, Chart.js | **Done**; fuel is the optimiser's estimate and labelled so |
| 12 | Driver and parent on phones; offline GPS queue, connection loss, reconnection, retries, duplicates, old positions | **Done** (built in Phase 5, checked again); PWA and push **postponed** |
| 13 | Parents only their children, drivers only their trips; live location only in the running trip and until the child got off; access log; deletion requests decided by the office, scoped and verified; REST and Socket.IO permission tests | **Done** |
| 14 | Integration testing on Coimbatore against the requirement table | **Done**, see section 4 |
| 15 | README, installation, architecture, database (ER diagram checked against the schemas), API, AI/ML, results, demonstration guide, limitations | **Done** |
| – | **Redis** | **Pending.** Mandatory, but the local Redis program has not been confirmed safe by a virus scan, so it was never started. The platform runs with `REDIS_ENABLED=false` |
| – | Postponed as the prompt allows | Docker, QR attendance, PWA and push, email and SMS, more cities, cloud deployment |
| – | Not built | Parent concerns (the planned `concerns` collection) |

## 3. AI results

**Route optimisation (Phase 8.1, Coimbatore, revised method file version 2): met.** In every repetition the optimiser is shorter in every comparison where both have a valid plan: 871.0 km against 752.5 km, a **13.6 %** saving. With five buses the optimiser finds valid plans where the baseline finds none; one scenario has too few seats and is proven infeasible. 0 capacity violations in every plan that passes the checks. The original registered criterion and method version 1 remain **not met** and are reported unchanged ([Phase 8.1 report](phase-8.1-report.md), [revised evaluation](test-results/phase-8.1-revised-evaluation.md)).

**ETA, LightGBM `eta-lgbm 1.0.0` (Phase 9):** trained once and tested once on held-out days of a Coimbatore dataset (740 simulated trips, 20 buses, 152 pickup locations, 230,047 positions).

| Measure | Baseline | Model |
|---|---:|---:|
| MAE (trips weighted equally) | 81.6 s | **79.0 s** |
| RMSE | **126.6 s** | 133.3 s |
| MAE, over 15 min remaining | **122.0 s** | 127.9 s |

Criterion (MAE below the baseline) **met by 3.2 %, but not statistically certain**: the 95 % range of the difference is −17.6 to +15.3 s. The model is worse for estimates more than 15 minutes ahead. In the app, the model is used only when the bus is on its route and the model answers within 1.5 s; otherwise the baseline is used. Details: [04 AI integration contract §4](04-ai-integration-contract.md).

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
| Scripts | 22 passed, 1 skipped (demonstration data folder check) |
| Backend (Vitest, MongoDB) | 1,338 passed, 1 skipped (33 files), including the new Socket.IO drop-off test |
| Frontend unit | 61 passed |
| Browser, after the analytics and Socket.IO changes | Operations and management: 36 passed |
| Python (pytest) | 65 passed, 2 skipped (data files present only in the main folder; 67 passed there) |
| Browser (Playwright, desktop, tablet, mobile) | Full run: 170 passed, 3 failed, 4 skipped. Two failures were `ERR_NETWORK_IO_SUSPENDED` (the computer suspended its network); one was a planning page that did not open in time. The three, rerun on all screen sizes: 27 passed |

An earlier full browser run was cut short when the computer shut down; it is not counted.

**Faults found and fixed in Phase 14:** analytics counted Chennai data in the same database (now limited to the configured city's schools), the per-route chart was unreadable with many routes (it now grows with its rows); and earlier: a menu group split in two (duplicate key error), an empty link name and a scrollable list without keyboard access (accessibility), and a parent-tracking race in which a view read just before a newer position moved the bus back. The race failed the parent test about 1 time in 4. After the fix, 15 runs passed; the 3 that did not pass hit the login rate limit, because one test was repeated many times within a minute.

## Screenshots

[`docs/screenshots/phase-10-13`](screenshots/phase-10-13): analytics, attendance, deletion requests, office notifications and AI performance (desktop); a parent's records and privacy, notifications and live tracking (mobile). Taken on 21 December from the simulation data. Earlier phases: `docs/screenshots/phase-2` to `phase-8`.

## 6. Database collections

31 collections, checked against the code: [03 Database](03-database.md) (ER diagram and fields). New in Phases 9–13: `modelVersions`, `notifications` (also the outbox), `attendance`, `deletionRequests`. Not built as planned: `notificationOutbox` (merged into `notifications`), `transportAttendance` (now `attendance`), `delayEvents` (delay state with the latest position), `concerns`.

While it ran, the earlier parallel draft may have created its own collections in the databases (for example `notificationOutbox`). Nothing was deleted; list and remove them only if you decide to.

## 7. Technology

Node.js 24, Express, Mongoose 9, Socket.IO; MongoDB 9 single-node replica set (port 27018); Svelte 5, Tailwind, Leaflet, Chart.js; Python 3.13, FastAPI, OR-Tools, LightGBM; OSRM (Coimbatore). No TypeScript; no other persistent database.

## 8. Known limitations

- Redis validation pending (section 2).
- Notifications are in-app only: no email, SMS or push. A parent without the app open sees them at the next visit.
- Browser GPS stops when the driver's phone locks the screen or switches app; no PWA background mode.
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

All are in the simulation database. None was corrected, because corrections in the database need your approval.

## 10. Commits (local, not pushed)

`main`: Phase 9 `59fd019` and earlier. Branch `phase-10-13`: `78084cc` (Phases 10, 11, 13), `d85786c` (browser fixes, parent-tracking race, database document), and the Phase 14/15 commit with this report.

## 11. Start and demonstrate

```sh
npm start      # MongoDB, OSRM, AI service, backend, frontend
npm run seed   # once
npm stop
```

Open <http://127.0.0.1:5273>, "Use simulated data", `admin1@example.com` with the password from `.env.demo`. The full flow: [demonstration guide](demonstration-guide.md).
