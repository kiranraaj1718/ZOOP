# Phase 5 report: driver portal, trips and live tracking

**Date:** 18 December 2026. **State:** complete, waiting for approval. Phase 6 has not been started.

## 1. Result

A driver can run a trip on a phone. The office follows every bus live, sees estimated arrival times, and can look at past trips with their recorded way. Old positions are never shown as live, and late or impossible positions never move a bus.

| Check | Result |
|---|---|
| Backend, on the project's MongoDB | 1,071 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 50 of 50 passed |
| Python service | 24 of 24 passed |
| Scripts | 17 of 17 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 129 of 129 passed |
| Browser, Chennai | 129 of 129 passed |
| 20 buses, a position every 10 seconds, 10 minutes | 1,198 of 1,198 stored, no error |
| Records from before Phase 5 | 14,424 compared by ID, none is missing |
| Known vulnerabilities (`npm audit`) | 0 |

These include all tests of Phases 1 to 4. Output: [test results](test-results/phase-5.md). The CI workflow has still never run, because nothing is pushed.

## 2. Please decide

**12 demonstration routes have a conflict that Phase 4 did not notice.** Buses 13 and 14 make two trips. The corrected check now counts the drive from the end of one trip to the start of the next. In Coimbatore that is 22 to 29 minutes, and the timetable leaves less. Affected are 8 routes in Coimbatore (COI-M13 to M16, COI-E13 to E16) and 4 in Chennai (CHE-M13 to M16).

I did not change them, as you asked. They are marked "Needs attention", and their trips can still be started. Newly generated demonstration data no longer has the conflict. I can publish corrected versions of the 12 routes through the application, as an administrator would. That keeps the old versions.

## 3. Acceptance criteria

| Requirement | Result |
|---|---|
| Driver portal | Works. Tested in Chrome at phone size, not yet on a real phone |
| Trip lifecycle | Works, with audit log and history |
| GPS every 10 seconds | Yes, while the page is open and the browser gives positions |
| Live fleet map | Positions arrive without reloading |
| GPS history | Stored in MongoDB, with playback |
| Latest position | Never replaced by an older one, also with simultaneous requests |
| Impossible movement | Refused |
| Shared ETA baseline | Version 1.0.0, same results in Node.js and Python |
| Stop progress | By button and by GPS |
| Network interruption | Positions wait on the phone and arrive once, in order |
| Driver permissions | Enforced. Every address was tested against every role |
| Database isolation | Real data still holds no people, buses or trips |
| Earlier functions | All earlier tests pass |
| **Redis** | **Not complete.** Switched off until your virus scan. Tracking works without it |

## 4. Completed features

- **Second trips:** publishing a route now checks the drive between two trips plus the turnaround time. If the drive cannot be calculated, publishing is refused.
- **Trips** are made from the approved version of a route, once per route and day. A trip that has started is not affected by later changes of the route.
- **Driver portal:** today's and earlier trips, bus check, start, next stop, estimates, arrival and departure, delay, incident, interruption, completion, map.
- **GPS:** checks of every point, queue on the phone for lost connections, clear messages when GPS is refused or missing.
- **Live tracking** for the office with all requested filters, and a trip page with the position, stops, reports and history.
- **Trip dashboard** with the requested figures, all counted from stored trips.
- **Office actions:** other bus or driver for one trip, end or cancel with a reason, correct times afterwards with the old values kept.
- **Access log** of everybody who looked at bus positions.
- **Tools:** GPS test sender and load test.

## 5. Details

| Topic | Where |
|---|---|
| Trips, GPS, Socket.IO, ETA, permissions, all new addresses | [12 Trips and tracking](12-trips-and-tracking.md) |
| Collections and indexes | [03 Database design](03-database.md) |
| ETA formula | [04, section 3.1](04-ai-integration-contract.md#31-shared-baseline) |
| Decisions made without asking | [06, section 8](06-decisions.md#8-decisions-made-during-phase-5) |
| Which test covers which scenario | [Test plan](test-plan.md#phase-5-scenarios) |

**New collections:** `trips`, `gpsHistory`, `latestBusPositions`, `etaPredictions`, `tripIncidents`, `locationAccessLogs`. Stops are kept inside the trip instead of in `tripStops`.

**Main new files:** in `backend/src` the services `tripPlanner`, `tripService`, `tripView`, `trackService`, `routeTrack`, `tripTravel`, `etaBaseline`, `schoolClock` and `calendar`, `models/tracking.js`, `sockets/live.js`, `routes/tripEndpoints.js` and `validators/tripSchemas.js`; four pages, three components and the services `live`, `gpsQueue` and `tracker` in `frontend/src`; `ai-ml/prediction/eta_baseline.py`; `shared/`; `scripts/gps-sender.mjs` and `gps-load-test.mjs`. The complete list is in the commit.

**Packages:** nothing new was downloaded. `socket.io-client`, until now only used by tests, is now part of the frontend.

## 6. Load test

20 buses, 5 office screens, 10 minutes, on this computer, with a second backend on the test databases:

| Measure | Half within | 95% within | Slowest |
|---|---|---|---|
| Check and store a position, until the answer | 30 ms | 42 ms | 86 ms |
| From sending until it reaches an office screen | 29 ms | 41 ms | 84 ms |

- 5,990 of 5,990 live messages arrived. No connection was lost.
- The backend used 3.8% of one processor core on average and at most 212 MB of memory.
- An earlier run, while I was using the computer for other work, had single answers of up to 0.9 seconds. It also found a defect: 13 positions were refused, see section 8.

Phones, office screens and server were on the same computer, so the mobile network is not part of these times. The five-second rule for parents is checked in Phase 6.

## 7. Failures caused on purpose

| Failure | Result |
|---|---|
| **This project's MongoDB stopped by force** while 5 buses were sending | Every confirmed position was stored exactly once, and each bus had its newest position. Unconfirmed ones were sent again. Live updates continued by themselves |
| Connection of the phone lost | Positions waited and arrived afterwards, in order |
| Road routing stopped | Positions still count. Away from the route, "no estimate possible" is shown |
| Two starts for the same bus or driver | One succeeds |
| Office connection closed and opened again | Tracking continues after a new check of the rights |

## 8. Security review and fixed defects

34 rules were broken on purpose, one at a time. 26 were noticed at once. For the other 8 I added tests, and now all 34 are noticed. This was a review by the developer, not an independent security audit.

| Defect found in my own work | Fix |
|---|---|
| A bus could be sent to the workshop while on the road | Refused until the trip is interrupted or ended |
| A replaced driver would have kept hearing the bus's position for up to 15 minutes | Everybody has to ask again after a change of driver |
| Scattered GPS errors could together have replaced the right position | Only three in a row that agree |
| Positions were refused when a road briefly left the city's area | About 5 km of margin |
| A standing phone sends nothing, so a waiting bus looked lost | The phone is asked for a fresh position |
| A bus away from its route could mark stops as passed | Counted only on the route |
| Every position reached the office twice | One message |
| Planning again counted as a change, so the office could not save a form | Only real changes count |

## 9. Screens

| | |
|---|---|
| ![Live tracking](screenshots/phase-5/live-desktop.png) Live tracking. Buses 14 have no connection and are marked | ![Trips](screenshots/phase-5/trips-desktop.png) Trips of the day |
| ![Running trip](screenshots/phase-5/trip-live-desktop.png) A running trip | ![Past trip](screenshots/phase-5/trip-history-desktop.png) A past trip with playback |
| ![Driver before the start](screenshots/phase-5/driver-scheduled-mobile.png) Driver, before the start | ![Driver during the trip](screenshots/phase-5/driver-running-mobile.png) Driver, during the trip |

More are in [screenshots/phase-5](screenshots/phase-5/). The real durations in the trip dashboard are short because the test sender ran only for some minutes.

## 10. Limits and open points

- **Locked phones:** a browser stops sending positions when the screen is locked or another app is in front. The page keeps the screen on where the browser allows it.
- **Not tested on a real phone** or in a moving bus, and only in Chrome. A phone also needs HTTPS for GPS, which comes with deployment.
- The phone's clock is trusted. One that is wrong by several minutes makes positions look old or refused.
- If a driver logs out without a connection, waiting positions on the phone are lost.
- Estimates use the road network plus the planned buffer. They know no real traffic and have not been compared with real journeys. If a bus starts early, they do not assume that it waits for the planned time.
- Trips of another city than the loaded road map get no estimate away from their route.
- **Redis** and the **AI start-up problem** of Phase 1 are unchanged: the first is untested, the second did not occur again.
- **Demonstration data:** besides the generated trips, `bell_sim` now holds about a dozen short trips of today from the test sender and my browser checks, and their log entries.

## 11. Plan for Phase 6: parent portal and live tracking

| Part | Content |
|---|---|
| Live map for parents | The bus of their own child, only during the trip |
| Rights | Checked for every request and subscription. Tracking ends with the trip, and with the drop-off once attendance exists (Phase 11) |
| Arrival times | Estimate for the child's own stop, and how many stops are before it |
| Transport details | Bus, driver, planned times, earlier trips of the child |
| Redis | Cache for current positions, after your scan |
| Test | A position reaches a parent within 5 seconds |

**Needed before Phase 6:** what a parent may see on the map (decision M4). The proposal is the bus, their own stop and the number of stops before it, with other stops hidden.
