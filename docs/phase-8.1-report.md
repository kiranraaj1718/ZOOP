# Phase 8.1 report: no turning at stops, unsuccessful scenarios and approval

**Date:** 20 December 2026. **Started from:** local commit `d0e0104`. **State:** complete, waiting for approval. Phase 9 has not been started.

## 1. Result

The Phase 4 rule now applies everywhere: a bus cannot be assumed to turn round at a stop. The baseline, the optimiser, the checks, the review page and publishing all measure a route the same way. A proposal can be approved only when publishing's own calculation (OSRM route plus timetable) puts every route within the time limit and every route has a road shape.

**The registered acceptance criterion is still not met.** It requires a fair comparison in all 8 acceptance comparisons of each repetition. Only 4 of 8 are fair. In those 4, the optimiser is shorter every time: 1,844.2 km against 1,631.6 km, an 11.5 % saving, in all three repetitions. The other 4 are the five-bus scenarios. In Coimbatore, the optimiser now finds valid plans for both directions but the baseline does not. In Chennai, neither finds one, and nothing proves that no plan exists. Section 5 gives the evidence. Section 9 proposes a revised evaluation method, which needs your approval and has not been applied.

| Check | Result |
|---|---|
| Lint and formatting | Clean |
| Scripts | 22 of 22 passed |
| Backend, on the project's MongoDB | 1,244 passed, 1 skipped (needs a real Redis, which stays switched off) |
| Frontend | 59 of 59 passed |
| Python service | 56 of 56 passed |
| Browser, Chennai | 158 passed, 4 skipped, 0 failed |
| Browser, Coimbatore | 156 passed, 4 skipped, 2 failed (section 7); the failing spec passed 27 of 27 when run again |
| Map tiles in browser tests | Served locally; no request goes to openstreetmap.org |
| Approval demonstration, simulation database | Coimbatore 24 of 24 checks, Chennai 23 of 23 |
| Capacity violations, every plan that passes the checks | 0 |
| Routes over the limit by the publishing calculation | 0 of 576 (321 Coimbatore, 255 Chennai) |
| Records from before the phase | 72,657 compared by ID, none missing |
| **Registered evaluation, both cities** | **Not met** ([phase-8.1-evaluation.md](test-results/phase-8.1-evaluation.md)) |

All results come from simulated data.

## 2. The corrected routing method

### What was wrong

In Phase 8, the optimiser and the baseline worked on one point per stop. A route could therefore come into a stop from one direction and leave in the opposite direction, which is a U-turn at the stop. Publishing calculates routes with OSRM, which does not turn round at via points. Phase 8 therefore approved routes on one measure and published them on another. On the hardest scenarios the difference decided whether a route met its time limit.

### What it is now

- **Headed stops (contract schema 1.2).** Each stop has one node for each direction a bus can pass it on its road. OSRM's route from the stop to the school gives the departure heading and the snapped point. The stop gets a node for that heading and a node for the opposite heading. The matrix is requested from OSRM `table` with those bearings. The opposite direction is kept only if OSRM snaps it to within 3 m of the same point. This drops the far side of one-way and divided roads: 9 such stops in Coimbatore and 14 in Chennai. Above 400 nodes the table is requested in blocks of rows.
- **One measure, two independent implementations.** For a given order of stops, a dynamic programme chooses the direction at each stop, quickest first and shortest second, and includes the last leg to the school. Python (`headings` in [problem.py](../ai-ml/optimization/problem.py)) and Node.js (`measureRoute` in [optimisationCheck.js](../backend/src/services/optimisationCheck.js)) each implement it, and tests check both against brute force.
- **Optimiser `bell-cvrp 1.1.0`.** It has one routing node per direction. Each stop must be served through exactly one of its nodes, and a student may be left out only where the request allows it. A solution that leaves anyone out when that is not allowed is discarded and reported as NO_SOLUTION_FOUND, never as a plan.
- **Each bus's own traffic factor.** Each bus is measured with its own route's traffic buffer (`1 + bufferPercent/100`). Phase 8 used one factor for the whole request.
- **Baseline `naive 1.0.0`, rules unchanged.** The code changed only in how it reads a stop with two directions: it takes the nearer node as the next stop, and the first morning stop leaves in the direction shortest to the school. With one node per stop the result is identical. Run with the original method, it reproduces the committed Phase 8 results exactly in all 7 scenarios of both cities. **This reading needs your confirmation** (section 8).
- **Publishing check before approval.** Every proposed route is calculated again as publishing will calculate it: OSRM route through the stops, then the timetable with the route's buffer and dwell. Each route records its difference from the optimiser's measure. Approval is refused if any route is over the limit or has no road shape. The review page states the result in words.

### How close the two calculations are

OSRM chooses directions at via points by its own routing weight, which the `table` service does not report. Across all valid evaluation plans, the largest difference between publishing and the checks' measure was 5.0 s and 160.4 m in Coimbatore and 21.0 s and 165.9 m in Chennai. Almost every route agreed to 0.0 s. When the measured directions are passed to OSRM as bearings, it reproduces the measure exactly. This difference cannot let an over-limit route through, because the approval decision uses publishing's own figure.

## 3. Evaluation results

### 3.1 Original evaluation (Phase 8), unchanged

The original evaluation stays in [phase-8-evaluation.md](test-results/phase-8-evaluation.md) and was not rerun or edited. Its verdict was **not met**: 5 of 8 comparisons fair, savings of 8.9 % to 16.3 % in those 5.

### 3.2 New experiment: the same scenarios with no turning at stops

This run is a separate experiment with its own report: [phase-8.1-evaluation.md](test-results/phase-8.1-evaluation.md), raw data in [results/phase-8.1](../ai-ml/evaluation/results/phase-8.1/). It uses the scenarios registered on 19 December, the same data and the same baseline rules. The solver limit is 30 s and the acceptance scenarios have 3 repetitions.

| City | Scenario | Baseline (km) | Optimiser (km) | Saving | Comparison |
|---|---|---:|---:|---:|---|
| Coimbatore | full-morning | 455.9 | 382.8 | 16.0 % | Fair, every repetition |
| Coimbatore | full-evening | 415.1 | 369.8 | 10.9 % | Fair, every repetition |
| Coimbatore | five-buses-morning | no valid plan | 336.5–336.6 | – | Not fair: baseline NOT_FOUND |
| Coimbatore | five-buses-evening | no valid plan | 322.8 | – | Not fair: baseline NOT_FOUND |
| Coimbatore | tight capacity / unavailable buses | 476.5 | 400.4 | 16.0 % | Fair |
| Coimbatore | too few seats | INFEASIBLE | INFEASIBLE | – | Both prove it |
| Chennai | full-morning | 498.7 | 430.3 | 13.7 % | Fair, every repetition |
| Chennai | full-evening | 474.5 | 448.5–448.8 | 5.4–5.5 % | Fair, every repetition |
| Chennai | five-buses-morning | no valid plan | NO_SOLUTION_FOUND | – | Neither has a plan |
| Chennai | five-buses-evening | no valid plan | NO_SOLUTION_FOUND | – | Neither has a plan |
| Chennai | tight capacity / unavailable buses | no valid plan | 439.4 | – | Baseline NOT_FOUND |
| Chennai | too few seats | INFEASIBLE | INFEASIBLE | – | Both prove it |

"No valid plan" means the baseline's packing fallback placed everyone but broke the time limit. For example, in Chennai five-buses it produced 650.2 km and 656.4 km plans on 3 buses. These plans are reported and never counted. The baseline is not shorter in any fair comparison.

**Publishing check over all valid plans:** 36 plans and 576 routes, 0 over the limit, 0 without a road shape, 0 capacity violations. The 14 baseline packing plans that already break the time limit also break it when publishing calculates them (66 of 72 routes).

**First aligned run, kept as evidence.** The first version of the solver made every stop's choice of direction a hard constraint. It found no first solution for the five-bus scenarios even at 300 s. That run is in [results/phase-8.1-first-run](../ai-ml/evaluation/results/phase-8.1-first-run/). The penalty form in section 2 replaced it. It is the same model, but the search can start from incomplete plans. Any final plan that leaves a student out is still refused.

## 4. Acceptance status

**Not met** under the registered criterion, both by the original measure and by the corrected one. I did not change the baseline, the scenarios, the time limit or the criterion after seeing the results.

## 5. The five-bus scenarios: proven infeasible, or not found?

**Nothing is proven infeasible.** Every "no plan" in these scenarios is a failure to find a plan, not a proof that none exists. The evidence comes from [diagnose.py](../ai-ml/evaluation/diagnose.py), output in `results/phase-8.1/diagnostics-<city>.json`.

| Question | Coimbatore | Chennai |
|---|---|---|
| Capacity: 150 students, 280 seats | Fits, exact packing found | Fits, exact packing found |
| Lower bound on the total route time (min-cost flow relaxation) against 5 buses × 180 min = 900 min | Morning 636.1, evening 626.5 of 900 min | Morning 756.5–756.9, evening 748.3–748.7 of 900 min |
| Proven infeasible? | No: bound well below 900 | No: bound below 900, but with only ~16 % slack |
| Baseline sweeps (every start, both turns) with the aligned measure | Every sweep needs 6–7 buses | Every sweep needs 6–7 buses |
| Optimiser, aligned measure | Found: morning 326.3–350.9 km, evening 313.8–327.0 km depending on time and strategy | Not found at 30, 120 or 300 s, with any first-solution strategy, from the packing start, or with cost by time; the best attempts leave 3–8 stops out |

**Note on the bound.** The five-bus scenarios were registered with a limit of 180 minutes per route, because 30 stops per bus cannot be driven in 90 minutes. The relaxation gives a lower bound on the total time of all routes together: driving with the traffic factor, plus 45 s at each stop (112.5 min). If the bound exceeded 5 × 180 = 900 minutes, the scenario would be proven infeasible. It does not exceed 900 in any case. The bound is not tight: it allows any split of time between buses, so being below 900 does not show that a plan exists.

**Analysis.**

- **Capacity** is not the cause. 280 seats for 150 students fits easily.
- **Geography.** The 150 stops of each scenario are spread across the whole city. Chennai's stops are further from the school on average and lie along a long coastal north–south spread, so the five routes need a larger share of the available time (lower bound 84 % of the budget against 70 % in Coimbatore). One-way roads add to this: 14 one-way stops in Chennai against 9 in Coimbatore.
- **Student grouping.** Each stop's students must ride the same bus, so groups cannot be split across buses to balance time.
- **Duration limit.** The 180-minute limit, not the seats, is what binds. Removing U-turns at stops adds detours, and in Chennai that pushes the five routes close to the limit.
- **Baseline.** The sweep fills buses by seats in compass order and closes a bus when time runs out, so under the aligned measure every sweep needs a sixth bus. Its packing fallback ignores time when ordering, so its plans break the limit. These are limits of the registered rules, which I did not change.
- **Solver performance.** In Coimbatore the solver finds plans in 30 s and improves them with more time (336.5 → 326.3 km at 300 s). In Chennai, every setting tried left stops out. The gap between the lower bound and the budget leaves room for a plan, so this is a search failure, not a proof.

**Conclusion.** Coimbatore five-buses is feasible, and the optimiser shows it. Chennai five-buses is undecided: no plan was found and none was proven impossible. Settling it would need an exact or much longer search (for example a set-partitioning model over generated routes). That is new work beyond what Phase 8.1 asked for, and I did not start it.

## 6. Approval evidence, simulation database only

[demo-optimisation-approval.mjs](../scripts/demo-optimisation-approval.mjs) runs the full process through the API with simulation logins against `bell_sim`. It creates its own `E2E DEMO-…` school with 3 buses (30, 30 and 20 seats), 3 drivers, 12 copied stops, two deliberately poor routes and 24 students, 12 already seated. A driver starts one route's trip before the optimisation runs.

| Step | Coimbatore | Chennai |
|---|---|---|
| Optimise and compare with the routes in force and the baseline | Fair comparison, 18.2 % shorter | Fair comparison, 20.6 % shorter |
| Capacity | 8/30, 2/30, 14/20 seats used | 2 buses used, within seats |
| Publishing check | Every route within the limit of 90 min, largest difference 1 s | Every route within the limit of 90 min, difference 0 s |
| Approval refused while a draft exists (DRAFT_EXISTS); nothing changed | Pass | Pass |
| Approval from tomorrow: new route versions published | Pass, including a new route for the spare bus | Pass |
| Previous versions kept and readable | Pass | Pass |
| Trip under way and today's seats untouched | Pass | Pass |
| Second approval of the same run refused | Pass | Pass |
| Audit entries written | Pass | Pass |
| Checks | 24 of 24 | 23 of 23 |

Evidence: [Coimbatore](test-results/phase-8.1-approval-demo-coimbatore.md), [Chennai](test-results/phase-8.1-approval-demo-chennai.md).

**Partial updates.** The approval writes routes, versions and seats in one MongoDB transaction. The integration tests already break it partway (Phase 8) and check that nothing is left behind. Those tests still pass, and the demonstration's refused approval left every record unchanged.

## 7. Tests

| Suite | Result | New in Phase 8.1 |
|---|---|---|
| Python | 56 passed | `TestNoTurningAtStops`: measure against brute force, cost of turning back, one direction per stop for optimiser and baseline, per-bus traffic, schema 1.2 equals 1.1 with single nodes, contract keeps versions apart, a plan leaving a stop out is NO_SOLUTION_FOUND |
| Backend | 1,244 passed, 1 skipped | Headed matrix, OSRM table in row blocks and with bearings, measure without turning, schema 1.2 requests, publishing check fields |
| Frontend | 59 passed | – |
| Scripts | 22 passed | Headed matrix cut for the evaluation |
| Browser, both cities, phone, tablet and desktop sizes | Chennai 158/4/0; Coimbatore 156/4/2 | Map tiles served locally (a 256 × 256 grey tile); the optimisation test checks the publishing-check text |

**The two Coimbatore browser failures.** Both came from one dashboard assertion that expects the registered-student count to match `/students (9|1,9|2,0)\d/`. The approval demonstration ran just before and its 24 `E2E DEMO` students were still present, so the page showed 2,100 and 2,125. After the demonstration's cleanup, `management.spec.js` passed 27 of 27. The test depends on how many students exist, and the demonstration and the browser run overlapped. It is not a product defect.

**An older defect fixed.** The backend and browser trip helpers put a test's school time no earlier than 03:00. Between midnight and about 02:00 IST this produced times in the past, and trip tests failed. The floor is removed and the time capped before midnight. The trip tests (71) and the full suite pass.

**Map tiles.** The browser tests no longer depend on openstreetmap.org. An automatic Playwright fixture answers every tile request with a locally generated tile and counts the requests. `E2E_MAP_TILES=online` switches the real tiles back on.

## 8. Remaining limitations

1. **Baseline reading of two-direction stops (needs your confirmation).** The baseline's rules are unchanged, but a two-direction stop must be read somehow. I chose the nearer direction as the next stop, and for the first morning stop the direction shortest to the school. With one direction per stop this is exactly the old behaviour (reproduced). If you prefer another reading, the aligned baseline results would change. The original results would not.
2. **OSRM's own direction choice.** Publishing can differ from the checks' measure by up to 21 s on a route. Approval uses publishing's figure, so no over-limit route can be approved. The difference is stored per route.
3. **Chennai five-buses is undecided.** See section 5.
4. **The first aligned run used a hard rule** that could not start a search. It is kept as evidence, not as a result.
5. **Browser counts depend on what else is in the simulation database.** The dashboard assertion should not run while the demonstration's students exist.
6. **The live audit log gained 9 entries (146 → 155) and the rate-limit collection 7.** These come from the existing browser tests' deliberately failed live logins, three per run. No other live record changed.

## 9. Proposed revised evaluation method (for your approval; not applied)

The registered criterion counts a scenario as failed when the baseline cannot produce a valid plan, even when the optimiser does. That measures the baseline's limits rather than the optimiser's. I propose the following. It would be registered and committed before any run:

1. **Comparable scenarios.** The baseline and the optimiser both produce plans that pass every check and the publishing check, with the same students. The criterion would be the optimiser's total distance lower in every repetition, as now.
2. **Baseline-has-no-plan scenarios.** The optimiser must either return a plan that passes every check and the publishing check, or a proven infeasibility (TOO_FEW_SEATS, or a lower bound above the time budget). NO_SOLUTION_FOUND counts as a failure, reported as such.
3. **Hard rules for every scenario:** zero capacity violations, zero routes over the limit by publishing's calculation, zero routes without a road shape, nobody left out unless the request allows it.
4. **Reporting:** totals for comparable scenarios only; the other group listed scenario by scenario; the original Phase 8 method reported alongside, unchanged.

Under this method, the current results would **still fail**, because of Chennai five-buses (NO_SOLUTION_FOUND, not proven). I do not propose dropping that scenario. To pass, it would need either a found plan or a proof, which needs new solver work (section 5). Please decide:

- (a) Approve the revised method as written.
- (b) Approve it and authorise further solver work on Chennai five-buses within Phase 8.1.
- (c) Keep the original criterion and accept Phase 8 / 8.1 as not met.

## 10. Restrictions kept

Redis switched off and not started. No Docker. No migration scripts. No database reset. No push, remote or deployment. Approval tests only on the simulation database. The `.env` file is back to Coimbatore exactly as before the phase. Nothing on port 27017 was touched. The original baseline, scenarios and Phase 8 results are unchanged.

## 11. Decisions made without explicit approval

- The baseline's reading of two-direction stops (section 8, item 1).
- The 3 m snapping tolerance for keeping a stop's opposite direction.
- Removing the 03:00 floor from the test helpers (a fix to the tests, not to the product).

These are recorded in [06-decisions.md, section 12](06-decisions.md).
