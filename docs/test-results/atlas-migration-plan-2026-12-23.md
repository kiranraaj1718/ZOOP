# MongoDB Atlas migration plan and preflight (23 December 2026)

Status: **executed on 23 December 2026 after approval.** The older Atlas copy was backed up and replaced; the app uses Atlas (`MONGODB_TARGET=atlas`). Execution record and results: [final report](../final-report.md#atlas-migration-record-23-december-2026-approved). The sections below are the plan as prepared.

## 1. Current database connection

| Item | Value |
|---|---|
| `MONGODB_TARGET` | `local` |
| Backend database | local replica set `bell-rs` on `127.0.0.1:27018` (health: `database up, transactions: true`) |
| `MONGODB_ATLAS_URI` | set in `.env` (gitignored; not in Git history or any other file, checked 23 December) |
| Atlas host | `bell.vjnyjwy.mongodb.net` (SRV resolves to replica set `atlas-6lusae-shard-0`, three nodes) |

## 2. Local source databases (read-only inventory, 23 December 2026, 11:16 IST)

| Database | Collections | Documents | Indexes | Data | Storage | Index size |
|---|---:|---:|---:|---:|---:|---:|
| `bell` (real data) | 33 | 269 | 146 | 0.05 MB | 0.28 MB | 1.09 MB |
| `bell_sim` (simulation) | 34 | 121,189 (estimated) | 149 | 45.88 MB | 24.80 MB | 36.54 MB |

Data plus indexes, both databases: **about 84 MB** of the Free tier's 512 MB.

`bell` documents: `auditLogs` 262, `roles` 6, `systemSettings` 1; all other collections empty (there is no user in the live database yet; `npm run create-admin` creates the first one).

`bell_sim` documents (count / indexes): attendance 16/4, auditLogs 58,181/10, buses 125/8, concerns 3/5, deletionRequests 14/4, drivers 145/4, etaPredictions 1,078/3, externalDataCache 4/3, gpsHistory 30,618/5, importHistory 5/3, latestBusPositions 54/3, locationAccessLogs 2,898/5, maintenanceRecords 19/4, modelVersions 3/3, notificationOutbox 0/3, notifications 1,319/6, optimisationRuns 2/3, parents 2,687/3, rateLimits 0/2, roles 6/3, routeVersions 147/4, routes 135/7, schools 64/3, seatAllocations 2,710/6, sessions 14,102/3, simulationRuns 5/3, staff 14/3, stops 482/4, students 2,030/9, systemSettings 3/2, tripIncidents 16/3, trips 422/9, users 3,846/6, waitingList 36/3.

Both databases hold Coimbatore and Chennai records; nothing is filtered out, so other cities' data is preserved.

## 3. Verified backup

`npm run backup` → `.data/backups/2026-12-23T05-46-59-344Z` (`bell` 270 documents, `bell_sim` 120,715 documents by exact count, 8.8 MB compressed).
`npm run restore-check` restored it into scratch databases: **33 and 34 collections, all counts, `_id` checksums and index names match**; the scratch databases were removed. (The restore check first failed to find the backup: it chose the newest folder by name and picked a demo JSON export folder. Fixed on 23 December: only folders containing both archives count.)

## 4. Atlas destination

| Check | Result |
|---|---|
| DNS / SRV | Resolves to three nodes |
| TCP 27017 | Connects |
| TLS handshake | **Refused by Atlas on all three nodes** (`tlsv1 alert internal error`, alert 80), before any credentials are sent. Reproduced with `openssl s_client`, which sends no credentials. This is Atlas's response to a client IP that is not on the project's IP Access List |
| Credentials, permissions, transactions, change streams, existing records | **Not checkable until the IP is allowed** |
| Storage | Local data 84 MB of 512 MB Free tier (16 %) |

**Fix (owner):** Atlas → project **bell** → **Network Access** → **Add IP Address** → **Add Current IP Address** → Confirm, wait until it shows Active (about a minute). Then run `npm run check-atlas`.

## 5. Transfer script changes (23 December)

`scripts/transfer-to-atlas.mjs` was reviewed against this plan. Two gaps were fixed:

- Collections that are not application models (`externalDataCache` with its unique `key` index and expiry index, `notificationOutbox`) were created on Atlas without their indexes. The script now recreates every source index that is missing on the target before copying documents.
- The final verification compared counts, `_id` hashes and relations but not indexes. It now also compares the index names of every collection.

Rehearsal against a temporary empty local MongoDB: see section 8.

## 6. Migration procedure (after approval)

Run from `c:\project\bell`. No step prints the connection string.

1. Optional, needs separate approval: clean up test leftovers ([dry run](test-records-dry-run.md)) so they are not copied. If not approved, they are copied unchanged (orphan counts are verified to match).
2. Stop writers, keep MongoDB running, so the before/after comparison is exact:
   `node scripts/services.mjs stop` then `node scripts/services.mjs start mongo`
3. Fresh backup and restore proof: `npm run backup` then `npm run restore-check`
4. Preflight: `npm run check-atlas` (connection, TLS, transactions with commit and rollback, change stream, existing sizes)
5. Plan: `npm run transfer-to-atlas` (must report both Atlas databases empty; it stops if they are not)
6. Copy: `node scripts/transfer-to-atlas.mjs --apply --confirm bell,bell_sim`
   Creates collections, validators and indexes, copies every document with its own `_id` in paced batches of 500, skips `sessions` and `rateLimits` (everyone logs in again), then compares counts, `_id` hashes, index names and 21 relations. Exit code 0 only when everything matches.
7. Switch: in `.env` set `MONGODB_TARGET=atlas`, then `npm start` (local MongoDB is no longer started).
8. Prove the app uses Atlas: `/api/v1/health/ready` shows the Atlas replica set name (`atlas-…-shard-0`, not `bell-rs`); log in, change a test record, and see it in Atlas Data Explorer.
9. Role and workflow checks against Atlas (admin, staff, driver, parent, student; seats, routes, trip with GPS, attendance, notifications, optimisation, ETA).

Estimated time: about 10 to 20 minutes for the copy of ~107,000 documents at the Free tier's pace, plus 30 to 45 minutes of checks.

## 7. Rollback

- **Before the switch:** nothing to roll back; local data is only read. If the copy fails half way, the Atlas databases are not empty and the script refuses to run again: the owner decides whether to drop the two Atlas databases (Atlas → Data Explorer → database → Drop) and retry. The script never drops anything itself.
- **After the switch:** set `MONGODB_TARGET=local` in `.env` and run `npm restart`. The local `bell` and `bell_sim` are untouched by the migration. Records written only on Atlas after the switch would not be in the local copy; export them first with `mongodump --uri <atlas> --db bell_sim` if they matter.
- **Local data damage (not expected):** restore the verified backup with `mongorestore --archive=.data/backups/2026-12-23T05-46-59-344Z/<db>.archive.gz --gzip --drop` against port 27018, only with explicit approval, as it replaces the database.

## 8. Rehearsal (23 December 2026, after the browser tests)

With the backend, AI service, OSRM and Redis stopped and only the local MongoDB running, the changed script ran against a temporary empty `mongod` (port 27031, scratch data folder, removed afterwards) given as `MONGODB_ATLAS_URI` for that one command:

- Plan: both target databases empty, 83.7 MB of 512 MB.
- `--apply --confirm bell,bell_sim`: **exit code 0**, 108,243 documents copied (`bell_sim.sessions` and `rateLimits` skipped by design), 63 collections listed.
- Verification: **all counts, `_id` hashes, index names and 21 relations match**; existing `bell_sim` orphans preserved and equal on both sides (6 `attendance.tripId`, 6 `attendance.studentId`, 27 `notifications.userId`).
- `externalDataCache` on the target has `_id_`, unique `key_1` and the TTL index `expiresAt_1` (before the fix it would have had only `_id_`).

Test leftovers at the time (unchanged since 21 December, read-only report): in `bell_sim` 9 E2E deletion requests, 6 orphan attendance records, 66 orphan notifications, and 2 trips from earlier days still `in_progress` (18 and 21 December). `bell` has none. Today's browser run left no new leftovers.
