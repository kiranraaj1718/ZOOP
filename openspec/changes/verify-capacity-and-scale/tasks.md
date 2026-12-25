# Tasks

- [x] 1. Commit the scenarios and acceptance before any run (0.2 d)
- [ ] 2. Extend the load script: parameters, percentiles, socket and resource figures, Atlas operation counts (1 d)
- [ ] 3. Run A, B, (C), stress and failure on the deployed setup with an isolated test database (1 d)
- [ ] 4. `explain()` of the 10 slowest requests; propose indexes only with evidence (0.3 d)
- [ ] 5. Report with measured figures, environment, failures shown, and the 500-bus model labelled as a model (0.5 d)

## Status 25 Dec 2026

- **1. Done:** `docs/test-results/capacity-2026-12-25.md`, committed before the first run.
- **2. Partly done:**
  - parameters, percentiles, failure and disconnection reasons, app-like access renewal and processor and memory figures are in `scripts/gps-load-test.mjs`;
  - Atlas operation counts are not.
- **3. Only locally:** reduced scenario A (12 buses, 589 parents) passed. The deployed run waits for deployment and approval.
- **4, 5. Open.**
