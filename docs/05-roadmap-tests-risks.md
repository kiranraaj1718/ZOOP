# 05 Roadmap, tests, dependencies and risks

## 1. Roadmap

**Progress:** Phases 1 to 7 complete. Phase 8 not started. As the Phase 5 approval decided, attendance moved to Phase 11 and the notification outbox to Phase 10.

All 15 phases from the specification are kept. Items in *italics* were moved earlier because a later phase depends on them. Size is relative effort.

| Phase | Scope | Finished when | Size |
|---|---|---|---|
| 1 Setup | Folder structure, project tools, start script, health checks, CI file, *OSRM with the chosen map* | One command starts everything, and each health check passes | M |
| 2 Access | Models, indexes, login, sessions, permissions, audit log | Every route is tested against every role | M |
| 3 Admin portal | Layout, dashboard shell, fleet, drivers, staff, students, stops, CSV import | 20 buses and 1,000 students can be managed in the browser | L |
| 4 Seats and routes | Transactional allocation, waiting list, route versions | Concurrency test shows no overfilled bus | L |
| 5 Driver portal | Trip lifecycle, GPS checks, offline queue, live fleet map, *ETA baseline* | A full trip runs on a phone-sized screen, including a lost connection | L |
| 6 Parent portal | Live tracking, Redis cache, in-app notifications, access rules | Parents see only their own child's bus; works with Redis stopped | M |
| 7 Simulator | Movement, faults, dashboard, dataset generation | Dataset meets §4, and the same seed reproduces it | L |
| 8 Optimisation | Solver, feasibility checks, proposals, comparison, approval | Beats the naive baseline on the evaluation dataset with no violations | L |
| 9 ETA model | Features, training, evaluation, AI dashboard | Report is complete, whether or not the model beats the baseline | M |
| 10 Detection | Delays, geofences, deviations, all notification types | Every simulated fault gives exactly one event | M |
| 11 Reports | Attendance reports, 16 reports, filters, CSV, printing | Totals match known data | M |
| 12 PWA | Install, offline shell, push, email, accessibility | Passes offline and accessibility checks | M |
| 13 Privacy | Deletion, retention, security hardening, backup and restore | Deletion is verified and one restore completed | M |
| 14 Testing | Full regression, load test *including simultaneous logins with the real password setting*, failure test | Every acceptance criterion has a recorded result | M |
| 15 Handover | Documents, demonstration script, deployment guide | A new person can install and run it from the guide | M |

Each phase ends with passing tests, updated documents and a short review. Critical defects are fixed before the next phase starts.

## 2. Test strategy

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest, pytest | Rules: GPS checks, trip changes, delay limits, ETA baseline |
| API and integration | Vitest + Supertest | Real MongoDB replica set and Redis, not substitutes |
| Contract | Both suites, same example files | Node.js and Python agree on requests, responses and baseline values |
| Browser | Playwright, using the installed Chrome | Main journeys for each role at three screen sizes |
| Load | k6 for the API, plus a Node.js script for Socket.IO | 20 buses, parent sessions, administrators |
| Failure | Scripts that stop services | Redis, Python, OSRM and network loss |

k6 does not speak the Socket.IO protocol directly, so a small script using the official client measures live-update delay.

Tests use a separate database that is created and removed by the test run. They never connect to port 27017.

## 3. Acceptance criteria

Results go in `docs/test-results/` with the date, the command used and the raw output. Nothing has been measured yet.

| Criterion | Test | Pass mark | Phase |
|---|---|---|---|
| Fleet and students | Seed and manage 20 buses and 1,000 students | All succeed | 4, 14 |
| GPS frequency | 20 simulated buses for 30 minutes | One update per 10 s per bus, none lost | 14 |
| Parent live tracking | Time from backend receipt to parent client | 95% and the maximum both under 5 s | 14 |
| Route optimisation | Compare with the naive baseline on at least 150 stops and 5 buses | Lower distance, no violations | 8 |
| Seat allocation | Simultaneous requests for the last seats, repeated 50 times | No overfilled bus | 4 |
| AI dataset | Validation report | At least 100 trips, 150 stops and 5 buses | 7 |
| ML ETA | Evaluation on unseen days | MAE below the baseline | 9 |
| Delay detection | Arrivals 5:00 and 5:01 late | Only the second creates an event | 10 |
| Notification deduplication | Process each event five times, with a crash partway | One per recipient | 10 |
| Late GPS | Send points out of order | In history; live position unchanged | 5 |
| Parent permissions | Every parent route and subscription with another child's IDs | All refused | 6 |
| Data deletion | Delete one of two siblings | Only that child's data is removed | 13 |
| Service failure | Stop Python and Redis during a trip | Trip continues | 14 |
| Responsive design | Screens at 390, 820 and 1440 pixels wide | No lost functions or sideways scrolling | 12 |

The 18 critical regression scenarios in §24 each get a named automated test, listed in the [test plan](test-plan.md).

## 4. Dependencies

Versions are locked in `package-lock.json` and `ai-ml/uv.lock`. Each package is added in the phase that first uses it.

### Named in the specification

| Area | Packages |
|---|---|
| Frontend | Svelte 5.61, Vite 8.4, Tailwind CSS 4.3, Leaflet 1.9, Chart.js 4.6, Lucide icons 1.93, socket.io-client 4.8 |
| Backend | Express 5.3, Mongoose 9.13, Socket.IO 4.8, redis 6.4, jsonwebtoken 9.0, bcrypt 6.0, Helmet 9.0, swagger-ui-express 5.0 |
| AI | Python 3.13, FastAPI 0.168, OR-Tools 9.15, LightGBM 4.7, pandas 3.1, NumPy 2.5, scikit-learn 1.10 |
| Routing | `@project-osrm/osrm` 26.10, which includes the Windows programs |
| Testing | Vitest 5.1, Supertest 7.3, Playwright 1.66, k6 |
| Optional | Nodemailer 10.6, web-push 4.0 |

### Additions

The specification asks for no unnecessary dependencies. These are the only additions planned:

| Package | Why it is needed |
|---|---|
| zod, zod-to-openapi | One set of rules validates requests and produces the Swagger documents |
| express-rate-limit, cors | Required by §20; not part of Express |
| pino | Structured logs that can hide sensitive fields (§23) |
| papaparse | Safe reading of CSV files with quotes and line breaks (§5.1). Replaces csv-parse, as named in the Phase 3 approval |
| chart.js, leaflet.markercluster | Charts on the dashboard, and groups of nearby map markers (Phase 3) |
| svelte-spa-router | Page navigation. Svelte with Vite does not include a router |
| idb | Small wrapper that makes the offline GPS queue safer to write (§8) |
| vite-plugin-pwa | Builds the service worker and its file list (§22) |
| uvicorn, pytest | Run and test the Python service |
| osmium | Cuts the chosen city out of a larger map file; setup only |
| ESLint, Prettier | Consistent code; development only |

NoSQL injection is prevented by strict request validation and Mongoose's `sanitizeFilter`, so no extra package is used for it.

## 5. Risks

| # | Risk | Likelihood | Impact | Response |
|---|---|---|---|---|
| R1 | The ML model does not beat the baseline | Medium | High | Fair baseline fixed first; 300 trips; honest reporting |
| R2 | ML results on simulated trips are taken as real accuracy | High | High | Labelled everywhere; blocked for real trips by default (M6) |
| R3 | Phones stop GPS in the background | High | High | Keep the screen awake, show a clear warning, queue offline, document the limit |
| R4 | Parents can infer other children's homes | Medium | High | Decisions M3 and M4; tested at API and socket level |
| R5 | The solver finds no answer when seats are nearly full | Medium | Medium | Exact packing check, better starting solution, clear status |
| R6 | Large map files need more memory than this computer has free | Medium | Medium | Cut the city out first. The computer has 15 GB, with about 4 GB free when checked |
| R7 | Load test results are affected by running everything on one laptop | High | Low | Record the machine and its load with the results |
| R8 | Memurai Developer Edition licence stops the cache after 10 days and is not for production | Medium | Low | Local development/demo only; the platform works without Redis; use official Redis on Linux or a licensed Memurai in production |
| R9 | OpenStreetMap's public map images are limited under heavy use | Low | Medium | Show attribution, no bulk downloads or offline copies, configurable source |
| R10 | Accelerated simulation confuses time-based rules | Medium | Medium | Each simulation has its own clock, capped at 10× |
| R11 | The scope is large and later phases get squeezed | Medium | High | Working software after each phase; optional features last |
| R12 | Real children's data is used without a legal review | Low | High | Only generated data in this project; review noted as a condition of real use |

## 6. Documentation plan

| Document in §28 | Where |
|---|---|
| SRS and FSD | 01, extended in each phase |
| Architecture, sequence, activity and data flow diagrams | 02; use case and data flow diagrams added in Phase 2 |
| Database schema and entity relationship diagram | 03 |
| API integration contract | 04, plus Swagger from Phase 2 |
| AI/ML, dataset and optimisation methods | Outlined in 04; full documents in Phases 7–9 |
| Test plans and results | 05 and `docs/test-results/` |
| Installation guide | [installation-guide.md](installation-guide.md) |
| Tool review | [07](07-tool-review.md) |
| Decisions | [06](06-decisions.md) |
| User manual, deployment guide, security and privacy, known limitations | Started in the phase that builds each feature; completed in Phase 15 |
