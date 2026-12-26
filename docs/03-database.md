# 03 Database design

MongoDB 9.0 as a single-node replica set, accessed through Mongoose 9. A single node supports transactions but provides no failover; a real deployment should use three.

## 1. Changes to the proposed collections

The specification lists 29 collections and asks for a review. The result was also 29. Phase 2 added `staff`, `roles` and `rateLimits`, which makes 32. Phase 3 added `importHistory`, which makes 33. Phase 4 added `waitingList`, which makes 34.

**What exists in the code (checked against `backend/src/models/index.js`): 32 model collections.** The diagram and tables below reflect the current implementation (including `student` portal accounts via `students.userId`, multi-city `city` scoping, widened `GpsPoint.eventId`, and `importHistory` 24 h TTL on interrupted imports). Planned collections that were merged or not built:

| Planned | What was built | Why |
|---|---|---|
| `routeProposals` | `optimisationRuns` (Phase 8) | A proposal is one result of one optimisation run |
| `notificationOutbox` | merged into `notifications`, field `delivery` (Phase 10) | One document per event and person is both the outbox and the history; the unique `_id` makes repeats impossible |
| `transportAttendance` | `attendance` (Phase 11) | Renamed; boarding, drop-off and absence are separate confirmed marks |
| `delayEvents` | `latestBusPositions.delays` and notifications of kind `delayed`/`delay_recovered` (Phase 10) | The open delay of each point and its episode are stored with the position they were judged from, so a late request cannot repeat or reopen one |
| `concerns` | `concerns` (built after Phase 15, 21 December 2026) | A parent's concern about an own child with the replies of the office in `messages` |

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
  roles ||--o{ users : "role of"
  users ||--o| students : "has portal login (userId)"
  users ||--o| staff : "has profile"
  users ||--o| drivers : "has profile"
  users ||--o| parents : "has profile"
  users ||--o{ sessions : "logs in"
  parents }o--o{ students : "children[]"
  schools ||--o{ students : "enrols"
  schools ||--o{ stops : "serves"
  schools ||--o{ buses : "owns"
  schools ||--o{ routes : "served by"
  schools ||--o{ importHistory : "imports"
  stops ||--o{ students : "morning, evening stop"
  buses ||--o{ maintenanceRecords : "serviced"
  routes ||--o{ routeVersions : "versions"
  routes ||--o{ seatAllocations : "serves"
  students ||--o{ seatAllocations : "morning, evening"
  students ||--o{ waitingList : "waits"
  schools ||--o{ optimisationRuns : "optimised"
  optimisationRuns ||--o{ routeVersions : "approved as"
  routeVersions ||--o{ trips : "copied into"
  buses ||--o{ trips : "runs"
  drivers ||--o{ trips : "drives"
  trips }o--o{ students : "studentIds[]"
  trips ||--o{ gpsHistory : "records"
  trips ||--o| latestBusPositions : "current (_id = trip)"
  trips ||--o{ etaPredictions : "predicts"
  trips ||--o{ tripIncidents : "reports"
  trips ||--o{ attendance : "records"
  students ||--o{ attendance : "boarded, dropped off, absent"
  users ||--o{ notifications : "receives"
  trips |o--o{ notifications : "about"
  students }o--o{ notifications : "studentIds[]"
  students ||--o{ deletionRequests : "subject of"
  parents ||--o{ deletionRequests : "requestedBy"
  students ||--o{ concerns : "about"
  users ||--o{ concerns : "raised by (parentUserId)"
  schools ||--o{ concerns : "of"
  users ||--o{ locationAccessLogs : "looked at"
  users ||--o{ auditLogs : "acted"
  modelVersions ||--o{ etaPredictions : "modelVersion"
  simulationRuns ||--o{ trips : "tripIds[]"
```

Not drawn: `rateLimits` and `systemSettings`, which have no relations.

## 3. Collections

Every record has `createdAt` and `updatedAt`. Records that people edit also have a version number, so two people cannot silently overwrite each other.

### People and access

| Collection | Main fields | Important indexes |
|---|---|---|
| `roles` | key, name, description, portal, system, permissions[], grantable[] | Unique key; unique name |
| `users` | email, name, phone, role, grants[], status (invited, active, inactive), passwordHash, link{hash, purpose, expiresAt}, lastLoginAt | Unique email; role + status + name; name; unique link hash where present |
| `sessions` | userId, role (from 24 December 2026), tokenHash, previousHash, device, network (/24), lastUsedAt, expiresAt, absoluteExpiresAt, revokedAt, revokedReason, revokedByName | userId + revokedAt; revokedAt + expiresAt + lastUsedAt (open sessions); revokedAt + lastUsedAt (ended and expired sessions); automatic deletion 90 days after the session's latest possible end (`SESSION_HISTORY_DAYS`; until 24 December 2026 it was 7 days, and the existing index is changed in place without deleting anything) |
| `parents` | userId, children[{studentId, relationship}], secondaryContact{name, phone}, notifyBy[] | Unique userId; children.studentId |
| `drivers` | userId, licenceNumber, licenceExpiry, licenceCategory, experienceYears, employment, availability, emergencyContact{name, phone}, notes | Unique userId; unique licenceNumber; licenceExpiry |
| `staff` | userId, employeeCode, jobTitle | Unique userId; unique employeeCode |
| `rateLimits` | _id (hash of account or address), count, expireAt | Automatic deletion |
| `students` | studentCode, admissionNumber, name, class, section, schoolId, userId (optional student portal login), morning{enabled, stopId}, evening{enabled, stopId}, assistance, notes, status | Unique studentCode; unique partial userId; unique schoolId + admissionNumber; stop IDs; status + class + section; name |

### Fleet, places and routes

| Collection | Main fields | Important indexes |
|---|---|---|
| `buses` | code, name, registrationNumber, schoolId, manufacturer, model, year, capacity, vehicleType, fuelType, kmPerUnit, state, driverId, insuranceExpiry, fitnessExpiry, registrationExpiry, notes, occupied{morning, evening} | Unique code; unique registrationNumber; unique driverId where present; state + name; each expiry date |
| `maintenanceRecords` | busId, type, description, startDate, expectedEnd, completedOn, status, cost | busId + startDate; status + startDate; unique busId while in progress |
| `schools` | code, name, address, city, phone, transportPhone (optional, shown to families), email, location, timeZone, openingTime, closingTime, morningArrival, eveningDeparture, operatingDays[], holidays[{date, name}], classes[], sections[], status | Unique code; location (2dsphere) |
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
| `trips` | serviceDate, schoolId, city, timeZone, direction, routeId, routeCode, routeName, versionId, versionNumber, busId, driverId, reassigned, status, active, bufferPercent, plannedStart, plannedEnd, actualStart, actualEnd, points[{kind, stopId, name, location, dwellSeconds, geofenceRadius, segmentMeters, segmentSeconds, plannedArrival, students, state, arrivedAt, departedAt, source, note}], studentIds[], trackingEndedFor[] (Phase 11: children dropped off, whose parents no longer see the bus), reportedDelay, reason, warnings[], history[], corrections[] | Unique routeId + serviceDate; unique busId while active; unique driverId while active; serviceDate + status; driverId, busId, schoolId and studentIds with serviceDate |
| `gpsHistory` | tripId, eventId (max 68 chars for jump-recovery suffixes), busId, location, accuracy, speed, heading, recordedAt, receivedAt, quality (live, late, inaccurate, after_end), expireAt | Unique tripId + eventId; tripId + recordedAt; location (2dsphere); automatic expiry |
| `latestBusPositions` | _id = tripId, busId, driverId, schoolId, location, accuracy, speed, heading, recordedAt, receivedAt, progress{meters, offRoute}, eta{method, baselineVersion, modelVersion, basedOn, quality, next, points[]}, delays[{index, episode, delayed, seconds}] (Phase 10), approached[] (Phase 10), lastContactAt, gpsState, inside, suspects[], counts | busId; schoolId |
| `attendance` (Phase 11) | tripId, studentId, schoolId, serviceDate, direction, boarded{at, byId, byName, source}, droppedOff{…}, absent{…} | Unique tripId + studentId; studentId + serviceDate; schoolId + serviceDate |
| `etaPredictions` | tripId, madeAt, basedOn, method, baselineVersion, quality, progressMeters, points[{index, planned, estimated}], expireAt | tripId + basedOn; automatic expiry |
| `tripIncidents` | tripId, schoolId, busId, driverId, type, description, delayMinutes, reportedAt, reportedBy, status, resolution, resolvedAt, resolvedBy | tripId + reportedAt; status + reportedAt |

### Communication, privacy and system

| Collection | Main fields | Important indexes |
|---|---|---|
| `notifications` (Phase 10, also the outbox) | _id = "eventId:userId", eventId, userId, kind, title, text, tripId, studentIds[], occurredAt, readAt, delivery{state (pending, delivered, not_connected), attempts, nextAttemptAt, deliveredAt, lastError}, expireAt | Unique _id (one per event and person); userId + occurredAt; userId + readAt; delivery.state + delivery.nextAttemptAt; studentIds; automatic expiry |
| `deletionRequests` (Phase 13) | studentId, schoolId, requestedBy, reason, status (pending, rejected, completed, failed), studentLabel (cleared after deletion), decidedBy, decidedByName, decidedAt, decisionNote, removed{counts}, kept{counts}, verification{at, passed, remaining} | Unique studentId while pending; status + createdAt; requestedBy + createdAt |
| `concerns` (after Phase 15) | parentUserId, parentName, studentId, schoolId, category (delay, safety, driver, route, stop, attendance, other), subject, status (open, in_progress, resolved), messages[{at, byId, byName, side (parent, office), text}], resolvedAt, resolvedByName, createdAt, updatedAt | status + updatedAt; parentUserId + updatedAt; studentId; schoolId + status |
| `auditLogs` | at, action, outcome, actorId, actorName, actorRole, city, targetType, targetId, targetName, changes, reason, network, device (browser and system, from 24 December 2026), requestId, expireAt | at; actorId + at; targetId + at; action + at; actorRole + at; each entry is deleted at its own `expireAt`, set when it is written from `AUDIT_RETENTION_DAYS` (default 90 since 24 December 2026, earlier 365) |
| `absenceNotices` (24 December 2026) | studentId, schoolId, serviceDate, directions[] (morning, evening), reason (only the office sees it), reportedBy, reportedByName, cancelledAt, expireAt (service date + 90 days), createdAt, updatedAt | Unique studentId + serviceDate; schoolId + serviceDate; automatic expiry. A notice is not attendance: the driver confirms it as an `absent` mark with source `parent_notice` |
| `locationAccessLogs` | userId, userName, role, channel (live, trip, history, parent), tripId, studentId, method, outcome, reason, startedAt, endedAt, expireAt | userId + startedAt; tripId + startedAt; studentId + startedAt; automatic expiry |
| `simulationRuns` | type (live, dataset), status, active, config{direction, buses, speed, seed, scenario, weather, cities, days, firstDate}, clock, tripIds[], counters, events[] (last 300), dataset{name, path, hash, counts, coverage, validation, split, files}, startedBy, endedAt, error | type + createdAt; unique type while active (one live run) |
| `modelVersions` (Phase 9) | version, kind, status, simulated, datasetHash, trainedAt, criterionMet, metadata (metrics, features, artefact hash), activatedAt, activatedById, activatedByName, retiredAt | Unique version; one active model per kind |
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
| One notification per event and recipient | `_id` = event + recipient, written with an upsert that only inserts | Yes, also for simultaneous requests (Phase 10) |
| One attendance record per student and trip | Unique index on `attendance` | Yes (Phase 11) |
| One open deletion request per student | Partial unique index on `deletionRequests` | Yes (Phase 13) |
| A delay is reported once per episode | Delay state written in the same conditional update as the newer position | Yes (Phase 10) |

## 5. Retention and expected size

| Data | Default | After that |
|---|---|---|
| GPS history, ETA predictions | 30 days for new records (setting `gpsRetentionDays`; 90 before 24 December 2026) | Deleted automatically; trips and their times are kept |
| Location access logs | 180 days | Deleted automatically |
| Notifications | 90 days | Deleted automatically |
| Audit logs | 90 days for new entries (`AUDIT_RETENTION_DAYS`; 365 before 24 December 2026) | Deleted automatically |
| Ended and expired sessions | 90 days after the session's latest possible end | Deleted automatically |
| Parent absence notices | 90 days after the day they are for | Deleted automatically |

Every expiry is fixed when a record is written, so changing a retention setting never shortens the life of records already stored: they leave at their own date. `npm run storage-report` (read-only) shows each collection's size, indexes, daily growth, retention and expiry range, and projects the databases against the Atlas Free tier's 512 MB.
| Trips and attendance | Until an administrator removes them | – |

Twenty buses running two one-hour trips a day produce about 14,400 GPS records a day, or roughly 1 million over 90 days including weekends off. That is comfortably within range for a single MongoDB server.

## 6. Deleting a student's data (as built in Phase 13)

A parent asks; an administrator with `privacy.decide` approves or rejects with a reason. On approval, one transaction:

| Data | Action |
|---|---|
| Student record, linked student-portal `User`/`Session`/direct notifications, seats, waiting-list entries, attendance, concerns | Deleted (purges student portal logins and anonymises `concern_answered` / `deletion_decided` PII) |
| Notifications only about this child | Deleted; those also about another child lose only this child's ID |
| Parent links (`parents.children`) | This child removed; the guardian account stays (it may have other children and is the requester) |
| Trip student lists and `trackingEndedFor` | This child's ID removed |
| Unconfirmed import rows with the child's code or admission number | Removed |
| Location access logs | Kept, with the link to the child and names anonymised |
| Audit logs | Kept; target name and `changes.students` entries naming the child are cleared/anonymised |
| Shared bus GPS history, positions and other children on the same trips | Kept and counted in the completion record (`kept`) |

After the commit a verification searches the collections above for the child's ID and stores the result in `verification`; if anything is left the request becomes `failed` (with a failed-deletion notification title, never `"completed"`). Backups are not edited. Redis holds only short-lived copies of latest positions and ETA (no student names or links), so there is nothing child-specific to clear there. A database is never changed by a migration script without approval.
