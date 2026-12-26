# Change: Trusted GPS positions, honest solver reporting, traffic-aware planning and a bounded ETA model

## Why

Window 1's approved scope of 26 December 2026 ("ZOOP — Final Application Development and Verification"):

- A phone with a mock-location app, or one that keeps sending the same position while driving, made the live bus position that families see. Nothing told the office.
- The optimisation page said how the solver started, not how the search ended. A guided local search stopped by its time limit reports `ROUTING_SUCCESS`, which was easy to read as "optimal".
- Planned travel times used one static traffic buffer for every school, morning and evening, although completed trips show how long the routes really take.
- When OSRM did not answer, optimisation could not run at all, even for stops whose road times had been fetched the day before.
- `eta-lgbm 1.0.0` beats the baseline up to 15 minutes ahead and is worse beyond (test MAE 127.9 against 122.0 s, RMSE 181.8 against 165.5 s), yet it was used for every stop.

## What Changes

- **GPS trust:** mock-location points and frozen positions while driving are stored as untrusted. They never become the live position, never move estimates and are never shown to families. The office gets one alert per episode and one when trust returns, both audited. The phone's queue treats the answer as handled.
- **Solver reporting:** the AI service reports `termination` (optimal, feasible, feasible_time_limit, timed_out, infeasible, failed, not_run) and each strategy's attempt, read from OR-Tools' own status values. Only `FEASIBLE` and `PARTIAL` runs can be approved.
- **Traffic-aware planning:** with at least 5 completed trips of the same school and direction in the last 28 days, the planned buffer is the 75th percentile of the measured slowdown (capped at 100 %), never below the school's own buffer. Approval publishes that buffer with the routes.
- **Stored road times:** each road-time matrix is kept for 30 days (5 per school, at most 400 points). If OSRM does not answer, a stored copy that covers the stops is used and the page says so; otherwise the run stops and the routes in force stay unchanged.
- **ETA horizon:** a model is used for a stop only as far ahead as its registered test beats the baseline, band after band; further stops keep the baseline.
- **Refactoring:** the rule that no trip completes normally while a child who boarded has no drop-off moves into its own module, unchanged.
- **Not proposed:** paid live traffic services, a new ETA model, or any change of the switch rule of `evaluate-ai-on-real-trips`.

## Impact

- **Affected capabilities:** `gps-trust` (new), `route-planning` (new), `eta-model-use` (new).
- **Code:** the tracking, optimisation, matrix, route, ETA model and trip services; the tracking and optimisation models; the trip, live tracking, optimisation and AI performance pages; the Python optimiser contract.
- **Data:** a new collection `roadMatrices` (TTL 30 days); new optional fields on GPS points, latest positions, optimisation runs and notifications. No migration of existing records.
- **Shared with Window 2:** the phone's answer contract (`late` with `trust: untrusted`), the tracking service and models, labels and Tamil texts.
- **Verified:** locally, on simulated Coimbatore data only.
