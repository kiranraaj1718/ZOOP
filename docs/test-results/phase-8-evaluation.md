# Phase 8 optimisation evaluation

Scenarios registered on 2026-12-19 ([scenarios.json](../../ai-ml/evaluation/scenarios.json)), baseline naive 1.0.0. Solver time limit 30 s, 3 repetitions of the acceptance scenarios. Distances are road distances from OSRM; times include the traffic factor 1.25 and 45 s at each stop. Fuel is not part of the evaluation.

## Acceptance

**Not met.** Not lower in every repetition, or a comparison was not fair

Totals over all acceptance scenarios are shown only when every comparison is fair; otherwise they would add up unlike things.

| Repetition | Fair in every scenario | Baseline total (km) | Optimiser total (km) | Saving |
|---|---|---:|---:|---:|
| 1 | No | – | – | – |
| 2 | No | – | – | – |
| 3 | No | – | – | – |

For information only, not the registered criterion: the same totals over the fair comparisons alone.

| Repetition | Fair comparisons | Baseline (km) | Optimiser (km) | Saving | Not fair |
|---|---|---:|---:|---:|---|
| 1 | 5 of 8 | 2122.3 | 1869.0 | 11.9 % | coimbatore five-buses-morning, chennai five-buses-morning, chennai five-buses-evening |
| 2 | 5 of 8 | 2122.3 | 1866.5 | 12.1 % | coimbatore five-buses-morning, chennai five-buses-morning, chennai five-buses-evening |
| 3 | 5 of 8 | 2122.3 | 1868.7 | 11.9 % | coimbatore five-buses-morning, chennai five-buses-morning, chennai five-buses-evening |

## Coimbatore

Run on 2026-12-19 14:56 UTC. Road matrix of 161 places in 0.6 s. Data: stops e50f8ddb9404, students b279f436c38f, buses 7898bfa34f6f.

| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |
|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| full-morning | 1 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 444.2 | 380.4 | 14.4 % | 10.5 % | 18 / 18 | 30.1 | 0.2 | Both pass, same students |
| full-morning | 2 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 444.2 | 380.4 | 14.4 % | 10.5 % | 18 / 18 | 30.0 | 0.2 | Both pass, same students |
| full-morning | 3 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 444.2 | 380.4 | 14.4 % | 10.5 % | 18 / 18 | 30.1 | 0.4 | Both pass, same students |
| full-evening | 1 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 394.1 | 358.0 | 9.2 % | 6.0 % | 17 / 18 | 30.0 | 0.2 | Both pass, same students |
| full-evening | 2 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 394.1 | 357.6 | 9.3 % | 6.1 % | 17 / 18 | 30.0 | 0.2 | Both pass, same students |
| full-evening | 3 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 394.1 | 358.9 | 8.9 % | 6.0 % | 17 / 18 | 30.1 | 0.2 | Both pass, same students |
| five-buses-morning | 1 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 628.9 | 304.5 | – | – | 3 / 5 | 30.1 | 0.8 | The baseline has no plan that keeps every rule |
| five-buses-morning | 2 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 628.9 | 304.5 | – | – | 3 / 5 | 30.0 | 0.3 | The baseline has no plan that keeps every rule |
| five-buses-morning | 3 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 628.9 | 306.9 | – | – | 3 / 5 | 30.0 | 0.5 | The baseline has no plan that keeps every rule |
| five-buses-evening | 1 | 150 / 150 / 5 of 5 (280) | FEASIBLE | FEASIBLE (sweep) | 338.1 | 303.9 | 10.1 % | 6.6 % | 5 / 5 | 30.1 | 0.8 | Both pass, same students |
| five-buses-evening | 2 | 150 / 150 / 5 of 5 (280) | FEASIBLE | FEASIBLE (sweep) | 338.1 | 303.9 | 10.1 % | 6.6 % | 5 / 5 | 30.0 | 0.4 | Both pass, same students |
| five-buses-evening | 3 | 150 / 150 / 5 of 5 (280) | FEASIBLE | FEASIBLE (sweep) | 338.1 | 303.9 | 10.1 % | 6.6 % | 5 / 5 | 30.0 | 0.5 | Both pass, same students |
| tight-capacity-morning | 1 | 947 / 152 / 18 of 18 (990) | FEASIBLE | FEASIBLE (sweep) | 450.6 | 383.6 | 14.9 % | 10.1 % | 18 / 18 | 30.0 | 0.1 | Both pass, same students |
| unavailable-buses-morning | 1 | 947 / 152 / 18 of 20 (990) | FEASIBLE | FEASIBLE (sweep) | 450.6 | 387.1 | 14.1 % | 10.5 % | 18 / 18 | 30.1 | 0.1 | Both pass, same students |
| too-few-seats-morning | 1 | 947 / 152 / 10 of 10 (550) | INFEASIBLE | INFEASIBLE | – | – | – | – | – / – | 0.0 | 0.2 | – |

Reasons given:

- too-few-seats-morning #1: TOO_FEW_SEATS: 947 students and 550 seats: 397 more seats are needed

The baseline is not shorter in any fair comparison.

## Chennai

Run on 2026-12-19 15:04 UTC. Road matrix of 161 places in 0.7 s. Data: stops 358838ee0d30, students 37b878f92c6b, buses a3e9b03af6f9.

| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |
|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| full-morning | 1 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 490.6 | 412.9 | 15.8 % | 10.4 % | 19 / 19 | 30.1 | 0.2 | Both pass, same students |
| full-morning | 2 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 490.6 | 410.8 | 16.3 % | 10.3 % | 19 / 19 | 30.0 | 0.1 | Both pass, same students |
| full-morning | 3 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 490.6 | 411.7 | 16.1 % | 10.2 % | 19 / 19 | 30.1 | 0.2 | Both pass, same students |
| full-evening | 1 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.3 | 413.8 | 9.1 % | 6.8 % | 17 / 17 | 30.0 | 0.2 | Both pass, same students |
| full-evening | 2 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.3 | 413.8 | 9.1 % | 6.8 % | 17 / 17 | 30.0 | 0.2 | Both pass, same students |
| full-evening | 3 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.3 | 413.8 | 9.1 % | 6.8 % | 17 / 17 | 30.0 | 0.1 | Both pass, same students |
| five-buses-morning | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 677.4 | – | – | – | 3 / – | 30.1 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-morning | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 677.4 | – | – | – | 3 / – | 30.1 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-morning | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 677.4 | – | – | – | 3 / – | 30.1 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-evening | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 670.2 | – | – | – | 3 / – | 30.1 | 0.6 | Neither has a plan that keeps every rule |
| five-buses-evening | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 670.2 | – | – | – | 3 / – | 30.1 | 0.6 | Neither has a plan that keeps every rule |
| five-buses-evening | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 670.2 | – | – | – | 3 / – | 30.1 | 0.6 | Neither has a plan that keeps every rule |
| tight-capacity-morning | 1 | 949 / 150 / 18 of 18 (990) | FEASIBLE | NOT_FOUND (packing) | 1356.9 | 427.9 | – | – | 18 / 18 | 30.0 | 0.1 | The baseline has no plan that keeps every rule |
| unavailable-buses-morning | 1 | 949 / 150 / 18 of 20 (990) | FEASIBLE | NOT_FOUND (packing) | 1356.9 | 427.9 | – | – | 18 / 18 | 30.0 | 0.1 | The baseline has no plan that keeps every rule |
| too-few-seats-morning | 1 | 949 / 150 / 10 of 10 (550) | INFEASIBLE | INFEASIBLE | – | – | – | – | – / – | 0.0 | 0.2 | – |

Reasons given:

- five-buses-morning #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- too-few-seats-morning #1: TOO_FEW_SEATS: 949 students and 550 seats: 399 more seats are needed

The baseline is not shorter in any fair comparison.

