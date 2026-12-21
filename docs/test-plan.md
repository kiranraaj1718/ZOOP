# Test plan

The overall approach and the acceptance criteria are in [05, sections 2 and 3](05-roadmap-tests-risks.md#2-test-strategy). This page lists the automated tests and says when each critical scenario from §24 of the specification will be covered.

## Running the tests

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Scripts, backend, frontend and Python tests | MongoDB running |
| `npm run test:e2e` | Browser tests at phone, tablet and desktop size | Everything running, after `npm run seed` |
| `npm run test:load` | Short k6 load test | Everything running |
| `npm run lint` | Code rules and formatting | – |

Backend tests use the databases `bell_test` and `bell_test_sim`, and stop if they are connected to anything else. With `REDIS_ENABLED=true` the cache and fallback tests use the real local Redis database 15; with Redis off the real-Redis tests are skipped. Browser tests use simulated accounts and remove the ones they create.

## Critical regression scenarios

Names are fixed now so that none is lost. "Started" means that the underlying mechanism already has a test.

| # | Scenario | Test name | Phase | State |
|---|---|---|---|---|
| R01 | Concurrent seat allocation | `R01 concurrent allocation never exceeds capacity` | 4 | Done: 200 requests for 40 seats through two servers, and changes of capacity and version at the same time, in `concurrency.test.js` |
| R02 | Insufficient seats | `R02 no seats gives a reason and a waiting-list place` | 4 | Done in `seats.test.js` and `waiting.test.js` |
| R03 | Impossible route constraints | `R03 impossible problems are proven and explained` | 8 | Started: exact check tested in `test_libraries.py` |
| R04 | Unavailable buses | `R04 unavailable bus cannot be assigned` | 3 | Done: also a trip cannot be made ready or started with such a bus, in `trips.test.js` |
| R05 | Conflicting driver assignments | `R05 driver cannot have two trips at once` | 4 | Done: planned routes, with the drive between trips, in `routes.test.js`; running trips, also started at the same moment, in `trips.test.js` |
| R06 | Duplicate GPS updates | `R06 duplicate point is stored once` | 5 | Done in `tracking.test.js` |
| R07 | Impossible GPS jumps | `R07 impossible jump is rejected` | 5 | Done, with recovery after three agreeing points, in `tracking.test.js` |
| R08 | Late GPS updates | `R08 late point enters history only` | 5 | Done, also for two requests at once, in `tracking.test.js` |
| R09 | GPS after trip completion | `R09 point recorded after completion is refused` | 5 | Done in `tracking.test.js` |
| R10 | Unauthorised parent tracking | `R10 parent cannot open another child's trip` | 6 | Done in `family.test.js` and `parent.spec.js` |
| R11 | Unauthorised Socket.IO subscriptions | `R11 subscription without permission is refused` | 6 | Done: connections without login are refused, and closed when a session ends, in `users.test.js`; subscriptions of drivers, parents and staff without the right are refused, in `tracking.test.js` |
| R12 | Duplicate delay events | `R12 continuing delay creates one event` | 10 | Planned |
| R13 | Notification retry failures | `R13 failed delivery is retried, then reported` | 10 | Planned |
| R14 | AI service unavailable | `R14 trip continues with baseline ETA` | 9 | Started: health check reports it as degraded |
| R15 | Redis unavailable | `R15 tracking continues from MongoDB when Redis stops during a trip` | 6 | Done: `cache.test.js` and `redis-fallback.test.js` (real Redis, unavailable mid-trip, MongoDB fallback and recovery) |
| R16 | Network loss and reconnection | `R16 queued points arrive once and in order` | 5 | Done: `tracking.test.js` (frontend), `tracking.test.js` (backend) and in a browser in `tracking.spec.js` |
| R17 | Scoped data deletion | `R17 deleting one sibling keeps the other` | 13 | Planned |
| R18 | Multiple simultaneous trips | `R18 twenty trips stay separate` | 14 | Started: five buses at once in `tracking.test.js`, twenty in the GPS load test |

## Phase 2 scenarios

| Scenario from the approval | Test file in `backend/tests/integration` |
|---|---|
| Valid and invalid login, rate limiting, simultaneous logins | `login.test.js` |
| Expired access token, rotation, reuse, revoked session, password change | `login.test.js` |
| Duplicate registration, deactivation, reactivation, password reset | `users.test.js` |
| Database interruption | `users.test.js`, and by stopping the real database |
| Every address against every role, and against visitors | `access.test.js` |
| Parent and another child, driver and another driver, gaining power | `access.test.js` |
| Repeated seeding | `seed.test.js` |
| First administrator | `create-admin.test.js` |
| Login, roles and account handling at three screen sizes, with accessibility checks | `frontend/tests/e2e/accounts.spec.js` |

## Phase 3 scenarios

| Scenario from the approval | Test file in `backend/tests/integration` |
|---|---|
| Buses, duplicate registration, capacity, driver conflicts, simultaneous assignment, deactivated drivers, maintenance, expiry dates | `fleet.test.js` |
| Students, guardians, bulk changes, search, sorting, pages, export and formulas, locations, coordinates, distance search, road distances | `students.test.js` |
| Import of 1,000 students, duplicates, invalid lines and files, two imports at once, interruption and continuation | `import.test.js` |
| Schools, settings, dashboard figures, separation of simulated and real data | `office.test.js` |
| Every address against every role, and against visitors | `access.test.js` (made from the list of addresses, so new ones are included automatically) |
| A parent linking an unrelated child by any address | `students.test.js` |
| Production database is never prepared automatically | `database.test.js` |
| Requests from other applications | `unit/app.test.js` |
| Repeated seeding, records from before Phase 3 | `seed.test.js` |
| The same work in a browser at three screen sizes | `frontend/tests/e2e/management.spec.js` |

## Phase 4 scenarios

| Scenario from the approval | Test file in `backend/tests/integration` |
|---|---|
| Giving, changing, cancelling, breaks, both ways, many at once, refusals, capacity reduction, figures, suggestions | `seats.test.js` |
| 200 requests for 40 seats, seats given and cancelled together, capacity reduced meanwhile, duplicate requests, failed transaction, simultaneous versions | `concurrency.test.js` |
| Order, priority, duplicates, free seats, expiry, approval | `waiting.test.js` |
| Drafts, order of locations, timetable, road routing down, publishing rules, conflicts of buses and drivers, versions, restoring, schedules | `routes.test.js` |
| Contract for the later optimiser | `optimisation.test.js` |
| Demonstration routes are added once and overfill nothing | `seed.test.js` |
| Parents, drivers and staff | `seats.test.js`, `waiting.test.js`, and every address against every role in `access.test.js` |
| The same work in a browser at three screen sizes | `frontend/tests/e2e/planning.spec.js` |

## Phase 5 scenarios

| Scenario from the approval | Where |
|---|---|
| Assigned driver starts, another driver is refused, duplicate running trip, start pressed several times at once | `trips.test.js` |
| Unusable bus, route taken out of service, route changed before and after the start, holiday | `trips.test.js` |
| Interruption, breakdown report, other bus, corrections, figures of the day | `trips.test.js` |
| A point every 10 seconds, duplicates, late points, two requests at once, jumps and recovery, invalid and future points, points after completion | `tracking.test.js` |
| Stops reached by GPS, estimates equal to the timetable and to the shared baseline, road routing down, interrupted trip | `tracking.test.js` |
| Five buses at once, GPS state of the phone, live and old positions | `tracking.test.js` |
| Live updates to the office and the driver only, reconnection, access log, positions not in the log | `tracking.test.js` |
| Shared ETA baseline in Node.js and Python on the same hand-worked cases | `etaBaseline.test.js`, `test_eta_baseline.py` |
| Offline queue, limit, order, GPS refused, fresh position when standing still | `frontend/tests/unit/tracking.test.js` |
| A full trip on a phone with a lost connection, refused location, live map, trip page, figures, pages refused to parents | `frontend/tests/e2e/tracking.spec.js` |
| Demonstration trips added once | `seed.test.js` |
| Drive between two trips counted when publishing | `routes.test.js` |
| 20 buses every 10 seconds, MongoDB stopped during sending | GPS load test and the recorded checks in the [Phase 5 report](phase-5-report.md) |

## Phase 6 scenarios

| Scenario from the approval | Where |
|---|---|
| Own child only, what is in the answers and messages, every situation of transport, several children | `family.test.js` |
| End of tracking: own stop, last stop, school, completion, cancellation, pause, move to another bus, replacement bus | `family.test.js` |
| Other parents, drivers, staff, invalid requests, repeated attempts, removed link, deactivated account, session ended elsewhere, simulated data | `family.test.js` |
| New connection, two changes at once, history | `family.test.js` |
| Time without messages, order of messages, shared store | `frontend/tests/unit/family.test.js` |
| A trip on the parent's phone with a check of everything the browser received, old position, lost connection, two children, logout | `parent.spec.js` |
| 200 parents and 20 buses for 10 minutes | `npm run test:gps-load` |

## Phase 7 scenarios

| Scenario | Where |
|---|---|
| Same seed gives the same trips and faults; 10-second positions; believable speeds; traffic and rain slow down; breakdowns; every kind of phone fault | `backend/tests/unit/simulation.test.js` |
| The clock of a simulated trip: faster, paused, changed speed | same |
| Datasets identical byte for byte for the same settings, different for another seed; too small ones reported as not meeting the specification | same |
| A live run through the API checks to the end, on its own clock; pause, speed, stop; one run at a time; simulated data and permission only; recovery after a restart | `backend/tests/integration/simulation.test.js` |
| Datasets from the API, refused a second time | same |
| The dashboard drives a bus, pauses and stops it, at three screen sizes | `frontend/tests/e2e/simulator.spec.js` |
| Python reads a dataset only when its checksums fit, split by whole days | `ai-ml/tests/test_dataset.py` |

## Phase 8 scenarios

| Scenario | Where |
|---|---|
| Contract 1.1, proven infeasibility (seats, group too large, too far, packing), baseline M1 steps, every start of the sweep, nearest next stop in driving direction, open start and end, second trips, statuses kept apart | `ai-ml/tests/test_optimisation.py` |
| Independent checks: unknown or unavailable bus, wrong stop, twice, capacity, time, claimed distance, missing students; comparison only with the same students | `backend/tests/unit/optimisation.test.js` |
| Matrix: retries, reuse, invalid answers, unreachable places | same |
| A run from the API: IDs only, checks, history, nothing changed; one at a time; AI down, timeout, invalid input, roads down; plan breaking a rule | `backend/tests/integration/optimisation-runs.test.js` |
| Approval: new versions from tomorrow, new route for a spare bus, unused route stopped, seats moved, trip under way untouched, audit; stale data; rollback; two approvals at once; rejection; permission | same |
| Registered evaluation, both cities, baseline against optimiser | `npm run evaluate-optimisation`, [results](test-results/phase-8-evaluation.md) |
| The page: run, compare on two maps, open a route, approve; configured city without choice; layout at three screen sizes | `frontend/tests/e2e/optimisation.spec.js` |

## Phase 8.1 scenarios

| Scenario | Where |
|---|---|
| No turning at stops: a stop order measured with the quickest directions equals trying every direction; going back costs a turn; one direction per stop in optimiser and baseline; the vehicle's own traffic factor; one node per stop in 1.2 gives the plan of 1.1; contract keeps 1.1 and 1.2 apart; a plan that leaves a stop out is no solution | `ai-ml/tests/test_optimisation.py` |
| The same measure in the independent Node.js checks; the matrix with directions (one-way road, no road to the school); OSRM table in blocks with bearings | `backend/tests/unit/optimisation.test.js` |
| A run sends schema 1.2 with directions and the route's own buffer, and agrees with the publishing calculation | `backend/tests/integration/optimisation-runs.test.js` |
| Scenario requests cut from a matrix with directions | `scripts/tests/optimisation-scenarios.test.mjs` |
| Evaluation with the aligned measure, both cities, every route calculated again as publishing does | `npm run evaluate-optimisation -- --aligned`, [results](test-results/phase-8.1-evaluation.md) |
| Diagnostics of the five-bus scenarios: capacity, geography, lower bound, baseline sweeps, solver at 30, 120 and 300 s and other strategies | `node scripts/diagnose-optimisation.mjs` |
| End-to-end approval in the simulated data: optimise, compare, check seats and times, refused approval changes nothing, approve, old versions kept, trips of today untouched | `node scripts/demo-optimisation-approval.mjs`, evidence for [Coimbatore](test-results/phase-8.1-approval-demo-coimbatore.md) and [Chennai](test-results/phase-8.1-approval-demo-chennai.md) |
| Map tiles answered locally in every browser test; the optimisation test checks they were | `frontend/tests/e2e/helpers.js`, `optimisation.spec.js` |

## Planned load tests

`npm run test:load` measures the health checks only. `npm run test:gps-load` runs 20 buses since Phase 5. Phase 14 adds:

- many people logging in at the same moment, with the real password setting (bcrypt cost 12)
- reading lists and the dashboard while an import runs
- 20 buses sending positions while parents watch
