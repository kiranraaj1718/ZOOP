# Tasks

- [x] 1. Commit the scenarios and acceptance before any run (0.2 d)
- [ ] 2. Extend the load script: parameters, percentiles, socket and resource figures, Atlas operation counts (1 d)
- [ ] 3. Run A, B, (C), stress and failure on the deployed setup with an isolated test database (1 d)
- [ ] 4. `explain()` of the 10 slowest requests; propose indexes only with evidence (0.3 d)
- [ ] 5. Report with measured figures, environment, failures shown, and the 500-bus model labelled as a model (0.5 d)

## Status 25 Dec 2026

- **1. Done:** `docs/test-results/capacity-2026-12-25.md`, committed before the first run.
- **2. Partly done:**
  - parameters, percentiles, failure and disconnection reasons, app-like access renewal, processor and memory figures,
    notifications made, database growth, a backend restart (`--restart-at`) and synthetic test data in the local
    test database only (`--synthetic`) are in `scripts/gps-load-test.mjs`;
  - Atlas operation counts are not.
- **3. Only locally:** reduced scenario A (12 buses, 589 parents) passed; full scenario A (20 buses, 1,000 parent
  accounts, 10 office screens, 30 min) passed with synthetic test data; the restart run failed on memory, which found
  F-54, and passed on memory after the fix. B and C, and the deployed run, wait for deployment and approval.
- **4. Open.**
- **5. Partly done:** the local report with failures is `docs/test-results/capacity-2026-12-25.md`; the deployed
  figures and the 500-bus model are not in it.
