# Phase 6 report: parent portal and live tracking

**Date:** 18 December 2026. **State:** complete, waiting for approval. Phase 7 has not been started.

## 1. Result

A parent sees at once when the bus of their child comes, and can follow it on a map. Only the own child's bus, the own stop and the school leave the server. Tracking ends by itself when the child's stop is completed.

| Check | Result |
|---|---|
| Backend, on the project's MongoDB | 1,118 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 59 of 59 passed |
| Python service | 24 of 24 passed |
| Scripts | 17 of 17 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 144 of 144 passed (see section 8 about one earlier run) |
| Browser, Chennai | 144 of 144 passed |
| **Position to parents within 5 seconds** | **Met.** Slowest of 12,000: 0.11 seconds |
| Records from before Phase 6 | 46,109 compared by ID, none is missing |
| Known vulnerabilities (`npm audit`) | 0 |

These include all tests of Phases 1 to 5. Output: [test results](test-results/phase-6.md). The phone and tablet sizes are simulated in Chrome. **Nothing was tested on a real phone.**

## 2. Your two tasks before the start

### The 12 conflicting routes are corrected

Each conflict lies between two trips of one bus. Moving the second trip of each pair was enough, so **6 new versions resolve all 12 conflicts**. They went through the normal check and approval, and apply from 19 December.

| Route | Before | Now | Students |
|---|---|---|---|
| COI-M15 | 05:50 to 06:40 | 05:35 to 06:25 | 26 |
| COI-M16 | 06:14 to 07:05 | 05:59 to 06:50 | 34 |
| COI-E15 | 17:15 to 18:19 | 17:30 to 18:34 | 43 |
| COI-E16 | 17:15 to 18:18 | 17:20 to 18:23 | 45 |
| CHE-M15 | 05:59 to 06:45 | 05:54 to 06:40 | 42 |
| CHE-M16 | 05:45 to 06:35 | 05:35 to 06:25 | 37 |

COI-M13, M14, E13, E14 and CHE-M13, M14 needed no change of their own. Seats, buses, drivers and locations are the same, and the old versions are still there. All 12 could be corrected. Bus 5 still shows its expired certificate, on purpose.

### Why 1,198 positions and not 1,200

It was the timing of my test, not lost positions. After each answer the test waited 10 seconds, so each round took about 9 milliseconds longer. The buses that began last ran out of time just before their 60th position. I confirmed it with the original test. With a fixed timetable it is now exactly 1,200 of 1,200.

## 3. Acceptance criteria

| Requirement | Result |
|---|---|
| Parent portal | Home, live tracking, children, schedule, history, profile, settings |
| Several children | Yes, also on different buses |
| Own child's bus only | Yes, in the API and in live messages |
| Within 5 seconds | Yes, see section 5 |
| ETA | Shared baseline of Phase 5, unchanged |
| Morning and evening | Independent |
| Stops of other children | Never sent |
| Completed trip | No tracking |
| Cutoff at the drop-off stop | Yes |
| Access log | Yes, also refused attempts |
| History | Own children only, without positions |
| Recovery after a lost network, server or database | Yes, by itself |
| Without Redis | Redis was never started |

## 4. How it works

| Topic | Where |
|---|---|
| What parents see, when tracking ends, rooms, access log, addresses | [13 Parent portal](13-parent-portal.md) |
| Collections and indexes | [03 Database design](03-database.md) |
| Decisions made without asking | [06, section 9](06-decisions.md#9-decisions-made-during-phase-6) |
| Which test covers which scenario | [Test plan](test-plan.md#phase-6-scenarios) |

- A parent asks for a **child**, never for a bus or a trip. The server decides from today's seat which trip belongs to it.
- Each child has a **view** of the trip. It contains the number of stops before the own one, but no other stop.
- A changed seat, link, trip or account is noticed at once, and open pages lose access without a reload.
- If the bus passed the child's stop without stopping, it **stays visible**, because the child may still be on board.

**No new collection.** `locationAccessLogs` got four fields and an index on the child, `trips` an index on students and date. Four new addresses. No new packages.

**Main new files:** `familyService`, `familyView`, `sockets/family`, `familyEndpoints`, `familySchemas` in `backend/src`; five pages, four components, the store `family` in `frontend/src`; `scripts/lib/demo-family.mjs`. The complete list is in the commit.

## 5. Load test

20 buses with a position every 10 seconds, **200 parents** (10 for each bus) and 5 office screens, 10 minutes, 2,000 students in the database, all on this computer:

| Measure | Median | P95 | P99 | Slowest |
|---|---|---|---|---|
| Store a position | 25 ms | 43 ms | 53 ms | 77 ms |
| From sending to the parent's connection | 25 ms | 50 ms | 59 ms | 109 ms |
| From sending until the map in a real browser has changed (40 positions, one page) | 36 ms | 48 ms | – | 48 ms |

- 1,200 of 1,200 positions stored. 12,000 of 12,000 parent messages arrived, **none about another bus**.
- No connection was lost. No request failed.
- Backend 4.6% of one processor core on average, at most 222 MB. MongoDB 6.6%.
- While the marker moves, 3 of 14,543 pictures took longer than 50 ms.

The times start when the phone sends, so they include more than the required part. Not included is a mobile network, because everything ran on one computer.

## 6. Security tests

| Attempt | Result |
|---|---|
| Another parent's child, by API or live connection | Refused like an unknown child, recorded |
| Trip, road shape, recorded track, fleet, stops, students | Refused |
| Invalid or manipulated requests, many attempts | Refused. After 10 the connection is closed |
| After completion, cancellation, own stop, pause, other bus | No position, also on open pages and new connections |
| Deactivated account, removed link, session ended on another server | Connection closed, page empty |
| Real and simulated data | Separate |
| **Everything a browser received during a trip** was searched for the names and places of another child | Nothing found |

26 rules were broken on purpose. 18 were noticed. One turned out to be unnecessary code and was removed, and one is a second safeguard that changes nothing when missing. For the other 6 I added tests, and all are noticed now. This was a review by the developer, not an independent audit.

### Defects found and fixed

| Defect | Fix |
|---|---|
| The page of a deactivated parent kept the last position on the screen | It goes to the login at once |
| After a database failure the live connection did not always try again | It does |
| With 200 parents, 1% of the messages took over a second, because live checks planned the whole day again | Live checks no longer plan. Slowest now 0.11 instead of 1.5 seconds |
| A morning trip that the driver never completed hid the bus of the evening | The latest trip is shown first |
| The GPS settings of Phase 5 could not be changed on the Settings page | They can |

## 7. Screens

| | |
|---|---|
| ![Live tracking](screenshots/phase-6/track-desktop.png) Live tracking | ![Phone](screenshots/phase-6/track-mobile.png) The same on a phone |
| ![Home](screenshots/phase-6/home-desktop.png) Home. The morning trip was never completed and shows as offline | ![Situations](screenshots/phase-6/home-situations-desktop.png) Five children in different situations |
| ![History](screenshots/phase-6/history-desktop.png) History | ![Schedule](screenshots/phase-6/schedule-desktop.png) Schedule |
| ![Children](screenshots/phase-6/children-situations-desktop.png) My children | ![Settings](screenshots/phase-6/settings-desktop.png) Settings, with the messages planned for Phase 10 |

More are in [screenshots/phase-6](screenshots/phase-6/).

## 8. Limits and open points

- **Real phones, real journeys:** not tested. Estimates have not been compared with real arrivals.
- **Redis:** off until your virus scan, so this mandatory requirement is still open.
- Whoever follows a bus for a whole trip can see where it stops, and so guess other stops. Only hiding the bus until it is close would prevent this.
- The cutoff depends on recorded stops. If the driver and GPS both miss a departure, the bus stays visible until the trip ends.
- A trip that a driver never completes stays visible to its parents as "Offline" until the office ends it.
- Map pictures of OpenStreetMap stay in the browser's normal cache. They show an area, not a bus.
- A child's history needs a seat on that day. It does not say whether the child was on the bus.
- **One unstable run:** one complete Coimbatore browser run had 3 failures in different tests, right after MongoDB had needed more than 30 seconds to start. The same 3 passed alone, and the complete run passed again (144 of 144). I found no defect, but cannot rule one out.
- The CI workflow has still never run, because nothing is pushed.
- **Simulated data:** my tests started and ended about 20 trips of today in `bell_sim`.

## 9. Plan for Phase 7: simulator and AI datasets

| Part | Content |
|---|---|
| Simulator | Many buses through the same GPS interface, start, pause and stop from the office, up to 10 times faster |
| Faults | Delays, lost GPS, lost connection, breakdown, detours, wrong positions |
| Datasets | Trips with positions and arrival times for the ETA model, repeatable from a start number |
| Split | Training and test data separated by whole days |
| Documentation | Every assumption of the traffic, because the model can only learn what is simulated |

Done when a dataset can be made again exactly, and its description names size, period and faults.

**No decision is needed before Phase 7.** M6, whether a model trained on simulated data may serve real trips, is needed before Phase 9.
