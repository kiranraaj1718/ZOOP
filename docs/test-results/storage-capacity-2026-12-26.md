# Measured Storage Capacity Assessment (C-3)

Generated 2026-12-26T12:01:53.210Z against isolated local MongoDB `bell_test_sim` on `127.0.0.1:27168` (replica set `safety-rs`).
Atlas was **not** contacted. After measurement, `bell_test_sim` was dropped cleanly.

## Observed reference measurements (prior load tests)

- **`gps-load-30` (30 min, 20 buses):** reported DB growth **+7.0 MB data / +5.2 MB indexes in 30 min** (compare with `capacity-2026-12-25.md` Run 3: +6.7 MB data / +2.4 MB indexes in 30 min). At 2 × 60 min/day of 20 buses, that corresponds to ~28 MB/day uncompressed data and ~20.8 MB/day indexes during peak load before TTL steady state.
- **`gps-load-restart`:** observed **724 MB peak RAM vs 717 MB target** (70 % of 1 GB) warning during restart spike (compare with Run 5 in `capacity-2026-12-25.md` at 598 MB). Keep restart memory spike tracked as a warning before scaling.

## Measured `$collStats` (Coimbatore synthetic documents, real indexes)

Sample database snapshot: uncompressed data **8.4 MB**, indexes **2.6 MB**, WiredTiger on-disk data **1 MB** (8.25× data compression), total on-disk **3.6 MB** vs **11 MB** logical (data + index).

| Collection | Sample docs | Data bytes/doc | Index bytes/doc | Total bytes/doc | Indexes | Retention | Daily volume model | Source |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| `gpsHistory` | 3,600 | 335 | 6 | 341 | 5 | 30 d | 720/bus | measured (`$collStats`) |
| `etaPredictions` | 2,160 | 613 | 6 | 619 | 3 | 30 d | 720/bus | measured (`$collStats`) |
| `notifications` | 2,000 | 542 | 16 | 558 | 8 | 90 d | 500/bus | measured (`$collStats`) |
| `channelDeliveries` | 2,000 | 462 | 12 | 474 | 6 | 90 d | 550/bus | measured (`$collStats`) |
| `auditLogs` | 1,500 | 420 | 19 | 439 | 7 | 90 d | 60 + 80/bus | measured (`$collStats`) |
| `sessions` | 600 | 439 | 34 | 473 | 5 | 97 d | 15 + 15/bus | measured (`$collStats`) |
| `healthChecks` | 1,440 | 770 | 9 | 779 | 3 | 7 d | 1440 + 0/bus | measured (`$collStats`) |
| `locationAccessLogs` | 1,500 | 256 | 14 | 270 | 5 | 180 d | 20 + 120/bus | measured (`$collStats`) |
| `trips` | 200 | 5,433 | 184 | 5,617 | 9 | kept | 2/bus | measured (`$collStats`) |
| `attendance` | 1,600 | 389 | 10 | 399 | 4 | kept | 80/bus | measured (`$collStats`) |
| `tripIncidents` | 200 | 768 | 102 | 871 | 5 | kept | 0.5/bus | measured (`$collStats`) |
| `notices (planned, estimated)` | 1,000 | 1,500 | 450 | 1,950 | 3 | 90 d | 2 + 1/bus | **estimated from schema** |

> Projections below use `scripts/lib/storage.mjs` (`projectDatabase`, `daysUntilFull`) on **logical data + index bytes** (conservative, before WiredTiger data compression; Atlas M0 enforces its **512 MB** limit on storage size + index size).

## Projections — current defaults (`notifications` / `channelDeliveries` / planned `notices` = 90 days)

| Fleet | 30 days | 90 days | 180 days | 365 days | Share of 512 MB (90 d) | Share of 512 MB (365 d) | Hits 512 MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 bus | 47.3 MB | 87.6 MB | 94.6 MB | 102.3 MB | 17% | 20% | > 10 years |
| 5 buses | 201.9 MB | 393.2 MB | 426.5 MB | 465 MB | 77% | 91% | day 592 |
| 20 buses | 781.6 MB | 1539.2 MB | 1671.1 MB | 1825 MB | 301% | 356% | day 20 |

## Sensitivity — notification & delivery retention 30 days vs 90 days

| Fleet | 90 d retention @ 90 d | 30 d retention @ 90 d | Saving @ 90 d | 90 d retention @ 365 d | 30 d retention @ 365 d | Hits 512 MB (30 d) |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 bus | 87.6 MB | 56.3 MB | 31.2 MB | 102.3 MB | 71.1 MB | > 10 years |
| 5 buses | 393.2 MB | 238 MB | 155.2 MB | 465 MB | 309.8 MB | day 1338 |
| 20 buses | 1539.2 MB | 919 MB | 620.2 MB | 1825 MB | 1204.8 MB | day 20 |

## Top storage drivers at 90 days (20 buses, 90 d notification retention)

| Collection | Projected MB @ 90 d | Share of total |
| --- | ---: | ---: |
| `notifications` | 479.2 MB | 31% |
| `channelDeliveries` | 447.4 MB | 29% |
| `etaPredictions` | 254.9 MB | 17% |
| `gpsHistory` | 140.4 MB | 9% |
| `auditLogs` | 62.5 MB | 4% |
| `locationAccessLogs` | 56 MB | 4% |
| `attendance` | 54.8 MB | 4% |
| `trips` | 19.3 MB | 1% |
| `sessions` | 12.8 MB | 1% |
| `healthChecks` | 7.5 MB | 0% |
| `notices (planned, estimated)` | 3.7 MB | 0% |
| `tripIncidents` | 0.7 MB | 0% |

## Note on WiredTiger compression & simulation DB

- Measured uncompressed data compression ratio in local WiredTiger: **8.25×** on repetitive synthetic fixtures (real production data with varied coordinates, IDs, and free text typically compresses less tightly; indexes dominate many small-document collections).
- **Index prefix-compression caveat:** freshly bulk-inserted sequential synthetic fixtures show very low index bytes/doc (e.g., `gpsHistory` 6 B/doc, `notifications` 16 B/doc, `channelDeliveries` 12 B/doc). Under real concurrent traffic with randomized IDs/timestamps, index overhead will be substantially higher — consistent with `gps-load-30` observing **+5.2 MB indexes vs +7.0 MB data in 30 min**. Even after WiredTiger compression, **unbounded** collections (`trips`, `attendance`, `tripIncidents`) plus indexes push multi-bus fleets past Atlas M0 512 MB.
- The projections above cover a **single live database** (plus ~20–30 MB headroom for static seed/users/routes/schools/stops/students). Keeping `SIMULATION_ENABLED=false` in production ensures `bell_sim` consumes zero production storage.
- Actual Atlas M0 quota enforces storage + index size on disk and also imposes shared CPU, 100 max ops/sec burst limits, 500 connection cap, and no automated point-in-time recovery.

## Concrete Atlas tier recommendation

1. **1-bus supervised pilot:** Atlas M0 (512 MB) fits comfortably on logical bytes over 30–365 days (watch the 70 % / 85 % storage alert). **Acceptable only for non-SLA pilot with external encrypted `backup-job` snapshots enabled.**
2. **Before scaling to 5 buses (or adding any second school):** Upgrade to **Atlas M10 dedicated (10 GB SSD, minimum recommended production tier)** — M0 hits or approaches 512 MB logical usage quickly once notifications/channelDeliveries/GPS/ETA run at 90 d retention, and M0 lacks dedicated RAM, PITR backups, and SLA.
3. **At 20 buses (and beyond):** **Atlas M10 (10 GB) minimum, review upgrade to M20 (20 GB+)** once real-world school-day measurements replace synthetic estimates, and consider shortening `notifications` / `channelDeliveries` TTL from **90 d → 30 d** (while keeping `auditLogs` at 90 d and legal records as required by `docs/22`).
4. **Memory warning to resolve alongside scaling:** Re-profile the **724 MB peak RAM vs 717 MB target** observed in `gps-load-restart` before increasing concurrent parent sockets beyond the 1-bus pilot (or raise the Railway `api` memory limit above 1 GB).
