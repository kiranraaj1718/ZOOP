# Phase 4 report: seats and routes

**Date:** 17 December 2026. **State:** complete, waiting for approval. Phase 5 has not been started.

## 1. Result

Administrators can give seats for morning and evening, keep a waiting list, draw routes on a map, approve them as versions that never change, and see the timetable of any day. A bus cannot be overfilled, also not when many people work at the same moment.

| Check | Result |
|---|---|
| Scripts | 17 of 17 passed |
| Backend, on the project's MongoDB | 943 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 37 of 37 passed |
| Python service | 14 of 14 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 114 of 114 passed |
| Browser, Chennai | 114 of 114 passed |
| Known vulnerabilities (`npm audit`) | 0 |

These include all tests of Phases 1 to 3, as a regression test. One Phase 3 test was rewritten: it had set the number of seats in use by hand, while the capacity is now checked against real seats. Full output: [test results](test-results/phase-4.md). The CI workflow has still never run, because nothing is pushed.

## 2. Acceptance criteria

| Requirement | Result |
|---|---|
| 1,000 students, 20 buses, at least 150 locations | Loaded for each of the two cities |
| Simultaneous allocation | No bus overfilled in any test |
| Morning and evening independent | Yes, and each trip of a bus on its own |
| Duplicate allocation | Prevented, also by the database |
| Waiting list | Works, in order of requests |
| Route builder | Map, list, mouse and keyboard |
| Road distance | From OSRM only |
| Schedule conflicts | Prevented for buses and drivers |
| Version history | Published versions cannot be changed |
| Approval before publishing | Required, with a check of the present state |
| Audit log | All requested operations |
| Permissions of parents and drivers | Unchanged. Every address was tested against every role |
| Separation of real and simulated data | Tested |
| No unexpected deletions | 7,828 earlier records compared by ID, none is missing |
| Without Redis | Redis was never started |
| Earlier features | All earlier browser and backend tests pass |

## 3. Concurrency

| Scenario | Result |
|---|---|
| 200 simultaneous requests for 40 seats, through two servers on the same database | Exactly 40 seats, 160 refusals, in 8.5 seconds |
| The same request 10 times | One seat |
| 10 cancellations and 10 new requests together | Count always right |
| Bus made smaller while 12 seats are given, 4 rounds | Never more students than seats |
| New version with a smaller bus while seats are given, 4 rounds | Never more students than seats |
| Students moved crosswise between two buses | Nobody lost, nobody twice |
| Two approvals for the same bus, or the same driver, 5 rounds each | One succeeds, one is refused |
| Two people give the last free seat to two waiting students | One of them gets it |
| Failure in the middle of a transaction | No trace left |
| **MongoDB killed 0.5 seconds into 120 both-way requests** | Nothing was confirmed and nothing was saved. Sent again, the bus filled to 40 |
| **MongoDB killed 3 seconds into 120 both-way requests** | 20 were confirmed, and exactly these 20 had both seats after the restart. Nobody had only one of two. Sent again, the bus filled to 40 |
| Road routing stopped | Saved routes stay visible, drafts can be saved, approval without a calculation is refused, works again afterwards |

## 4. Completed features

- **Seat allocation:** one student or many, both ways together or separately, change, cancel, break, dates in the future, history.
- **Suggestions** with reasons, and proposals for many students. A person always approves.
- **Dashboard** with demand, seats, occupancy, full trips and conflicts, and all requested filters.
- **Waiting list** with order, priority with a reason, end date, and free seats.
- **Routes:** drafts, copy, opposite direction, status, versions, comparison, bringing back.
- **Route builder:** locations from the map or a list, dragging or arrow buttons, line and times by road while drawing.
- **Timetables** with stay, extra time for traffic, operating days, school holidays, first and last day. The schedule shows any day and why something does not run.
- **Parents** see bus, planned time and days of their own children. **Drivers** see their own routes.

## 5. Details

| Topic | Where |
|---|---|
| Design of seats, waiting list, routes and versions, all 37 new addresses | [11 Seats and routes](11-seats-and-routes.md) |
| Collections and indexes | [03 Database design](03-database.md) |
| Contract for the optimiser, naive route baseline | [04, section 2](04-ai-integration-contract.md#2-route-optimisation) |
| **Proposed shared ETA baseline, for your review** | [04, section 3.1](04-ai-integration-contract.md#31-shared-baseline) |
| Decisions made without asking | [06, section 7](06-decisions.md#7-decisions-made-during-phase-4) |
| Which test covers which scenario | [Test plan](test-plan.md#phase-4-scenarios) |

**New collections:** `routes`, `routeVersions`, `seatAllocations`, `waitingList`. `buses` and `students` got one internal field each. No existing record had to be changed for that.

**One direct change of simulated data:** the first generated routes contained the reason "Shorter way", which was not true. Because the seed script never changes existing routes, I corrected the text in two simulated records for each city directly in `bell_sim`. Real data was not involved.

**Main new files:** in `backend/src` the services `seatBoard`, `seatRules`, `allocationService`, `suggestionService`, `waitingListService`, `routeService`, `routeReview`, `routePlan`, `transportView` and `optimisationInput`, `models/transport.js`, `validators/routeSchemas.js` and `routes/routeEndpoints.js`; ten pages and twelve parts in `frontend/src`; `scripts/lib/demo-routes.mjs` and `demo-seats.mjs`. The complete list is in the commit. **No new packages.**

### Conflicts with earlier phases

| Conflict | Solution |
|---|---|
| Phase 3 counted seats for each bus and direction, but a bus may now make several trips | The number on the bus is now its fullest trip. The database rule stays |
| The first design kept waiting students among the allocations | Own collection, as you asked |
| Student records, locations and buses could be changed under a seat | Refused with the reason. Nobody loses a seat silently |

### Demonstration data

| For each city | Coimbatore | Chennai |
|---|---|---|
| Routes, morning and evening | 16 + 16 | 16 + 16 |
| Versions | 35, among them one replaced, one draft, one that begins later | 35 |
| Seats given | 1,416 | 1,343 |
| Waiting students | 19 | 28 |
| Trips that are full | 5 of 32 | see the dashboard |

Buses 13 and 14 make two trips in each direction. Bus 5 has an expired certificate, so its routes show a conflict on purpose. `npm run seed` adds routes only to a school that has none, and a second run added nothing.

## 6. Security review

29 rules were broken on purpose, one at a time. At first six went unnoticed:

- Five had no sufficient test, among them seats that begin later and two approvals for the same driver. Tests were added, and now they are noticed.
- One is still not noticed by a test: removing the lock on the bus when a version is approved. It changes nothing, because a later step in the same transaction locks that bus anyway.

This was a review by the developer, not an independent security audit.

### Problems found and fixed

| Problem | Fix |
|---|---|
| The place on the waiting list was counted across both schools | Counted for each school and direction |
| Old versions showed "0 students" when the number was not known | Shows "not known" |
| Suggestions offered another location more than 5 km away | Only within 2 km by road |
| A schedule said "Runs" for a bus with an expired certificate | Shows the problem, also for days in the future |
| Adding a location was reported as a change of the timetable | Only real changes are named |
| Leaving a page during a map animation caused an error | Fixed |
| Searching a location in the builder hid those without open wishes | A search finds all |

## 7. Performance

With both cities loaded and five requests at a time on this computer:

| Request | Half of the answers within | 95% within |
|---|---|---|
| Seat dashboard, one school | 335 ms | 419 ms |
| Students with seats | 376 ms | 384 ms |
| Routes | 142 ms | 177 ms |
| Schedule of a day, both schools | 283 ms | 347 ms |
| Waiting list | 485 ms | 513 ms |
| Suggestions for a student, with road distances | 246 ms | 263 ms |
| Proposal for all students without a seat | 373 ms | 451 ms |

These are observations, not a load test.

## 8. Screens

| | |
|---|---|
| ![Seat allocation](screenshots/phase-4/seats-desktop.png) Seat allocation | ![Seats of a student](screenshots/phase-4/student-new-desktop.png) Suggestions for one student |
| ![Waiting list](screenshots/phase-4/waiting-desktop.png) Waiting list | ![Routes](screenshots/phase-4/routes-desktop.png) Routes |
| ![Morning route](screenshots/phase-4/route-desktop.png) Morning route | ![Evening route](screenshots/phase-4/route-evening-desktop.png) Evening route |
| ![Route builder](screenshots/phase-4/builder-desktop.png) Route builder | ![Comparison](screenshots/phase-4/compare-desktop.png) Comparison of versions |
| ![Schedules](screenshots/phase-4/schedules-desktop.png) Schedules | ![Version history](screenshots/phase-4/versions-desktop.png) Version history |
| ![Parent on a phone](screenshots/phase-4/home-parent-mobile.png) Parent, phone | ![Driver on a phone](screenshots/phase-4/home-driver-mobile.png) Driver, phone |

More, also for tablet, are in [screenshots/phase-4](screenshots/phase-4/).

## 9. Limits and open points

- **Redis:** off and untested until your virus scan of `.tools\redis`.
- **AI start-up problem:** did not occur. Still recorded as unresolved.
- Times are estimates from the road network plus a fixed percentage for traffic. They have not been compared with real journeys.
- Between two trips only a fixed pause is checked, not the way from the school to the next first location.
- Seats are given one after another for each bus. When very many people want the same bus in the same second, the last one waits several seconds.
- Published versions are protected by the application. Somebody with direct access to the database could still change them.
- On touch screens the order of locations is changed with the arrow buttons, not by dragging.
- Suggestions never open a new route. They follow simple rules and are not optimised.
- Browser tests ran only in Chrome.

## 10. Plan for Phase 5: driver portal and trips

| Part | Content |
|---|---|
| Trips | Made from a published version for a day, with their own copy of the students. Breaks and holidays are left out |
| Driver portal | Start, arrive, finish, interruption, for a phone |
| Positions | Checked points from the phone, kept on the phone without a network and sent later |
| Attendance | Boarded, dropped off, absent |
| ETA | The shared baseline, once you have approved it |
| Foundation for messages | Events stored with the change that caused them |

Done when a full trip runs on a phone-sized screen, including a lost connection.

**Needed before Phase 5:** your decision on the shared ETA baseline (M2).
