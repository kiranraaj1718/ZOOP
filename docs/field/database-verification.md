# Database verification: MongoDB Atlas and recovery

ZOOP keeps its records in MongoDB: `bell` for real data and `bell_sim` for simulated data (the internal names stay
unchanged). This page lists what is verified automatically on isolated local data, and what the owner verifies on
Atlas. Nothing here changes the live Atlas database. Atlas checks run only with the owner's approval, and only with
the **read-only** user described in section 3.

Status legend: **Verified locally** (automated, on isolated databases, with evidence in `docs/test-results/`),
**Owner, Atlas** (an approved owner-run step, with no evidence yet) and **Not started**.

## 1. What is verified, and where

| Area | How | Status |
| --- | --- | --- |
| Transactions and rollback | Backend integration tests on the local replica set (`concurrency.test.js`, `dispatcher-race.test.js`, the trip, attendance and handover tests). `npm run check-atlas` runs one transaction and one change stream in the scratch database `bell_connection_check` on Atlas. | Verified locally; Owner, Atlas |
| Concurrent writes | `concurrency.test.js` (parallel starts, boardings, handovers); `gps-replay.test.js` (duplicates, out-of-order and bursts through the API) | Verified locally |
| Unique constraints | The unique indexes of the code: one active trip per bus, one position per trip and event ID, one delivery per notification, channel and device. Tested by the duplicate cases above. | Verified locally |
| Index correctness and query performance | `node scripts/db/query-plans.mjs`: `explain("executionStats")` of the 14 busiest queries on generated records, using the application's own index definitions. Fails on a collection scan, or on more than 10 keys or documents examined per document returned. | Verified locally: 14 of 14 use an index ([result](../test-results/query-plans-2026-12-26.json)) |
| TTL indexes | Every `expireAt` index with `expireAfterSeconds: 0`. `missingParts` also compares the expiry times in the database with the code. | Verified locally; Owner, Atlas (section 3) |
| Schema compatibility and migrations | Schemas are strict (`strict: 'throw'`). New fields have defaults, so earlier documents stay valid. There is no migration framework: `npm run prepare-database` adds missing collections, indexes and roles, idempotently. In production the API changes nothing itself: it refuses to serve until the database is prepared. | Verified locally |
| Least-privilege users | In production the API stops at start-up if its user has administrative roles, and warns when the user can reach every database (`database.js`). `atlas-readonly-check.mjs` confirms that the read-only user cannot write. | Verified locally; Owner, Atlas |
| TLS | Production refuses a database address without TLS (start-up check). `check-atlas` and `atlas-readonly-check.mjs` report it. | Verified locally; Owner, Atlas |
| Network restrictions | Atlas Network Access holds only the static outbound IPs of `api` and `backup` as `/32` entries (deployment guide 6.1). | Owner, Atlas |
| Connection recovery | `deploy/test/containers.sh` stops and starts MongoDB, Redis, OSRM and the AI service in turn. Readiness reports the part as down and keeps answering 200; the API is not restarted and recovers within 90 s. Unit tests cover DR-40 (`app.test.js`). | Verified locally (unit); requires Docker CI (containers) |
| Backup integrity and encrypted storage | AES-256-GCM archives with a signed manifest (`backup.test.mjs`, `backup-offsite.test.mjs` with a fake S3 bucket). R2 holds only encrypted files. | Verified locally; Owner, R2 |
| Restore verification | `restore-check` restores into a scratch database and compares fingerprints. `scripts/db/restore-drill.mjs` times a full drill. | Verified locally ([drill](../test-results/restore-drill-2026-12-26.json)); Owner, Atlas and R2 |
| Storage limits | `atlas-readonly-check.mjs` compares the size of `bell` and `bell_sim` with the plan's limit (512 MB on the free tier) and fails above 80 %. The Status page shows storage. | Verified locally; Owner, Atlas |

## 2. Before deploying this branch: prepare the Atlas databases (owner, approval needed)

This branch adds one index (`channelDeliveries`, `updatedAt` descending, for the monitoring page), the field
`etaPredictions.role` (default `in_force`) and `healthChecks.metrics`. In production, the API will not serve until
the index exists. It keeps reporting "the live database is not prepared", readiness stays 503, Railway does not
switch to the new deployment, and the old one keeps serving.

1. Take a backup and check it first (deployment guide 6.3).
2. With the approval recorded, in the publishing copy with `MONGODB_TARGET=atlas` and the `bell_prepare` user
   (deployment guide 6.3): `npm run prepare-database` (a dry run: it must list exactly this index), then
   `npm run prepare-database -- --apply`, then the dry run again ("nothing is missing"). Building one index on
   `channelDeliveries` takes seconds at the current size.
3. Then deploy (deployment guide 11).

**Rollback:** the older code ignores the extra index and fields, so no database change is needed to roll back.

## 3. Read-only checks on Atlas (owner, after approval)

1. Atlas → Database Access → Add New Database User. Name it `zoop_readonly`, use password authentication, and give
   it the built-in role **read** on `bell` and on `bell_sim`, nothing else. Optionally make it temporary (Atlas can
   delete it after 6 hours or 1 day).
2. Put its connection string into the developer computer's `.env` as `MONGODB_READONLY_URI`. Never put it on a
   server.
3. Run:

   ```sh
   node scripts/db/atlas-readonly-check.mjs --json .data/atlas-readonly-<date>.json
   ```

   It reports TLS, replica set, version, whether the user can write (it must not), the size against 512 MB, the
   indexes and expiry times of both databases against the code, and document counts. It writes nothing, and it
   prints only the host name, never the address or password.
4. Optional, also read-only: `node scripts/db/query-plans.mjs` against Atlas is not supported (it creates its own
   database). For Atlas query performance, use Atlas → Performance Advisor and the Query Profiler. They show slow
   operations without changing anything.
5. Delete the user afterwards, or let it expire.

## 4. Recovery objectives

Targets agreed for now: **RPO at most 24 hours, RTO at most 2 hours.**

### 4.1 What has been measured

`node scripts/db/restore-drill.mjs --documents 200000` was run on isolated drill databases on this computer
(`bell_recovery_drill`, `bell_recovery_drill_sim`), with generated GPS, attendance, handover and incident records.
It used the real backup code, the encrypted format and a fake S3 bucket:

- 230,150 records; encrypted archive 4,537,704 bytes;
- backup 2 s; download, decryption, restore and comparison 3 s;
- 25 records written after the backup were lost, as expected: the recovery point is the last backup.

This shows that the tools and the procedure work and that the data volume is not the bottleneck. **It is synthetic
and local: it is not evidence that the targets are met in production.** Compliance needs the drill in section 4.3 on
Atlas and R2.

### 4.2 Are 24 hours and 2 hours enough? (DR-47)

**One daily backup was too weak for the safety records.** It could lose a whole school day of attendance, handovers
(who received which child), incidents, SOS acknowledgements and the audit log. After an incident, those are exactly
the records someone needs. The operational data (positions, ETA estimates) is less critical: it expires after 30
days anyway.

**Done on this branch (no cost): backups twice a day.** `BACKUP_TIMES_UTC` sets the times; the default
`05:00,17:00` UTC is 10:30 and 22:30 in India, after the morning trips and after the evening trips. Railway's cron
must match (`0 5,17 * * *`; a test keeps them equal). A failed dump or upload is tried again (`BACKUP_ATTEMPTS`,
default 2, `BACKUP_RETRY_SECONDS`, default 300). Each run is recorded with its scheduled time. The Status page shows
the schedule and the next run. Super Admin is alerted to a failed run at once, to a run missing more than 2 hours
after its time, and urgently when no backup has succeeded for 26 hours. Drill with the real tools (synthetic):
`docs/test-results/backup-schedule-drill-2026-12-26.json`. A loss at 21:00 loses 400 records written since the
17:00 run, against 20,400 with one run a day. Tampered files are refused, and an outage of the bucket is retried,
recorded and alerted.

**Remaining risk.** The RPO is now about 12 hours: up to one session's records (the evening trips, or the school
day), plus up to 2 hours before a missed run raises an alert. The RTO stays about 2 hours (below). A backup made
while trips are still running holds them as they were then.

**Manual record-keeping fallback for the supervised pilot (no cost):**
1. The attendant keeps the paper sheet of the pilot plan (pilot-plan.md, section 6) for every trip: boarding,
   drop-off, the adult who received each child, and the time of any SOS or incident. **The paper is the record of
   truth during the pilot,** not the database.
2. The office keeps each day's sheets until the next successful backup after them is shown on the Status page
   (in practice, at least 2 days), then files them with the pilot records.
3. After a restore, the office compares the restored day with the sheets from the backup's time onwards and
   re-enters what is missing: attendance and handovers first, then incidents with their times. The restore is
   noted in the incident log with what was re-entered.
4. A "backup is missing" or "backup failed" alert means the sheets of that day must be kept until a backup has
   succeeded again.

**Paid, still the owner's decision: Atlas continuous cloud backup** with point-in-time restore on a dedicated tier
(M10 or above). The RPO becomes minutes. Check the price on Atlas's pricing page; it needs the owner's purchase
approval. Recommendation: decide on it before the pilot grows beyond one school.

**RTO 2 h is achievable with a prepared runbook,** but only if someone is reachable. The restore itself takes
minutes. The time goes to noticing the problem (the backup and service alerts on the Status page, and the hourly
external uptime check), deciding, restoring into a new database, changing `MONGODB_URI` and redeploying. For the
pilot, name one person on call during trip hours, and keep the runbook (deployment guide 12.4) printed.

### 4.3 The owner's drill on Atlas (after approval; about 45 minutes, timed)

Never restore over `bell` or `bell_sim`. The drill restores into new, separate names:

1. Note the time, then download the latest archive from R2 (`node scripts/restore-check.mjs --from s3` restores into
   a temporary scratch database and compares fingerprints; it never touches `bell`).
2. For the full drill, restore under new names with `RESTORE_MONGODB_URI` set in the environment only:
   `npm run restore -- --suffix drill_<date> --from s3`. That gives `bell_drill_<date>` and `bell_sim_drill_<date>`. An
   existing name stops the restore, so nothing is overwritten. Compare the counts with the manifest, which
   `restore` does itself, then drop the two drill databases in Atlas.
3. Note the elapsed time (RTO) and the time of the newest record restored compared with the drill's start (RPO).
   Record both in `docs/test-results/` with the date, then repeat every three months.

## 5. Isolation rules for every destructive test

- Destructive tests run only on the local project MongoDB (port 27068 in this worktree) and only in databases named
  for the test (`bell_test`, `bell_test_sim`, `bell_recovery_drill*`, `bell_query_plans`). The scripts refuse other
  addresses (`assertProjectMongo`).
- Nothing restores over `bell` or `bell_sim`, locally or on Atlas.
- Atlas is reached only by `check-atlas` (scratch database `bell_connection_check`, after approval) and by the
  read-only checks above.
