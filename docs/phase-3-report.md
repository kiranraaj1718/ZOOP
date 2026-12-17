# Phase 3 report: transport administration

**Date:** 17 December 2026. **State:** complete, waiting for approval. Phase 4 has not been started.

## 1. Result

The transport office can manage schools, buses, drivers, students, parents, locations and maintenance in the browser, and import students from a file. 20 buses, 1,000 students and 162 locations per city are loaded as simulated data, for both cities.

| Check | Result |
|---|---|
| Scripts | 17 of 17 passed |
| Backend, on the project's MongoDB | 640 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 29 of 29 passed |
| Python service | 14 of 14 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 93 of 93 passed |
| Browser, Chennai | 93 of 93 passed |
| Known vulnerabilities (`npm audit`) | 0 |

These include all tests of Phases 1 and 2. Full output: [test results](test-results/phase-3.md). The CI workflow has still never run, because nothing is pushed.

## 2. Please look at this first

1. **Part of the code was not written in my session.** At 11:08 to 11:37 on 17 December, first versions of most new pages and of the transport part of the seed script appeared in the project folder. They were Phase 3 work that fitted this project, so they come from you or from another session. I reviewed all of it, rewrote or corrected much of it, and kept the rest. A copy of the state I found is outside the project, in a temporary folder that Windows may clear.
2. **The same work had emptied and refilled the simulated database.** The Chennai accounts from Phase 2 were gone; I added them again. I updated the generated Coimbatore records in place and deleted none. The real database `bell` is still empty.
3. **Another project used port 4100 for a while.** At 08:09 a test server of another project was running on this project's backend port. I left it alone, and it had ended by the afternoon. If that happens again, `npm start` says so and stops; `BACKEND_PORT` in `.env` can be changed.

## 3. Pending points from your approval

| Point | State |
|---|---|
| No automatic change of production databases | A production server refuses to work until somebody runs `npm run prepare-database -- --apply`. Tested |
| Redis off | Not started, and nothing in Phase 3 needs it |
| AI start-up problem | Recorded as an [unresolved investigation](08-startup-investigation.md). It did not occur during this phase |
| Login load test | In the [test plan](test-plan.md#planned-load-tests) for Phase 14 |
| No requests from other local applications | Refused since this phase, both for the API and for the real-time channel. Tested |
| Ports checked before starting | The start stops with a message if another program uses a port |
| Correction | The Phase 2 report named one request from your other project. There were three. The report is corrected |

## 4. Completed features

- **Dashboard:** all requested figures from the database, two charts with tables, map, documents to renew, maintenance, recent activity, state of the services. Later features are named as not available.
- **Schools:** details, position on a map, times, holidays, classes. Several schools are possible.
- **Fleet:** all requested fields and five statuses, driver assignment, documents with warnings.
- **Drivers:** registration with a new or an existing login, licence warnings, availability.
- **Students:** registration, guardians, stops for morning and evening, changes for many at once, export.
- **Parents:** list with children, own second contact and message choices.
- **Locations:** map with groups and a different symbol for each kind, draggable marker, search for possible duplicates, distance by road.
- **Import:** template, example, check, preview, confirmation, progress, continuation after an interruption, report of problems.
- **Maintenance, settings, audit entries, search, sorting, pages and exports** for all lists.

## 5. Details

| Topic | Where |
|---|---|
| Rules, import, all 51 new addresses with their access rules | [10 Administration](10-administration.md) |
| Collections, fields and indexes | [03 Database design](03-database.md) |
| Decisions made without asking | [06, section 6](06-decisions.md#6-decisions-made-during-phase-3) |
| Which test covers which scenario | [Test plan](test-plan.md#phase-3-scenarios) |

**New collections:** `schools`, `stops`, `buses`, `maintenanceRecords`, `importHistory`, `systemSettings`. `students`, `parents` and `drivers` have new fields.

**Main new files:** the services for schools, fleet, drivers, maintenance, students, parents, stops, imports, settings and the dashboard and `routes/transportEndpoints.js` in `backend/src`, 19 pages and the shared table, chart and map parts in `frontend/src`, `scripts/prepare-database.mjs`. **Removed:** the temporary map preview of Phase 1. The complete list is in the commit.

### New packages

| Package | Licence | Purpose |
|---|---|---|
| papaparse 5.7.2 | MIT | Reads CSV files |
| chart.js 4.6.3 | MIT | Charts on the dashboard |
| leaflet.markercluster 2.0.0 | MIT | Groups nearby markers |

### Simulated data for each city

| Records | Number |
|---|---|
| School | 1 |
| Buses | 20: 14 with driver, 3 available, 1 under maintenance, 1 unavailable, 1 inactive |
| Drivers | 28: among them 1 inactive, 1 unavailable, 1 expired and 1 expiring licence |
| Students | 1,000: 980 active, 940 with transport, 25 of them without a stop |
| Parents | 1,328 (Coimbatore), 1,319 (Chennai) |
| Locations | 162: 158 for pickup, 158 for drop-off, 2 inactive |
| Maintenance records | 7. Coimbatore has 9, two of them from the earlier seeding |

Running `npm run seed` again adds nothing, deletes nothing and keeps changes made by hand. Dates such as expiring insurance are counted from the day of the first run.

## 6. Reliability and performance

| Situation | Observed |
|---|---|
| Road routing stopped | Road distance is refused with a message. Everything else works |
| AI service stopped | Dashboard works, status shows reduced features |
| MongoDB stopped | Requests are refused with a clear message. Work continued 7 seconds after it was back |
| Backend killed during an import of 5,000 students | Stopped at 800. Shown as interrupted after 55 seconds, then continued: 5,000 students, none twice |
| Two imports of the same 250 students at once | 250 students |
| Second backend on the same port | Ends with an error |

Check of a file with 3,000 students: 0.45 seconds. Answers with both cities loaded and five requests at a time on this computer:

| Request | Half of the answers within | 95% within |
|---|---|---|
| Lists (students, buses, drivers, parents, locations) | 33 to 92 ms | 37 to 150 ms |
| Locations sorted by number of students | 187 ms | 226 ms |
| Dashboard | 432 ms | 615 ms |
| Export of 2,000 students | 861 ms | 1,095 ms |

These are observations, not a load test. The computer was also running other programs.

## 7. Security review

22 rules were broken on purpose, one at a time. At first five went unnoticed:

- Two had no test. Tests for office notes and for a second server taking over an import were added.
- One test ran, but not in the selected files. With them, it was noticed.
- One rule was a duplicate of a later check and was removed.
- One change had no effect on behaviour. Breaking the same rule properly was noticed by two tests.

This was a review by the developer, not an independent security audit.

### Problems found and fixed

| Problem | Fix |
|---|---|
| Locations outside the loaded road map showed "0 m by road" | No distance is given outside the map. Applies to all later phases |
| Open lists asked the server again every 0.3 seconds | Asked once. A browser test watches this |
| One broken page blocked all other pages until the browser was reloaded | Opening another page clears it |
| All exports, the road distance and saving a driver without a phone number did not work in the pages found at 11:37 | Fixed and tested |
| Seeding failed if somebody had started maintenance on the same bus | The existing record stays |
| Both cities used the same codes for buses and stops | Codes start with the city |

## 8. Screens

| | |
|---|---|
| ![Dashboard](screenshots/phase-3/dashboard-desktop.png) Dashboard | ![Schools](screenshots/phase-3/schools-desktop.png) Schools |
| ![Edit school](screenshots/phase-3/school-edit-desktop.png) Edit school | ![Buses](screenshots/phase-3/buses-desktop.png) Fleet |
| ![One bus](screenshots/phase-3/bus-desktop.png) One bus | ![Drivers](screenshots/phase-3/drivers-desktop.png) Drivers |
| ![One driver](screenshots/phase-3/driver-desktop.png) One driver | ![Students](screenshots/phase-3/students-desktop.png) Students |
| ![One student](screenshots/phase-3/student-desktop.png) One student | ![Import](screenshots/phase-3/import-desktop.png) Import |
| ![Parents](screenshots/phase-3/parents-desktop.png) Parents | ![Locations](screenshots/phase-3/locations-desktop.png) Locations |
| ![One location](screenshots/phase-3/location-desktop.png) One location | ![Maintenance](screenshots/phase-3/maintenance-desktop.png) Maintenance |
| ![Settings](screenshots/phase-3/settings-desktop.png) Settings | ![Parent on a phone](screenshots/phase-3/home-parent-mobile.png) Parent, phone |

More, also for phone and tablet, are in [screenshots/phase-3](screenshots/phase-3/).

## 9. Limits and open points

- Redis has not been tested since it was switched off. Your virus scan of `.tools\redis` is still needed.
- With both cities loaded, the map shows only the configured city, while lists and figures show both unless a school is chosen. Names such as "Bus 5" then appear twice.
- Parent accounts cannot be created by the import. They need one-time links.
- Message choices of parents are stored, but nothing is sent before Phase 10.
- Map pictures come from OpenStreetMap over the internet. Without internet the map is empty, but the lists and coordinates work.
- An export contains at most 10,000 records.
- Browser tests ran only in Chrome.

## 10. Plan for Phase 4: seats and routes

| Part | Content |
|---|---|
| Seat allocation | Separate for morning and evening, as one transaction, never above the capacity. Only buses that can be used |
| Waiting list | Students without a seat, with the reason |
| Moves | Change of bus, stop or direction, with history |
| Routes | Ordered stops, version history, approval by an administrator, distances by road |
| Checks | Many allocations at the same moment, bus taken out of service with students on it |

Done when simultaneous allocation never overfills a bus. Automatic optimisation stays in Phase 8.
