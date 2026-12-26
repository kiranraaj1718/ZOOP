# Atlas migration preflight (21 December 2026)

Read-only analysis of the local project databases before any Atlas transfer. Nothing in `bell` or `bell_sim` was changed or deleted, and no data was sent to Atlas.

## 1. Local databases

Source: local MongoDB replica set `bell-rs` on `127.0.0.1:27018`, snapshot at 12:58 UTC on 21 December 2026. Sizes are data plus indexes (uncompressed BSON) as reported by `dbStats`.

| Database | Collections | Documents (exact) | Indexes | Data + indexes |
|---|---:|---:|---:|---:|
| `bell` (real data) | 33 | 210 | 140 | 0.92 MB |
| `bell_sim` (simulation) | 33 | 104,094 | 140 | 68.14 MB |
| **Total** | | **104,304** | **280** | **69.06 MB** |

The 512 MB Atlas Free tier limit is comfortably above this plan. The platform defines 32 model collections; both local databases also contain the empty leftover collection `notificationOutbox` (not used by the application), making 33 collections each.

| Collection | `bell` docs | `bell_sim` docs | Indexes each |
|---|---:|---:|---:|
| `attendance` | 0 | 6 | 4 |
| `auditLogs` | 205 | 43,934 | 6 |
| `buses` | 0 | 40 | 8 |
| `concerns` | 0 | 0 | 5 |
| `deletionRequests` | 0 | 9 | 4 |
| `drivers` | 0 | 56 | 4 |
| `etaPredictions` | 0 | 2,779 | 3 |
| `gpsHistory` | 0 | 31,445 | 5 |
| `importHistory` | 0 | 0 | 3 |
| `latestBusPositions` | 0 | 24 | 3 |
| `locationAccessLogs` | 0 | 2,318 | 5 |
| `maintenanceRecords` | 0 | 16 | 4 |
| `modelVersions` | 0 | 3 | 3 |
| `notificationOutbox` | 0 | 0 | 3 |
| `notifications` | 0 | 476 | 6 |
| `optimisationRuns` | 0 | 8 | 3 |
| `parents` | 0 | 2,649 | 3 |
| `rateLimits` | 0 | 94 | 2 |
| `roles` | 5 | 5 | 3 |
| `routes` | 0 | 64 | 7 |
| `routeVersions` | 0 | 76 | 4 |
| `schools` | 0 | 2 | 3 |
| `seatAllocations` | 0 | 2,759 | 6 |
| `sessions` | 0 | 11,952 | 3 |
| `simulationRuns` | 0 | 4 | 3 |
| `staff` | 0 | 14 | 3 |
| `stops` | 0 | 324 | 4 |
| `students` | 0 | 2,000 | 8 |
| `systemSettings` | 0 | 3 | 2 |
| `tripIncidents` | 0 | 12 | 3 |
| `trips` | 0 | 256 | 9 |
| `users` | 0 | 2,719 | 5 |
| `waitingList` | 0 | 47 | 3 |

## 2. Checks for conflicts

- **Duplicate records:** no conflicts found against any unique index (including partial unique indexes) in either database.
- **References:** `bell` has no orphan references. `bell_sim` already has 28 `trips.driverId` values, 6 `attendance.tripId` values, 6 `attendance.studentId` values and 27 `notifications.userId` values that point at missing records. These are existing data and are preserved; the transfer compares orphan counts on both sides and requires them to match.
- **Skipped by the transfer:** `sessions` (11,952 in `bell_sim`) and `rateLimits` (94 in `bell_sim`) are not copied, so people log in again. All other collections are copied, including the empty `notificationOutbox` collection.
- **Planned copy:** 210 documents for `bell` and 92,048 documents for `bell_sim` (104,258 in total), plus 32 model collections, validators and indexes. The dry-run plan prints MongoDB's estimated `dbStats` counts (209 and 103,199 here) and sizes rounded to 0.1 MB (0.9 MB, 68.2 MB, total 69.1 MB); the exact counts above come from per-collection `countDocuments`.

## 3. Dry run and rehearsal

- **Real Atlas dry run:** blocked. `MONGODB_ATLAS_URI` is empty in `.env`, so `node scripts/transfer-to-atlas.mjs` stops with `MONGODB_ATLAS_URI is empty in .env.` (exit 1). No Atlas connection was attempted.
- **Local rehearsal:** the same script was run against a temporary empty MongoDB 9 server on `127.0.0.1:27019` (not the local project databases, and not Atlas). The dry run reported both databases empty and changed nothing. The apply rehearsal copied all collections, including the empty `notificationOutbox`, and reported **all counts, `_id` hashes and 21 relations match**; the temporary server and its folder were then removed. This verified the script's copy and comparison logic without touching Atlas or local data.
- **Fix from the rehearsal:** the transfer now creates an empty target collection that is not one of the models, so the leftover empty `notificationOutbox` does not cause a false difference at the final comparison.

## 4. Still to check on the real Atlas cluster

These require credentials and cannot be checked locally:

1. `npm run check-atlas` — connection, TLS, replica set, committed and rolled-back transactions, change stream, existing Atlas data and size.
2. `node scripts/transfer-to-atlas.mjs` (dry run) — whether Atlas already has records in `bell` or `bell_sim`; the script refuses to copy into a database that is not empty.
3. Confirm Atlas data has no conflicts before any copy. The copy itself waits for explicit approval.
