# Change: Measured capacity on the deployed setup

## Why

Audit P-01, B-03 and R-01 (`docs/21-product-audit-and-improvement-plan.md`):

- **P-01:** The only load evidence is the run of 21 December 2026: 20 buses, 200 parents and 5 office screens, local test databases, 10 minutes. Nothing shows 1,000 concurrent parents, 50 or 100 buses, or the deployed Railway plus Atlas setup.
- **B-03:** From the developer computer each Atlas round trip takes 80–150 ms, and pages make 10–25 sequential queries.
- **R-01:** The backend runs as one instance: Socket.IO has no adapter and the dispatcher runs in-process.

## What Changes

- **Extend `scripts/load-test.mjs`:**
  - parameters for buses, parents, office screens and duration;
  - output of p50, p95 and p99 latencies, failures, socket deliveries and disconnections, backend CPU and memory, and Atlas operation counts.
- **Scenarios, committed before the first run:**
  - A: 20 buses, 1,000 parents, 10 office, 30 min;
  - B: 50 buses, 2,500 parents, 15 office, 30 min;
  - C: 100 buses, 5,000 parents, 20 office, 15 min, only if B passes;
  - stress: the parent count increased until p95 delivery passes 5 s, to find the limit;
  - failure: restart the backend and Redis during scenario A, and measure recovery time and data loss (expected none).
- **Acceptance per scenario:**
  - 0 lost positions;
  - parent delivery p95 under 2 s and p99 under 5 s;
  - API p95 under 500 ms (office pages under 1.5 s);
  - 0 cross-bus messages;
  - backend memory under 70 % of the service limit.
- **Where:** against the deployed setup, using a separate test database on the same cluster, never `bell` or `bell_sim`. Results are reported as measured, with the environment named.
- **500 buses** is modelled only, from the measured per-bus cost. It is not claimed.
- **A second instance** (Socket.IO Redis adapter, a single dispatcher lease) is designed but built only if scenario B fails on a single instance.
- **Slow queries:** `explain()` on the 10 slowest requests from scenario A. Indexes are added only with evidence.

## Impact

- **Affected capabilities:** `capacity-evidence` (new).
- **Scripts:** `scripts/load-test.mjs`, `scripts/load/`.
- **Docs:** a new `docs/test-results/capacity-<date>.md`.
- **Infrastructure:** temporary load during tests (Railway usage cost of a few USD) and an isolated test database. Needs approval to run against the deployed setup.
