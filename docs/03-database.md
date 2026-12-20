# 03 Database design

MongoDB 9.0 as a single-node replica set, accessed through Mongoose 9. A single node supports transactions but provides no failover; a real deployment should use three.

## 1. Changes to the proposed collections

The specification lists 29 collections and asks for a review. The result was also 29. Phase 2 added `staff`, `roles` and `rateLimits`, which makes 32. Phase 3 added `importHistory`, which makes 33. Phase 4 added `waitingList`, which makes 34.

| Change | Reason |
|---|---|
| `staff` kept as its own collection | The plan merged it into `users`. The Phase 2 approval asks for staff profiles, which hold the employee code and job title |
| `roles` added | Roles and their permissions can be changed without new code |
| `importHistory` added | Keeps the result of each student import, and lets an interrupted one continue |
| `rateLimits` added | Counts login attempts, so a restart does not reset them |
| `tripStops` stored inside `trips` | Always read with the trip, and limited to one route's stops |
| `sessions` added | Needed to revoke logins |
| `concerns` added | Parents can submit concerns, but no collection was listed for them |

Waiting-list entries have their own collection since Phase 4, as the approval asks: they have an order, a priority and an end of their own. `latestBusPositions` stays separate from `trips` because it changes every 10 seconds.

`gpsHistory` is a normal collection, not a MongoDB time-series collection. Time-series collections do not support the unique index used to prevent duplicates.

Since Phase 5 one driver or bus may have several trips a day (Phase 4 allows second trips), so the planned rule "one trip per driver per day and direction" became "one **running** trip per driver and per bus", plus one trip per route and day. Incidents are in `tripIncidents`, as the Phase 5 approval names them. Details: [12 Trips and tracking](12-trips-and-tracking.md).

## 2. Relationships

```mermaid
erDiagram
  roles ||--o{ users : "has"
  users ||--o| staff : "has profile"
  users ||--o| drivers : "has profile"
  users ||--o| parents : "has profile"
  users ||--o{ sessions : "logs in"
  parents }o--o{ students : "guardian of"
  schools ||--o{ students : "enrols"
  schools ||--o{ routes : "served by"
  stops ||--o{ students : "pickup or drop-off"
  buses ||--o{ maintenanceRecords : "serviced"
  routes ||--o{ routeVersions : "versions"
  routeProposals ||--o{ routeVersions : "approved as"
  students ||--o{ seatAllocations : "morning, evening"
  buses ||--o{ seatAllocations : "seats"
  routes ||--o{ seatAllocations : "serves"
  routeVersions ||--o{ trips : "copied into"
  buses ||--o{ trips : "runs"
  drivers ||--o{ trips : "drives"
  trips ||--o{ gpsHistory : "records"
  trips ||--o| latestBusPositions : "current"
  trips ||--o{ transportAttendance : "records"
  trips ||--o{ etaPredictions : "predicts"
  trips ||--o{ delayEvents : "raises"
  trips ||--o{ incidents : "reports"
  notificationOutbox ||--o{ notifications : "produces"
  users ||--o{ notifications : "receives"
```

## 3. Collections

Every record has `createdAt` and `updatedAt`. Records that people edit also have a version number, so two people cannot silently overwrite each other.

### People and access

| Collection | Main fields | Important indexes |
|---|---|---|
| `roles` | key, name, description, portal, system, permissions[], grantable[] | Unique key; unique name |
| `users` | email, name, phone, role, grants[], status (invited, active, inactive), passwordHash, link{hash, purpose, expiresAt}, lastLoginAt | Unique email; role + status + name; name; unique link hash where present |
| `sessions` | userId, tokenHash, previousHash, device, expiresAt, absoluteExpiresAt, revokedAt, revokedReason | userId + revokedAt; automatic deletion 7 days after the end |
| `parents` | userId, children[{studentId, relationship}], secondaryContact{name, phone}, notifyBy[] | Unique userId; children.studentId |
| `drivers` | userId, licenceNumber, licenceExpiry, licenceCategory, experienceYears, employment, availability, emergencyContact{name, phone}, notes | Unique userId; unique licenceNumber; licenceExpiry |
| `staff` | userId, employeeCode, jobTitle | Unique userId; unique employeeCode |
| `rateLimits` | _id (hash of account or address), count, expireAt | Automatic deletion |
| `students` | studentCode, admissionNumber, name, class, section, schoolId, morning{enabled, stopId}, evening{enabled, stopId}, assistance, notes, status | Unique studentCode; unique schoolId + admissionNumber; stop IDs; status + class + section; name |

### Fleet, places and routes

| Collection | Main fields | Important indexes |
|---|---|---|
| `buses` | code, name, registrationNumber, schoolId, manufacturer, model, year, capacity, vehicleType, fuelType, kmPerUnit, state, driverId, insuranceExpiry, fitnessExpiry, registrationExpiry, notes, occupied{morning, evening} | Unique code; unique registrationNumber; unique driverId where present; state + name; each expiry date |
| `maintenanceRecords` | busId, type, description, startDate, expectedEnd, completedOn, status, cost | busId + startDate; status + startDate; unique busId while in progress |
| `schools` | code, name, address, city, phone, email, location, timeZone, openingTime, closingTime, morningArrival, eveningDeparture, operatingDays[], holidays[{date, name}], classes[], sections[], status | Unique code; location (2dsphere) |
| `stops` | code, name, address, city, schoolId, location, morning, evening, geofenceRadius, status, notes | Unique code; location (2dsphere); schoolId + status + name |
| `importHistory` | fileHash, fileSize, schoolId, createdBy, status, counts, problems[], rows (until finished), nextRow, lockedUntil, expireAt | createdAt; automatic deletion of unconfirmed files after a day |
| `routes` | code, name, schoolId, city, direction, status (draft, published, inactive, archived), lastNumber, periods[{versionId, number, from, to, busId, driverId, start, end, days[], stopIds[]}] | Unique code; unique schoolId + direction + name while not archived; status + schoolId + direction; bus, driver and locations of the periods |
| `routeVersions` | routeId, number, status (draft, published), basedOn, reason, busId, driverId, stops[{stopId, code, name, location, dwellSeconds}], schoolTime, bufferPercent, operatingDays[], effectiveFrom, effectiveTo, calculation{legs[], distance, times, arrivals[], geometry, inputHash}, createdBy, publishedBy, publishedAt, approved{students, capacity} | Unique routeId + number; unique routeId while draft; publishedAt |
| `optimisationRuns` (Phase 8, replaces the planned `routeProposals`) | schoolId, city, direction, status (running, completed, failed, interrupted), phase, active, settings{vehicleIds, studentIds, maxRouteMinutes, keepStopTogether, allowUnallocated, timeLimitSeconds, alternatives}, request (the exact request sent to Python, IDs and numbers only; schema 1.2 since Phase 8.1), inputFingerprint, vehicles[], result{status, proposals[] with checks and publishing{ok, limitMinutes, largestDifferenceSeconds, routes[]{vehicleId, totalSeconds, distanceMeters, over, differenceSeconds, differenceMeters, drawn}, problems} (Phase 8.1), baseline, current, comparison, fuelLitres, shapes, explanations}, timings, error{code, message}, decision{status (none, pending, approved, rejected, stale), reason, byId, byName, at, rank, effectiveFrom, published}, startedById, startedByName, endedAt | schoolId + direction + createdAt; unique city while active (one optimisation at a time) |
| `seatAllocations` | studentId, schoolId, direction, routeId, stopId, startDate, endDate, status (active, cancelled), open, suspension{from, to, reason}, source, events[] | Unique studentId + direction while open; studentId + startDate; routeId + status + startDate; schoolId + direction + status; stopId + status |
| `waitingList` | studentId, schoolId, direction, stopId, preferredRouteId, requestedAt, priority, priorityReason, reason, expiresOn, status, allocationId, events[] | Unique studentId + direction while waiting; status + schoolId + direction + priority + requestedAt |

### Trips and tracking

| Collection | Main fields | Important indexes |
|---|---|---|
| `trips` | serviceDate, schoolId, city, timeZone, direction, routeId, routeCode, routeName, versionId, versionNumber, busId, driverId, reassigned, status, active, bufferPercent, plannedStart, plannedEnd, actualStart, actualEnd, points[{kind, stopId, name, location, dwellSeconds, geofenceRadius, segmentMeters, segmentSeconds, plannedArrival, students, state, arrivedAt, departedAt, source, note}], studentIds[], reportedDelay, reason, warnings[], history[], corrections[] | Unique routeId + serviceDate; unique busId while active; unique driverId while active; serviceDate + status; driverId, busId, schoolId and studentIds with serviceDate |
| `gpsHistory` | tripId, eventId, busId, location, accuracy, speed, heading, recordedAt, receivedAt, quality (live, late, inaccurate, after_end), expireAt | Unique tripId + eventId; tripId + recordedAt; location (2dsphere); automatic expiry |
| `latestBusPositions` | _id = tripId, busId, driverId, schoolId, location, accuracy, speed, heading, recordedAt, receivedAt, progress{meters, offRoute}, eta{method, baselineVersion, basedOn, quality, next, points[]}, lastContactAt, gpsState, inside, suspects[], counts | busId; schoolId |
| `transportAttendance` | tripId, studentId, direction, status (expected, boarded, dropped_off, absent), boardedAt, droppedAt, stopId, confirmedBy, corrections[] | Unique tripId + studentId; studentId + date |
| `etaPredictions` | tripId, madeAt, basedOn, method, baselineVersion, quality, progressMeters, points[{index, planned, estimated}], expireAt | tripId + basedOn; automatic expiry |
| `delayEvents` | eventId, tripId, stopId, type, episode, delaySeconds, affectedStudentIds[], inferredCause, confirmedCause, resolvedAt | Unique eventId; tripId + type |
| `tripIncidents` | tripId, schoolId, busId, driverId, type, description, delayMinutes, reportedAt, reportedBy, status, resolution, resolvedAt, resolvedBy | tripId + reportedAt; status + reportedAt |

### Communication, privacy and system

| Collection | Main fields | Important indexes |
|---|---|---|
| `notificationOutbox` | eventId, type, payload, status, attempts, nextAttemptAt, lockedUntil | Unique eventId; status + nextAttemptAt |
| `notifications` | eventId, recipientId, title, body, readAt, deliveries[{channel, status, attempts, error}], expireAt | Unique eventId + recipientId; recipientId + readAt; automatic expiry |
| `concerns` | parentId, studentId, tripId, category, message, status, replies[] | status + createdAt; parentId |
| `deletionRequests` | requesterId, studentId, scope[], status, verifiedBy, decision, purgeReport | status + createdAt |
| `auditLogs` | at, action, outcome, actorId, actorName, targetType, targetId, targetName, changes, reason, network, requestId, expireAt | at; actorId + at; targetId + at; action + at; automatic deletion |
| `locationAccessLogs` | userId, userName, role, channel (live, trip, history, parent), tripId, studentId, method, outcome, reason, startedAt, endedAt, expireAt | userId + startedAt; tripId + startedAt; studentId + startedAt; automatic expiry |
| `simulationRuns` | type (live, dataset), status, active, config{direction, buses, speed, seed, scenario, weather, cities, days, firstDate}, clock, tripIds[], counters, events[] (last 300), dataset{name, path, hash, counts, coverage, validation, split, files}, startedBy, endedAt, error | type + createdAt; unique type while active (one live run) |
| `modelVersions` | version, artifactPath, sha256, datasetHash, trainedOn, metrics, featureImportance, status | Unique version; status |
| `systemSettings` | key, value, updatedBy | Unique key |

## 4. Rules enforced by the database

Those marked "tested" were run against MongoDB 9.0.8 on this computer.

| Rule | Mechanism | Tested |
|---|---|---|
| Occupied seats never exceed capacity | Collection validator on `buses` | Yes |
| Simultaneous allocations cannot oversell | Conditional update inside a transaction | Yes |
| One driver has at most one bus | Partial unique index on `buses` | Yes |
| A bus is in the workshop only once at a time | Partial unique index on `maintenanceRecords` | Yes |
| A location cannot be switched off while a student is being assigned to it | Both transactions change the same record, so one of them has to repeat | Yes |
| One open seat for each student and direction | Partial unique index on `seatAllocations` | Yes |
| A seat cannot end before it starts | Collection validator on `seatAllocations` | Yes |
| One draft for each route | Partial unique index on `routeVersions` | Yes |
| One open request for each student and direction | Partial unique index on `waitingList` | Yes |
| One trip per route and day | Unique index on `trips` | Yes |
| One optimisation at a time, and a proposal decided once | Partial unique index on `optimisationRuns` where `active`; decision changed only where it is still `pending`, inside the transaction | Yes, also for simultaneous approvals |
| One running trip per bus, and one per driver | Partial unique indexes on `trips` where `active` is true | Yes, also for simultaneous starts |
| Late GPS cannot replace a newer position | Update only where the stored time is older | Yes, also for simultaneous requests |
| One GPS record per trip and point ID | Unique index | Yes |
| One notification per event and recipient | Unique index | In Phase 10 |

## 5. Retention and expected size

| Data | Default | After that |
|---|---|---|
| GPS history, ETA predictions, location access logs | 90 days (setting `gpsRetentionDays`) | Deleted automatically; trips and their times are kept |
| Notifications | 180 days | Deleted automatically |
| Audit logs | 1 year | Deleted automatically |
| Trips and attendance | Until an administrator removes them | – |

Twenty buses running two one-hour trips a day produce about 14,400 GPS records a day, or roughly 1 million over 90 days including weekends off. That is comfortably within range for a single MongoDB server.

## 6. Deleting a student's data

| Data | Action |
|---|---|
| Student record, attendance, allocations, concerns, related notifications | Deleted; the seat is released |
| Guardian account | Deleted only if no other child is linked |
| Trip student lists, delay events | The student's ID is removed |
| Shared bus GPS history | Kept; it belongs to the trip, not the student |
| Audit and location access logs | Kept until their normal expiry, with the student's ID replaced by a random value |
| Redis and open tracking sessions | Cleared immediately |
| Backups | Not edited. Completed deletions are listed separately and applied again after any restore |

A verification step then searches every collection for the student's ID and saves the result in the completion record. A database is never changed by a migration script without approval.
