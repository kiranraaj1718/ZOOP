# 15 Delays, notifications, attendance, analytics, offline driving and privacy

Phases 10 to 13. What was built, how it behaves and where it is limited. Collections: [03 Database](03-database.md).

## 1. Delay detection (Phase 10)

Every accepted GPS point gives a new arrival estimate (the LightGBM model when active and on route, otherwise the baseline, see [04](04-ai-integration-contract.md)). From that estimate, for each point still to come:

| Rule | Value |
|---|---|
| Late | predicted arrival more than **300 s** after the planned arrival (exactly 300 s is not late) |
| On time again (recovery) | 240 s or less; the gap avoids messages going back and forth |
| A new delay after recovery | A new **episode** of the same point |
| Stable delay ID | `delay_` + first 24 hex characters of SHA-256(`v1|tripId|stopId|episode`); `stopId` is `school` for the school point |
| Judged only when | the trip is `in_progress` and the estimate is not `unavailable` |

The delay state (`delays[]` and `approached[]`) is written in the same conditional update as the newer position. A late or repeated GPS request cannot write it, so it cannot report a delay twice or reopen one. Contract test values: episode 1 → `delay_1933ce86ead2fde0693e038e`, episode 2 → `delay_cfc6b0c32a3cd91bbd99fddd`.

## 2. Notifications (Phase 10)

| Kind | Event ID | Who |
|---|---|---|
| Trip started, completed, cancelled | `trip_started:<trip>` etc. | Parents of children on the trip |
| Bus approaching (predicted within 300 s) | `approaching:<trip>:<point>` | Parents of children at that point |
| Bus arrived | `arrived:<trip>:<point>` | Same |
| Delayed / on time again | `delay_<hash>`, `recovered_<hash>` | Same; for the morning school point, children already picked up |
| Boarded, got off, absent | `attendance:<trip>:<student>:<event>` | That child's parents |
| Deletion request decided | `deletion:<request>:<status>` | The requesting parent |

- **One logical notification per event and person:** `_id` = `<eventId>:<userId>`, written with an upsert that only inserts. Repeating the same event adds nothing.
- **Outbox:** the `notifications` document is also the outbox. A dispatcher in the backend claims pending items (30 s lease), sends them to the person's open apps over Socket.IO, and waits up to 3 s for an acknowledgement. If none comes it retries after 2, 4, 8, 16 s (at most 60 s); after 5 attempts the state is `not_connected`. The notification stays in the history in every case.
- **Parents only about their own children:** a parent sees a notification only while still linked to every child it names.
- **In the app:** a bell with the unread count on every page, a list with read/unread state and "mark all read", and a full history at `/notifications`. Email, SMS and push are not built (postponed, as the prompt allows).

## 3. Attendance (Phase 11)

The driver (or the office) records it on the trip page while the trip is running and the bus is stopped. A geofence never records boarding.

| Event | Allowed when | Effect |
|---|---|---|
| Boarded | the child is on the trip, not boarded, not absent | time and who recorded it; parent told |
| Got off | boarded and not yet got off | the parent **no longer sees the bus** (`trackingEndedFor`); parent told |
| Absent | not boarded | parent told |

Errors: `NOT_ON_TRIP`, `NOT_BOARDED`, `ALREADY_BOARDED`, `MARKED_ABSENT`, `WRONG_STATUS`. Each record is in the audit log. The office has an attendance history page (`/attendance`) and parents see their own child's records (`/records`).

## 4. Analytics (Phase 11)

`/analytics` (permission `reports.read`), up to 93 days at a time, for one school or for all schools of the city the platform runs for (`CITY` in `.env`; Coimbatore), so another city's data in the same database is not counted. Charts use Chart.js. Every figure is computed from stored records; where there is nothing to compute from, the page says "no data" rather than show a number.

| Figure | Source |
|---|---|
| Trips planned, completed, cancelled, delayed, on-time share | `trips`; delayed = completed more than 5 minutes after the planned end |
| Fleet utilisation per day | Buses with a trip that day ÷ buses not inactive |
| Occupancy, overall and per route | Children on the trip ÷ bus capacity |
| Attendance | `attendance` marks |
| Optimisation savings | Approved optimisation runs with a fair comparison: distance saving and fuel |
| Estimated fuel savings | **Estimated** by the optimiser from road distance and the bus's km per litre; not measured |
| ETA accuracy | The live comparison of the model and the baseline from `etaPredictions` (Phase 9) |

The analytics page provides sixteen report tables. Each table has a CSV download and the print view includes the selected period. Bus, driver and route filters apply to trip-based figures, including ETA accuracy. Fuel and optimisation comparisons use school approvals. Model performance uses each version's held-out simulation results. Distance uses the planned road segments of completed trips. Waiting time uses lateness at observed morning pickups because the system does not record when a student reached the stop.

## 5. Driver and parent on a phone (Phase 12)

Built earlier (Phase 5) and checked again in Phase 12:

- The driver's phone queues positions (up to 2,000, newest kept) while offline, with the time each was taken, and sends them when the connection returns. Each has a unique event ID, so the server ignores repeats.
- The server never lets a late position replace a newer one (one conditional update). Late points are kept in history as `late`.
- The driver page shows "offline" and the number waiting; the parent page explains an old position and a lost live connection.
- The real-time connection reconnects by itself and subscribes again; pages read their data again after a reconnection.
- Since Phase 13 a child's view sent after a check never moves the bus back to an older position than the one shown.

Not built: PWA installation, background GPS when the screen is off, and push notifications (postponed as allowed). A browser stops sending positions when the driver switches app or locks the phone; the page keeps the screen on where the browser allows.

## 6. Privacy and deletion (Phase 13)

- Parents see only their own children, drivers only their assigned trips (checked on every REST request and every Socket.IO subscription).
- A parent can follow the bus only while the child's trip is running and only until the child got off. Access is checked again on every trip change.
- Every live view of a bus is logged in `locationAccessLogs`.
- Deletion: a parent asks (`Records and privacy` page), an administrator approves or rejects with a reason (`/privacy-requests`, permission `privacy.decide`). What is deleted, kept and verified: [03 Database §6](03-database.md#6-deleting-a-students-data-as-built-in-phase-13).

## 7. API added in Phases 10–13

| Method and path | Permission | Purpose |
|---|---|---|
| GET `/notifications` | logged in | Own notifications, newest first, with the unread count |
| POST `/notifications/read` | logged in | Mark some or all as read |
| GET `/trips/:id/attendance` | driver of the trip or office | Children of the trip and their marks |
| POST `/trips/:id/attendance` | driver of the trip or office | Record boarded, got off or absent |
| GET `/attendance` | `students.read` | Attendance history |
| GET `/parent/children/:id/attendance` | own child | A child's attendance |
| POST `/parent/children/:id/deletion-request` | own child | Ask for deletion (201) |
| GET `/parent/deletion-requests` | parent | Own requests and their outcome |
| GET `/privacy/requests` | `privacy.decide` | Requests to decide |
| POST `/privacy/requests/:id/decision` | `privacy.decide` | Approve, or reject with a reason |
| GET `/analytics` | `reports.read` | Figures for a period and school |

Socket.IO: `notification` (server → app, acknowledged by the app). The tracking events are unchanged ([12](12-trips-and-tracking.md), [13](13-parent-portal.md)).

## QR transport cards (added 21 December 2026)

- **Card.** The office opens a student and chooses **Transport card** (`/students/:id/card`, permission `students.read`) and prints it. The card shows the school, the student's name and class, a QR code and the same code as text.
- **Code.** `BELL1.<student ID>.<signature>` (`backend/src/services/studentCard.js`). It holds no name, class or school. The signature is an HMAC of the environment and the student ID with a key derived from `JWT_SECRET`, cut to 16 characters. So a typed or altered code, or a card made for the simulated data used on real data, is refused (`UNKNOWN_CARD`). Changing `JWT_SECRET` makes every printed card invalid.
- **Scanning.** On the driver's trip page, **Scan a transport card** opens the camera where the browser can read QR codes (`BarcodeDetector`, for example Chrome on Android), and always offers a field to type the code. `POST /trips/:id/attendance/scan` records the student's next step: not boarded → boarded; boarded → got off; afterwards `ALREADY_DONE`. It uses the same rules, audit and parent notifications as recording by hand, and the mark's source is `qr`. A card of a student who is not on the trip gives `NOT_ON_TRIP`.
- **QR drawing.** `qrcode-generator` 2.0.4 (MIT, no dependencies), added to the frontend on 21 December 2026.
- **Checked.** Unit test of the code (valid, altered, other environment, other key, malformed), an integration test (board, drop off, `ALREADY_DONE`, refusals, the parent told once, parents cannot get a card), and a browser test (print page, then the driver types the code: an altered code is refused, then boarded, then got off) on desktop, tablet and mobile. **Not checked:** scanning with a real phone camera (real-device testing is pending).

## Missed stops, early arrivals, route deviations and unexpected stops (added 21 December 2026)

Requirement DLY-2, in `backend/src/services/tripWatch.js` (pure, with boundary tests) and called by the tracker for every new position of a running trip. What was told is kept in `latestBusPositions.watch`, and each event has a stable ID, so it is told once however often positions arrive.

| Event | When | Who is told |
|---|---|---|
| `stop_missed` | The tracker marked a stop "passed": the bus is on the route clearly beyond a stop it never stopped at | The office, and the families of that stop |
| `early_arrival` | Arrival (GPS or driver) more than 5 minutes (300 s) before the planned time; exactly 300 s is not early. Judged once, at the arrival | The office |
| `route_deviation` | The position is further from the route than the off-route setting (plus its accuracy). Each time the bus leaves the route again is a new episode | The office |
| `unexpected_stop` | Within 30 m for 3 minutes or more, not within a planned point's area plus 50 m | The office |

"The office" is every active person who may track all buses (`tracking.view_all`, by role or by a personal grant). The school of an evening trip, where the trip starts, is left out.

**Automated coverage (21 December 2026):** unit boundary tests in `backend/tests/unit/trip-watch.test.js`; integration test in `backend/tests/integration/tracking.test.js` drives simulated GPS positions through the API for early arrival, route deviation, unexpected stop and missed stop, and checks the notifications and their recipients. The live simulator engine does not produce detour or stop-skip faults, so one-click simulator scenarios per event are not built.
