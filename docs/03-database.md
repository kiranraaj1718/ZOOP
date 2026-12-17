# 03 Database design

MongoDB 9.0 as a single-node replica set, accessed through Mongoose 9. A single node supports transactions but provides no failover; a real deployment should use three.

## 1. Changes to the proposed collections

The specification lists 29 collections and asks for a review. The result is also 29.

| Change | Reason |
|---|---|
| `staff` merged into `users` | Staff are users with a role and permissions; there is nothing else to store |
| `tripStops` stored inside `trips` | Always read with the trip, and limited to one route's stops |
| `sessions` added | Needed to revoke logins |
| `concerns` added | Parents can submit concerns, but no collection was listed for them |

Waiting-list entries are `seatAllocations` records with status `waiting`. `latestBusPositions` stays separate from `trips` because it changes every 10 seconds.

`gpsHistory` is a normal collection, not a MongoDB time-series collection. Time-series collections do not support the unique index used to prevent duplicates.

## 2. Relationships

```mermaid
erDiagram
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
| `users` | email, passwordHash, role, permissions[], status, notificationPreferences | Unique email |
| `sessions` | userId, refreshTokenHash, environment, expiresAt, revokedAt | userId; automatic expiry |
| `parents` | userId (optional), name, phone, studentIds[] | Unique userId where present; studentIds |
| `drivers` | userId, name, phone, licenceNumber, licenceExpiry, availability | Unique userId; unique licenceNumber; licenceExpiry |
| `students` | studentCode, name, class, section, schoolId, morning{enabled, stopId}, evening{enabled, stopId}, status | Unique schoolId + studentCode; stop IDs; class + section |

### Fleet, places and routes

| Collection | Main fields | Important indexes |
|---|---|---|
| `buses` | registrationNumber, capacity, occupied{morning, evening}, status, defaultDriverId, kmPerLitre, garageLocation, insuranceExpiry, fitnessExpiry | Unique registrationNumber; status; expiry dates |
| `maintenanceRecords` | busId, type, date, odometer, cost, notes, nextDueDate | busId + date |
| `schools` | name, location, timeZone, morningArrival, eveningDeparture, geofenceRadius | Location (2dsphere) |
| `stops` | name, location, geofenceRadius, active | Location (2dsphere) |
| `routes` | name, schoolId, direction, busId, driverId, activeVersionId, status | Unique schoolId + direction + name |
| `routeVersions` | routeId, version, stops[{stopId, order, plannedTime, dwellSeconds, distance, duration}], geometry, totals, source, approvedBy | Unique routeId + version |
| `routeProposals` | status, direction, inputHash, request, proposals[], baselines, solverStatus, reviewedBy | status + createdAt |
| `seatAllocations` | studentId, direction, busId, routeId, stopId, status (active, waiting, ended), reason, priority | Unique studentId + direction while active or waiting; busId + direction + status |

### Trips and tracking

| Collection | Main fields | Important indexes |
|---|---|---|
| `trips` | serviceDate, direction, routeId, routeVersionId, busId, driverId, status, statusHistory[], stops[{plannedArrival, arrivedAt, departedAt, geofenceState}], students[], geometry | Unique driver + date + direction and unique bus + date + direction, both ignoring cancelled trips; status + serviceDate |
| `gpsHistory` | tripId, busId, location, speed, heading, accuracy, deviceTime, receivedAt, quality, expireAt | Unique tripId + deviceTime; automatic expiry |
| `latestBusPositions` | _id = tripId, busId, location, speed, heading, deviceTime, lastContactAt, trackingStatus | busId |
| `transportAttendance` | tripId, studentId, direction, status (expected, boarded, dropped_off, absent), boardedAt, droppedAt, stopId, confirmedBy, corrections[] | Unique tripId + studentId; studentId + date |
| `etaPredictions` | tripId, predictedAt, method, modelVersion, stops[{stopId, predicted, baseline, actual}], expireAt | tripId + predictedAt; automatic expiry |
| `delayEvents` | eventId, tripId, stopId, type, episode, delaySeconds, affectedStudentIds[], inferredCause, confirmedCause, resolvedAt | Unique eventId; tripId + type |
| `incidents` | tripId, type, severity, description, reportedBy, status, resolution | tripId; status |

### Communication, privacy and system

| Collection | Main fields | Important indexes |
|---|---|---|
| `notificationOutbox` | eventId, type, payload, status, attempts, nextAttemptAt, lockedUntil | Unique eventId; status + nextAttemptAt |
| `notifications` | eventId, recipientId, title, body, readAt, deliveries[{channel, status, attempts, error}], expireAt | Unique eventId + recipientId; recipientId + readAt; automatic expiry |
| `concerns` | parentId, studentId, tripId, category, message, status, replies[] | status + createdAt; parentId |
| `deletionRequests` | requesterId, studentId, scope[], status, verifiedBy, decision, purgeReport | status + createdAt |
| `auditLogs` | actorId, action, entity, entityId, changes, requestId | entity + entityId; actorId + createdAt |
| `locationAccessLogs` | userId, tripId, studentId, startedAt, endedAt, channel, expireAt | userId + startedAt; automatic expiry |
| `simulationRuns` | seed, scenario, speed, status, busCount, startedBy, counters, datasetPath | status |
| `modelVersions` | version, artifactPath, sha256, datasetHash, trainedOn, metrics, featureImportance, status | Unique version; status |
| `systemSettings` | key, value, updatedBy | Unique key |

## 4. Rules enforced by the database

Those marked "tested" were run against MongoDB 9.0.8 on this computer.

| Rule | Mechanism | Tested |
|---|---|---|
| Occupied seats never exceed capacity | Collection validator on `buses` | Yes |
| Simultaneous allocations cannot oversell | Conditional update inside a transaction | Yes |
| One trip per driver per day and direction, ignoring cancelled trips | Partial unique index on `trips` | Yes |
| Same rule for buses | Partial unique index on `trips` | Same mechanism |
| Late GPS cannot replace a newer position | Update only where the stored time is older | Yes |
| One GPS record per trip and device time | Unique index | In Phase 5 |
| One notification per event and recipient | Unique index | In Phase 5 |

## 5. Retention and expected size

| Data | Default | After that |
|---|---|---|
| GPS history, ETA predictions | 90 days | Deleted automatically; trip totals are kept |
| Notifications, location access logs | 180 days | Deleted automatically |
| Audit logs | 1 year | Deleted by a scheduled job |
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
