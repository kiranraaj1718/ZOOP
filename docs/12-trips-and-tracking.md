# 12 Trips and live tracking

**Phase 5, 18 December 2026.** How trips are made from routes, how a driver runs one, how positions from the phone are checked and stored, how the office follows the buses live, and how arrival times are estimated.

## 1. The main idea

A **trip** is one run of a route on one day. It is made from the version of the route that is in force that day, and copies what it needs: the points in driving order, the planned times, the students who travel, the bus and the driver. Published versions never change, so a trip that is running or over cannot be changed by a later edit of the route.

```mermaid
erDiagram
  routeVersions ||--o{ trips : "made from"
  trips ||--o{ gpsHistory : "records"
  trips ||--o| latestBusPositions : "current position"
  trips ||--o{ etaPredictions : "estimates"
  trips ||--o{ tripIncidents : "reports"
  trips ||--o{ locationAccessLogs : "who looked"
```

| Collection | One record is |
|---|---|
| `trips` | One run of a route on one day, with its points, status, times and history |
| `gpsHistory` | One accepted position, stored once however often it is sent |
| `latestBusPositions` | The newest position of a running trip, with progress and the current estimate. Changed only by a newer position |
| `etaPredictions` | Every estimate that was made, so that a later model can be judged on the same moments |
| `tripIncidents` | A report of a driver: delay, breakdown, accident and others |
| `locationAccessLogs` | Who looked at bus positions, when, and how |

The points are kept inside the trip, not in a `tripStops` collection: a trip has at most a few dozen, they are always read with it, and a change of a point must be checked against the others in one write.

## 2. Planning trips

There is no nightly job. When the office or a driver looks at a day from today up to 7 days ahead, the trips of that day are made from the routes, once: the database allows one trip per route and day, so two servers doing this at the same moment still make each trip once.

| Situation | What happens |
|---|---|
| A route runs that day, no trip yet | A trip is made, status "scheduled" |
| A new version, bus or driver for that day, trip not started | The trip follows it, with an entry in its history |
| The office chose another bus or driver for this trip | Later route changes keep that choice |
| The day became a holiday, or the route was taken out of service | A trip that has not started is cancelled, with the reason |
| The trip is ready, running, interrupted or over | Never touched |
| Days in the past | Never changed |

The office's choice is kept per trip (`reassigned`). Plans are made again at most every 30 seconds per server, and at once after a route is published or withdrawn on the same server.

## 3. The life of a trip

```mermaid
stateDiagram-v2
  [*] --> Scheduled
  Scheduled --> Ready: driver confirms
  Ready --> InProgress: driver starts
  InProgress --> Interrupted: driver or office, with reason
  Interrupted --> InProgress: driver resumes
  InProgress --> Completed: driver, or office with reason
  Interrupted --> Completed: office, with reason
  Scheduled --> Cancelled: office, with reason
  Ready --> Cancelled: office, with reason
  Interrupted --> Cancelled: office, with reason
```

A delay is a **condition** of a trip, not a status: the driver can report one, and the estimate shows how late the bus is. Each change records who made it, when and why, in the trip and in the audit log.

### Checks before "ready" and "start"

| Rule | Refused with |
|---|---|
| Only the trip's own driver | Not found, the same as a trip that does not exist |
| On the trip's own day, from 60 minutes before its planned start (setting) | `NOT_TODAY`, `TOO_EARLY` |
| The route is still in force and still uses the trip's version | `ROUTE_NOT_IN_FORCE`, `TRIP_OUTDATED` |
| Bus available, not in maintenance, insurance, fitness and registration valid | `CANNOT_RUN`, with every reason |
| Driver available, account active, licence valid | `CANNOT_RUN` |
| No other running trip with the same bus | `BUS_BUSY`, also when two starts arrive at once |
| No other running trip with the same driver | `DRIVER_BUSY` |

The last two are enforced by MongoDB itself: a trip that runs has `active: true`, and a partial unique index allows one such trip per bus and one per driver. Start and the bus or driver are changed in one transaction that also raises the bus's and driver's `guard`, so a bus cannot be sent to the workshop at the same moment as its trip starts. While a trip is in progress, its bus cannot be sent to the workshop or switched off (`BUS_ON_TRIP`). Interrupt or end the trip first.

### Points

The driver presses **Arrived** and **Leaving**, or **Skip** with a reason. Points that were never confirmed count as **passed** when a later one is confirmed. The phone's positions do the same without a tap:

- **Arrival:** two positions in a row inside the area of the next point (its radius plus up to 50 m of GPS error). Arrival counts from the first of them.
- **Departure:** the first position more than 30 m outside the area after arrival.
- **Passed:** the bus is on its route and clearly beyond a point it never stopped at.

Whichever comes first stays: the points are changed only if nobody changed the trip in between, otherwise the change is tried again on the new state.

### After the trip

A completed or cancelled trip is changed only by a **correction**, which needs the right to approve routes and a reason. The old value, the new one, who and why are kept in the trip.

## 4. Positions from the phone

```mermaid
sequenceDiagram
  participant P as Driver's phone
  participant Q as Queue on the phone
  participant B as Backend
  participant M as MongoDB
  participant O as Office screens
  P->>Q: Position every 10 s, with its own ID and time
  Q->>B: Oldest first, up to 100
  B->>B: Check each point
  B->>M: Insert into gpsHistory (unique trip + ID)
  B->>M: Newest position, only if newer than the stored one
  M-->>O: Change stream: new position
  B-->>Q: Answer for each point
  Q->>Q: Remove the answered points
```

### Checks of each point

Limits are settings; these are the starting values.

| Check | Rule | Result |
|---|---|---|
| Who | The driver of this trip | Others: not found |
| Trip | In progress or interrupted | Not yet started: refused |
| After the end | Taken before the end and sent within 30 minutes | History only |
| After the end | Taken after the end | Refused: `TRIP_ENDED` |
| Coordinates | Valid range and inside the city's service area, with about 5 km around it, because roads may leave it for a while | Refused |
| Time | Not more than 2 minutes ahead, not before the start | Refused: `FUTURE_TIME`, `BEFORE_TRIP` |
| Accuracy | Worse than 100 m | History only, not shown as the position |
| Movement | Faster than 120 km/h to the neighbouring points, after taking off both accuracies | Refused: `IMPOSSIBLE_MOVEMENT` |
| Duplicate | Same trip and point ID | Answered as duplicate, stored once |

If the first accepted point was itself wrong, every correct point after it would look like a jump. Three refused points in a row that agree with each other therefore replace the reference. A good point in between starts the count again.

The phone's clock is trusted within these limits. A clock that is several minutes wrong makes positions look old or too new. Phones normally set their clock from the network.

### Trusted and untrusted positions (26 December 2026)

A point can pass every check above and still be false: Android marks points from a mock-location app, and a phone that keeps sending the same position while it reports driving speed is not following the bus. These points are kept apart instead of refused, so the office can see what the phone sent.

| Signal | Rule | Result |
|---|---|---|
| Mock location | The Android app reports the point as a mock location | Untrusted |
| Frozen position | The same position (within 1e-7 degrees) at least 3 times in a row at 5 m/s or more; repeats less than 2 seconds apart do not count | Untrusted |
| While untrusted | A clean point taken at or before the last stored position | Still untrusted ("unconfirmed") |
| Trusted again | 3 clean points spanning at least 30 seconds | Trusted |

- An untrusted point is stored in the history with the quality `untrusted` and its reasons. It never becomes the current position, never moves the estimates and is never shown to parents or students, who keep seeing the last trusted position with its age and the stale warnings above.
- The office trip and live tracking pages mark the bus as "Location not trusted", with the reasons.
- The office gets one alert when an untrusted episode starts ("Bus location not trusted") and one when it ends ("Bus location trusted again"). Each episode has its own event ID, so a retry or a repeated mock point never sends a second alert. Both are written to the audit log (`gps.untrusted`, `gps.trusted_again`) with the reasons and the number of untrusted points.
- The phone gets the answer `late` with `trust: untrusted`, which its offline queue already treats as handled, so it does not resend the point forever. Offline batches of clean points are accepted as before.
- Only the office and the trip's own driver can read the untrusted points in the history.

These rules find the common cases (a mock-location app, a frozen or replayed position); they cannot prove that a position is true. They were tested with simulated points only.

### Late points and the current position

A point that is older than the stored current position goes into the history only. The current position is changed with one conditional database operation, "only where the stored time is older", so a late point can never move a bus backwards, also with two servers. The estimate is written in the same operation as the position it was made from, so an old position never produces an estimate.

The answer to the phone comes only after the point is stored. If MongoDB fails half way, the phone gets no answer and sends again; the point is then a duplicate, and the current position is brought up to date from it.

### How current a position is

| Shown as | Condition |
|---|---|
| Live | Position under 20 seconds old |
| Update delayed | 20 to 60 seconds |
| GPS signal lost | Older, but the phone is still in contact |
| No connection | No contact for over 60 seconds |

The browser works this out again every 5 seconds, so a bus that stops sending turns stale on the screen without a new message. A position that is not live is drawn as a hollow, dashed marker with a warning sign, never as a moving bus.

## 5. The driver's phone

- Positions are taken only between **Start** and **Complete**, through the browser's location function.
- Every 10 seconds the newest position goes into a queue in IndexedDB, with its own ID and the time it was taken, and the queue is sent. A phone that does not move is asked for a fresh position, so a waiting bus does not look lost.
- Without a connection the positions wait and are sent later, oldest first, 100 at a time. The queue keeps at most 2,000 positions, about 5.5 hours; when full, the oldest go first, and the driver is told.
- Answered positions leave the queue at once. Logging out empties it and closes the live connection.
- When location is refused, the driver is told before the trip starts how to allow it.
- Reports are hidden while the bus moves faster than about 15 km/h.

### Limits of a browser

A web page cannot track in the background like an installed app:

- **A locked screen or another app in front stops the page** on most phones. No positions are taken until the page is shown again. The page asks the browser to keep the screen on (Screen Wake Lock) and tells the driver when that is not possible.
- Some browsers reduce GPS precision to save power.
- When the page is closed, positions in the queue stay on the phone and are sent the next time the trip page is open.

The office therefore sees "GPS signal lost" or "No connection" for such gaps, never an old position as current. Better background tracking needs an installed app; the PWA work of Phase 12 can reduce, not remove, these limits.

## 6. Live updates

Socket.IO carries the updates. A connection needs a valid access token and ends when it expires; the client renews it and connects again.

| Room | Who may join | Receives |
|---|---|---|
| `<database>:fleet` | Users with "Track all buses" | All positions and status changes |
| `<database>:trip:<id>` | The office as above, and the trip's driver. Parents have rooms of their own ([13](13-parent-portal.md#5-live-updates)) | One trip |

Every subscription is checked against the database. When a trip gets another driver, everyone following it has to ask again, so the driver before no longer hears where the bus is. A trip that does not exist and one of somebody else get the same answer. Rooms carry the database, so a session with simulated data never hears about real buses.

The backend learns about changes from **MongoDB change streams**, not from its own requests. So several backend servers can run side by side without another database: each one hears every change and passes it to its own connections. If a stream breaks it is opened again where it stopped; if that is impossible, clients are told to read everything again. Messages sent while a client was disconnected are not repeated, so the client reads its data again after every reconnection.

## 7. Estimated arrival times

The shared baseline that you approved (decision M2), version **1.0.0**, in [`shared/eta-baseline.json`](../shared/eta-baseline.json):

```text
expected speed of a segment = max(1.5 m/s, road distance / road time of the version x factor)
factor                      = 1 / (1 + bufferPercent / 100), so 0.8 for the usual 25 %
arrival at the next point   = position time + remaining road / expected speed
then for each further point: + its planned stop time + its segment / expected speed
```

- The remaining road comes from the place of the bus **along the road shape** of the version, as a share of the segment it is on. Away from the shape (over 200 m), or before the first point, the road network is asked for the way from the bus to the next point.
- A bus standing at a point adds only the unused part of that point's planned stop time.
- Skipped and passed points get no time and no stop.
- Each time is rounded to the nearest second, halves upwards.

At the start of a trip the estimates equal the timetable, to within one second of rounding. Node.js ([`etaBaseline.js`](../backend/src/services/etaBaseline.js)) and Python ([`eta_baseline.py`](../ai-ml/prediction/eta_baseline.py)) both pass the same nine hand-worked cases in [`shared/eta-baseline-vectors.json`](../shared/eta-baseline-vectors.json); a difference fails the tests of both.

### When there is no estimate

| Situation | Shown |
|---|---|
| Position 1 to 5 minutes old | Estimate marked "from an older position" |
| Position over 5 minutes old | No estimate |
| Trip interrupted | No estimate |
| Away from the route and the road network is down | "No estimate possible"; the position still counts |

Every estimate is stored in `etaPredictions` with the time of the position it was made from. It uses only what was known then, so a model of Phase 9 can be compared with the baseline on exactly the same moments without looking into the future. The model will plug in next to the baseline: `method` says which one made an estimate, and the baseline remains the fallback.

## 8. Redis

Redis is an optional, short-lived cache for the latest position and ETA of each trip, enabled with `REDIS_ENABLED=true`. The local Windows installation is **Memurai Developer Edition 8.2.3** (Redis-compatible 8.2.13), extracted from a signed MSI into `.tools/redis/8.2.3`; see [07 Tool review](07-tool-review.md#redis-review). Its Developer licence is for local development and demonstrations only, stops automatically after 10 days and forbids production use.

- MongoDB `latestBusPositions` remains the source of truth. The cache holds the same document for at most 15 seconds under `latest-position:<environment>:<tripId>`, so real and simulated data never share a key.
- Driver GPS writes update MongoDB first and then refresh the cache. Trip status changes and reassignments invalidate the cached copy.
- Office, driver and parent reads use the cached copy when present; on a miss they read MongoDB and fill the cache. If Redis is down or stopped during a trip, the same reads go straight to MongoDB, positions continue to be accepted and stored, and the cache fills again after Redis returns.
- Nothing is kept only in Redis. Positions still reach live listeners through MongoDB change streams.
- Verified on 21 December 2026 with `cache.test.js`, `redis-fallback.test.js` (cached read, Redis made unavailable mid-trip, MongoDB fallback, recovery) and a manual run that stopped the Memurai service during a live test trip and restarted it.

## 9. Keeping and deleting

| Data | Kept | How |
|---|---|---|
| GPS history | 90 days (setting `gpsRetentionDays`) | Each point carries its own expiry date, so a new setting applies to new points without changing an index |
| Estimates | Same as GPS history | Same |
| Location access log | 180 days, as decision M7 proposes | Each entry carries its expiry date |
| Trips, points and reports | Kept | Totals and times stay useful after the positions are gone |

Phase 13 adds deletion on request: positions are stored per trip and bus, not per student, so deleting one child's data does not need to touch shared positions.

## 10. Who may do what

| | Super Admin, Transport Admin | Staff with "trips" | Staff with "track all buses" | Driver | Parent |
|---|---|---|---|---|---|
| See trips and figures | Yes | Yes | Yes | Own trips | No |
| See where buses are, history and playback | Yes | No | Yes | Own trip | Bus of the own child, see [13](13-parent-portal.md) |
| Get ready, start, stops, send positions | No | No | No | Own trip | No |
| Interrupt, report | Yes | Yes | No | Own trip | No |
| End or cancel for the driver, other bus or driver | Yes | Yes | No | No | No |
| Correct a trip that is over | Yes (approval right) | No | No | No | No |
| Who looked at positions | With "audit log" | No | No | No | No |

Looking at the live map, a trip's live position and a trip's history is recorded in `locationAccessLogs`. Positions are never written to the application log.

## 11. Addresses of the API

| Address | Rule | Purpose |
|---|---|---|
| `GET /trips` | Office | Trips of a day |
| `GET /trips/summary` | Office | Figures of a day |
| `GET /driver/trips` | Driver | Today's and recent trips |
| `GET /trips/:id` | Office or own driver | One trip with points, estimates, history, reports |
| `GET /trips/:id/shape` | Office or own driver | Road shape and points |
| `POST /trips/:id/ready`, `/start`, `/resume` | Own driver | Lifecycle |
| `POST /trips/:id/interrupt`, `/complete` | Own driver or office | Lifecycle, the office with a reason |
| `POST /trips/:id/cancel` | `trips.manage` | Cancel with a reason |
| `POST /trips/:id/points/:index/arrive`, `/depart`, `/skip` | Own driver or office | Stops |
| `POST /trips/:id/delay`, `/incidents` | Own driver or office | Reports |
| `PUT /trips/:id/assignment` | `trips.manage` | Another bus or driver for one trip |
| `POST /trips/:id/corrections` | `routes.approve` | Correct a trip that is over |
| `GET /incidents`, `POST /incidents/:id/resolve` | Office, `trips.manage` | Reports |
| `POST /trips/:id/positions` | `own.trips` | Up to 100 positions, each answered |
| `POST /trips/:id/contact` | `own.trips` | The phone is there; state of its GPS |
| `GET /tracking/live` | `tracking.view_all` | Running trips with positions |
| `GET /trips/:id/positions` | Own driver or `tracking.view_all` | History of a trip |
| `GET /tracking/access` | `audit.read` | Who looked at positions |

"Office" means `trips.manage` or `tracking.view_all`. Every address is in the API description at `/api/v1/docs` and is tested against every role.

## 12. Tools

- `node scripts/gps-sender.mjs` drives today's simulated trips like drivers' phones, through the API. Options: `--buses`, `--minutes`, `--late`, `--offline 60-120`, `--complete`.
- `node scripts/gps-load-test.mjs` runs 20 buses against a second backend on the test databases and measures storing, delivery, processor and memory.
- `npm run seed` adds, once per school, the trips of the last two school days and one trip whose driver never completed it.
