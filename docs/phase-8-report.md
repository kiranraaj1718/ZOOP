# Phase 8 report: AI route optimisation

**Date:** 19 December 2026. **State:** complete, waiting for approval. Phase 9 has not been started.

## 1. Result

The office can choose a school, a direction, buses and students, let OR-Tools propose routes on OSRM road distances, compare them with the routes in force and the approved baseline on two maps, and approve or reject them. An approval changes routes and seats from tomorrow at the earliest, in one transaction, and keeps every earlier version. Python never writes to MongoDB.

**The registered acceptance criterion is not met.** In 5 of the 8 acceptance comparisons per repetition, both plans keep every rule and place the same students, and the optimiser is shorter in each: 8.9 % to 16.3 %. In the other 3 (five buses in Coimbatore in the morning, and in Chennai in both directions), the baseline has no plan that keeps the rules, and in Chennai the optimiser found none either. The criterion needs a fair comparison in all of them, so it fails. I changed neither the baseline, the scenarios nor the settings after seeing this (section 4).

| Check | Result |
|---|---|
| Backend, on the project's MongoDB | 1,238 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 59 of 59 passed |
| Python service | 49 of 49 passed |
| Scripts | 21 of 21 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 157 passed, 4 skipped, 1 failed because map tiles from openstreetmap.org timed out; that test passed again 7 of 7. The full flow of an optimisation runs at desktop size only, as one run at a time is allowed |
| Browser, Chennai | 158 passed, 4 skipped |
| Lint and formatting | Clean |
| Rules broken on purpose (mutation checks) | 15 of 15 noticed, after I added tests for the 2 that were missed at first (section 6) |
| Records from before Phase 8 | 67,908 compared by ID, none is missing |
| **Registered evaluation, both cities** | **Not met** (section 4). Details: [phase-8-evaluation.md](test-results/phase-8-evaluation.md) |

Output: [test results](test-results/phase-8.md). The phone and tablet sizes are simulated in Chrome. All results come from simulated data.

## 2. The approved baseline M1

`naive 1.0.0`, approved on 19 December 2026 as proposed, before any run ([04, section 2.4](04-ai-integration-contract.md#24-baselines)): the sweep method by compass bearing from the school, tried from every stop as the start, clockwise and anticlockwise; buses largest first and filled to their seats; a new bus when seats or the time limit are reached; stops in each bus by the nearest next stop on road distances in the driving direction (morning: start at the stop furthest from the school); if no sweep places everyone, an exact packing (CP-SAT) with the same ordering; never leaves a student out. It gets exactly the request of the optimiser. Implementation: [baseline.py](../ai-ml/optimization/baseline.py), unchanged since commit `3cc304e`, made before the first run.

## 3. How it works

```mermaid
flowchart LR
  P[Page: school, direction, buses, students, rules] --> N[Node.js]
  N -->|places| O[OSRM table: checked, 3 tries, reused]
  N -->|IDs, numbers, matrix| Y[Python: proofs, baseline, OR-Tools]
  Y --> N
  N --> C[Same checks for proposal, baseline, routes in force]
  C --> M[(optimisationRuns)]
  M --> R[Review: table, chart, two maps, routes]
  R -->|approve| T[One transaction: seats, versions, new and stopped routes, audit]
```

- **Request:** contract 1.1 ([04, section 2](04-ai-integration-contract.md#2-route-optimisation)). A vehicle is a published route trip without problems or a ready spare bus with a driver. A bus with two trips gets the time between them minus the turnaround as its limit. Students seated on the chosen buses always take part; students without a seat when chosen.
- **Start and end:** in the morning a bus starts at its first stop (no garage leg) and ends at the school; in the evening it starts at the school and ends at its last stop. Distances and times are read in the driving direction. Duration = driving × traffic factor + 45 s per stop (the settings).
- **Solver:** OR-Tools routing with a seat dimension and a time dimension per bus, first solution PATH_CHEAPEST_ARC, then guided local search for the time limit, seed 42. Students may be left out only when the office allows it.
- **Statuses** are kept apart: proven infeasible (only from four proofs: too few seats, a group that must stay together and fits no bus, a stop too far or unreachable, exact packing impossible), no solution found within the time limit, timeout of the service, invalid input, service failure. A plan is called "the best found within the time limit", never optimal.
- **Checks in Node.js** ([optimisationCheck.js](../backend/src/services/optimisationCheck.js)) for every plan: known and available buses, students at their stops and placed once, seats, roads, time limits, and distances recalculated from the matrix. A saving is shown only when both plans pass and place the same students.
- **Publishing time:** every proposed route is also timed exactly as publishing will time it (OSRM `route`, the route's buffer and stop times). A route over the limit of the settings makes the proposal not approvable, with the reason on the page. See section 8 for why the two can differ.
- **Approval** ([optimisationService.js](../backend/src/services/optimisationService.js)): needs `routes.approve`, a reason and a first day (tomorrow to 60 days ahead). The input is fingerprinted at the run; if buses, capacities, drivers, route versions, stops or seats changed, the proposal becomes "out of date". Otherwise one transaction ends changed seats the day before, publishes new route versions through the normal publishing checks, creates routes for spare buses, stops routes no longer needed (refused if other students keep seats on them), gives the new seats and writes the audit. Trips before that day and trips under way are not touched; planned trips from that day follow the new versions.

### Collections and indexes

`optimisationRuns`: indexes `schoolId + direction + createdAt` and a unique partial index on `city` where `active` (one run at a time). Full fields in [03 Database](03-database.md). No other collection changed shape. No migration script was run.

### Addresses

| Address | Right |
|---|---|
| `GET /optimisation/options` | `allocations.manage` |
| `GET /optimisations`, `GET /optimisations/:id` | `allocations.manage` |
| `POST /optimisations` (202, runs in the background) | `allocations.manage` |
| `POST /optimisations/:id/approve`, `/reject` | `allocations.manage` and `routes.approve` |

All are in the OpenAPI document at `/api/v1/docs`, which is built from the same definitions, and in the access test that tries every address with every role.

## 4. Evaluation

Registered on 19 December 2026 in [scenarios.json](../ai-ml/evaluation/scenarios.json) (commit `619103c`) before any run; the baseline and evaluation script were committed in `3cc304e`, also before. 30 s per solve, 3 repetitions of the acceptance scenarios, OSRM road distances, traffic factor 1.25, 45 s per stop, 90 minutes per route (180 for five buses).

### Distance, both cities (repetition 1; the others in the full report)

| Scenario | Students / locations / buses | Coimbatore baseline → optimiser | Saving | Chennai baseline → optimiser | Saving |
|---|---|---|---:|---|---:|
| full-morning | ~948 / ~151 / 20 | 444.2 → 380.4 km | 14.4 % | 490.6 → 412.9 km | 15.8 % |
| full-evening | 892 / ~153 / 20 | 394.1 → 358.0 km | 9.2 % | 455.3 → 413.8 km | 9.1 % |
| five-buses-morning | 150 / 150 / 5 | no valid plan → 304.5 km | not compared | no valid plan → none found | not compared |
| five-buses-evening | 150 / 150 / 5 | 338.1 → 303.9 km | 10.1 % | no valid plan → none found | not compared |
| tight-capacity-morning | ~948 / ~151 / 18 | 450.6 → 383.6 km | 14.9 % | no valid plan → 427.9 km | not compared |
| unavailable-buses-morning (2 of 20 unavailable) | ~948 / ~151 / 18 of 20 | 450.6 → 387.1 km | 14.1 % | no valid plan → 427.9 km | not compared |
| too-few-seats-morning (10 buses) | ~948 / ~151 / 10 | both proven infeasible: 397 seats short | – | both proven infeasible: 399 seats short | – |

Time savings in the fair comparisons: 6.0 % to 10.5 %. Buses used were equal except Coimbatore full-evening (baseline 17, optimiser 18). Repetitions differ by at most 2.1 km. **The baseline was shorter in no fair comparison.** Fuel is not part of the evaluation.

"No valid plan" for the baseline: no sweep placed everyone within the limits, and the packing gave routes that break the time limit (for example 394 to 519 minutes against 180 in Chennai), so it is `NOT_FOUND`, not infeasible. Over the fair comparisons alone, for information only, the optimiser is 11.9 % to 12.1 % shorter per repetition.

### Why three comparisons are not fair (diagnostics, not part of the criterion)

Run separately with other settings, recorded in `.data/p8-diag-*.txt` and `.data/p8-bound-chennai.txt`:

| Question | Coimbatore | Chennai |
|---|---|---|
| With 120 s instead of 30 s, five buses, morning | Optimiser 304.2 km, passes the checks; longest route 164.5 min | Still no plan found (morning and evening) |
| Fewest buses for which the sweep places everyone | 6 (399.5 km) | 6 (421.7 km morning, 393.9 km evening) |
| Is a five-bus plan impossible? A lower bound on total time | – | 670 of 900 available minutes: not proven impossible |

So the baseline's failures follow from the approved sweep, which opens buses in bearing order and needs a sixth bus here; I found no fault in its implementation (its 6 unit tests pass, and the 120-s and six-bus results are consistent). For Chennai with five buses it is unknown whether a plan exists: neither method found one and nothing proves there is none. This is reported as "no solution found", not as infeasible.

### Solver performance

| Case | Matrix | Baseline | Optimiser | Whole run |
|---|---:|---:|---:|---:|
| 150 locations, 5 buses (evaluation) | one city matrix of 161 places in 0.6–0.7 s | 0.3–0.8 s | 30.0 s (time limit) | 30.4–31.0 s |
| 20 buses, ~950 students (evaluation) | same | 0.1–0.4 s | 30.0 s | 30.7–31.7 s |
| Through the application, 15 route trips, 807 students, morning | 0.53 s | 0.58 s | 30.0 s | 33.9 s from the click |
| The same, evening, 760 students (four runs) | 0.25–0.50 s, or reused | 0.10–0.18 s | 30.0 s | 31.5–33.4 s |
| Chennai, 15 route trips, 772 students, evening | 0.32 s | 1.2 s | 30.0 s | 33.5 s |

Through the application (simulated data of the Coimbatore demonstration school), measured while it ran:

| | Morning | Evening |
|---|---|---|
| Five starts at the same moment | 1 accepted, 4 refused `RUN_ACTIVE` | the same |
| 20 reads every second during the run (history and the run) | 400 reads, median 78 ms, 95th percentile 143 ms, slowest 770 ms | 400 reads, median 66 ms, 95th 121 ms, slowest 536 ms |
| CPU | AI service 30.3 s in 33.9 s (one core), backend 5.0 s | 29.9 s, 4.8 s |
| Memory, before / peak / after | AI 172 / 195 / 186 MB; backend 138 / 260 / 383 MB | AI 186 / 194 / 187 MB; backend 335 / 369 / 295 MB |
| Answer for the page | 1.5 MB in 92 ms (road shapes of three plans) | 1.0 MB in 72 ms |

The backend fell back to 295 MB after the second run; I saw no growth across runs. Chennai, evening: reads median 49 ms, 95th percentile 83 ms; AI service 30.7 s of CPU; memory AI 99 / 118 / 110 MB, backend 197 / 268 / 392 MB.

On the demonstration evening of Coimbatore the four runs gave 329.3 to 348.9 km against the baseline's 384.8 km (9.3 % to 14.4 % shorter; the solver's search differs a little from run to run). In the morning the baseline found no valid plan within 90 minutes. In Chennai, evening, the baseline found none either; the proposal was 384.5 km, routes in force 390.2 km with fewer students. One optimisation takes one core for the time limit; that is why only one runs at a time.

## 5. Screens

| | |
|---|---|
| ![Page](screenshots/phase-8/coimbatore-page-desktop.png) The page with the configured city, no city choice | ![Maps](screenshots/phase-8/coimbatore-maps-desktop.png) Routes in force and the proposal; the same colour is the same bus |
| ![Comparison](screenshots/phase-8/coimbatore-comparison-desktop.png) Comparison: a percentage against the baseline (fair), none against the routes in force (other students) | ![Highlight](screenshots/phase-8/coimbatore-highlight-desktop.png) One bus highlighted in both maps |
| ![Route](screenshots/phase-8/coimbatore-route-desktop.png) A route opened: seats, stops in order, times, students per stop | ![Tablet](screenshots/phase-8/coimbatore-page-tablet.png) Tablet |
| ![Phone](screenshots/phase-8/coimbatore-page-mobile.png) Phone | ![Chennai page](screenshots/phase-8/chennai-page-desktop.png) Chennai: the configured city |
| ![Chennai maps](screenshots/phase-8/chennai-maps-desktop.png) Chennai: routes in force and the proposal | ![Chennai comparison](screenshots/phase-8/chennai-comparison-desktop.png) Chennai: no saving claimed, because the baseline has no valid plan |
| ![Chennai why](screenshots/phase-8/chennai-why-desktop.png) Chennai: why the proposal cannot be approved as it is (section 8) | ![Coimbatore why](screenshots/phase-8/coimbatore-why-desktop.png) Coimbatore: a proposal waiting for a decision |

## 6. Tests

| Kind | What | Where |
|---|---|---|
| Functional and constraints | Proofs, baseline steps, driving direction, open start and end, second trips, unavailable buses, statuses kept apart, routes in force | `ai-ml/tests/test_optimisation.py` (23) |
| Independent checks | Every kind of fault in a plan, fair comparison only with the same students, matrix checks, retries and reuse | `backend/tests/unit/optimisation.test.js` (5) |
| Integration | Options, run, history and city, one at a time, AI down, timeout, invalid input, roads down, rule broken, limit of the settings, publishing time, approval with versions, new and stopped routes, seats, trips of today untouched, audit, stale data, rollback, routes with other seats, two approvals at once (two cases), rejection, permission | `backend/tests/integration/optimisation-runs.test.js` (14) |
| Security | Every address against every role and visitors, made from the list of addresses; approving without `routes.approve` | `access.test.js`, `optimisation-runs.test.js` |
| Evaluation | Selection of the scenarios, matrix cut, acceptance judgement with unfair repetitions | `scripts/tests/optimisation-scenarios.test.mjs` (4) |
| Performance | 150 locations and 5 buses, 20 buses and ~950 students, through the application with CPU, memory, reads and simultaneous starts | Section 4 and [test results](test-results/phase-8.md) |
| Browser | The whole flow, the page at three sizes in both cities without a city choice, no access without the right, the menu | `frontend/tests/e2e/optimisation.spec.js`, `accounts.spec.js` |
| Regression | Every test of Phases 1 to 7 | `npm test`, all browser tests in both cities |

Mutation checks: 15 rules were broken one at a time (capacity, claimed distances, fair comparison, stale data, first day, a decision taken twice, stopping a route with other seats, timeout, too few seats, unavailable buses, seated students of the routes in force, the baseline's start and its driving direction, the publishing time). Two were missed at first: a decision taken twice was stopped only by chance, by a clashing route name, and the baseline's next stop read against the driving direction went unnoticed. I added a test for each; now all 15 are noticed. This was a review by the developer, not an independent audit.

### Defects found and fixed

| Found | Fix |
|---|---|
| The routes in force were measured with every student of their stops, including students without a seat on them. Their loads were too high, and the page could call them "the same students" as the proposal | Only the students seated on the route are counted. New Python test. Found in the browser test, after the evaluation; the evaluation sends no routes in force, so its results are unaffected |
| Stopping a route that the proposal no longer needs did not look for seats of students outside the run (for example whose stop is now switched off); they would have kept a seat on a route that does not run | Refused as `ROUTE_IN_USE`; the whole approval is undone. New test |
| A proposal could pass every check and still be refused in the middle of its approval: publishing times routes with OSRM `route`, which does not let a bus turn round at a stop, while the optimiser uses the `table`, which measures each pair of places on its own. On the demonstration data 2 of 15 routes per run took 4 to 8 minutes more and passed the limit of 90 (for example 89.0 became 93.5 minutes). With turning allowed, the two agree to the second | Each proposed route is timed as publishing will time it; over the limit, the proposal is not approvable and the page says which bus and how many minutes. The root cause is left for your decision (section 8). New test with roads that are longer through several places |
| The form accepted a longest route of up to 240 minutes, but the server silently used at most the 90 minutes of the settings | Refused above the settings (`LIMIT_ABOVE_SETTINGS`); the form says so. New test |
| A timeout of the AI service was reported as "service failure" | Reported as "timeout" (`AI_TIMEOUT`). New test |
| The page failed with an error while the options of another school were loading (a checkbox bound to a value not yet there) | The boxes are empty until the options arrive |
| With two schools the form showed "This cannot be shown: Please choose a school" | The first school is chosen |
| The registered report added kilometres of scenarios that were not fair (a baseline breaking the time limit, an optimiser without a plan) | Totals only when fair; the fair comparisons alone are shown apart, for information. The verdict is unchanged |
| Table headings ran into each other; "Driving time" included time at stops; evening routes listed the school last | Spacing; "Route time"; the school first in the evening |

## 7. Data preservation

The snapshot of 19 December 15:55, after Phase 7, was compared by ID with the state after all Phase 8 tests: 67,908 records, none missing. The real database has no routes or seats; only its audit log grew (131 to 146, logins of the browser tests). In the simulated database, 8 optimisation runs were added by the measurements and are kept; none of them was approved, so no route or seat of the demonstration data changed. The browser tests approved only on their own E2E school and removed it afterwards.

`.env` was switched to Chennai three times (evaluation, diagnostic, browser tests) from a copy in `.data/env-before-p8-chennai.bak`, and each time restored and compared byte for byte with it. The evaluation and diagnostics only read the demonstration files; the application runs and browser tests wrote to the simulated database only (`bell_sim`), and the browser tests removed what they made.

## 8. Limits and open points

- **Acceptance not met**, for the reasons in section 4. Whether to change the criterion, the five-bus scenarios or the baseline is your decision; I did not.
- **Turning at stops: a decision is needed.** The optimiser and baseline measure with OSRM's table, where a bus may turn round at a stop; publishing (Phase 4) uses OSRM's route, where it may not. Today a proposal with a route that becomes too long at publishing is marked not approvable, so on the demonstration data most full proposals cannot be approved as they are (evening: buses 1 and 10, 94 and 95 minutes against 90). Options: allow turning at publishing (`continue_straight=false`, then both agree exactly, but every route's time changes when it is next calculated), or keep the strict rule and let the solver keep a margin, or both measure with the strict rule (the table cannot, so it would need route calls per pair). The registered evaluation is not affected: baseline and optimiser use the same table.
- **Five buses in Chennai:** unknown whether a plan exists. The optimiser's first-solution method may struggle with tight time limits; I did not change it after the results.
- **Students change bus freely.** The optimiser does not try to keep students on their present bus; in the demonstration evening, 616 of 760 would change. The page says so before approval.
- **The proposal replaces whole routes.** No editing of a proposal before approval; the route builder can change a route afterwards.
- The first day of an approval other than the one of the run may make the proposal "out of date" if seats start or end in between. This is on the safe side.
- **Fuel** at an assumed 5 km per litre, only as an estimate.
- The answer for the page is up to 1.5 MB because of road shapes.
- `optimisationInput.js` of Phase 4 is now unused by the application; its contract test still runs. Removing it is left for later.
- `npx svelte-check` downloaded the checker to the npx cache once (not installed in the project or globally).
- Redis still off until your virus scan. Real phones and real journeys not tested. Nothing pushed or deployed.

## 9. Decisions made without explicit approval

Listed in [06, section 11](06-decisions.md#11-decisions-made-during-phase-8): permissions reused, one run at a time, vehicles as route trips, seated students always included, first day from tomorrow, stale detection by fingerprint, stopping unneeded routes and naming new ones after the bus, fuel figure, percentages only for the same students, no attempt to keep students on their bus, dotted straight lines when OSRM cannot draw, and diagnostics kept apart from the evaluation.

## 10. Commits

All local, nothing pushed:

| Commit | Content |
|---|---|
| `4ec3ad0` | Preparation: late-start test, services journal, M1 proposal |
| `619103c` | Evaluation scenarios registered before any run |
| `3cc304e` | Baseline `naive 1.0.0`, optimiser `bell-cvrp 1.0.0`, checks and evaluation script, before the first run |
| The commit of this report | Application, page, tests, evaluation results, documents and screenshots |

## 11. Plan for Phase 9: ETA model

| Part | Content |
|---|---|
| Training | LightGBM on the Phase 7 datasets, split by whole days as written |
| Comparison | Against the shared ETA baseline of Phase 5 on the test days, with the metrics of [04, section 4](04-ai-integration-contract.md#4-model-training-and-evaluation), registered before training |
| Service | `/eta` in Python with the model version; Node.js falls back to the baseline when the model is missing or slow |
| Honesty | Trained and tested on simulated data only; no claim about real roads |

Phase 9 starts only after your approval.
