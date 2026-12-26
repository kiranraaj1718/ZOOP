# Phase 8.1 optimisation evaluation: a bus does not turn round at a stop

A new experiment, reported apart from the original evaluation of Phase 8 ([phase-8-evaluation.md](phase-8-evaluation.md)), which stays as it was. Same registered scenarios, same data, same baseline rules (naive 1.0.0). What changed is the measure, for every plan alike: each stop is a node for each direction a bus can pass it in on its road, so a route is measured as the road calculation for publishing measures it (OSRM route, which does not turn round at a stop). Optimiser bell-cvrp 1.1.0.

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
| 1 | 4 of 8 | 1844.2 | 1631.6 | 11.5 % | coimbatore five-buses-morning, coimbatore five-buses-evening, chennai five-buses-morning, chennai five-buses-evening |
| 2 | 4 of 8 | 1844.2 | 1631.6 | 11.5 % | coimbatore five-buses-morning, coimbatore five-buses-evening, chennai five-buses-morning, chennai five-buses-evening |
| 3 | 4 of 8 | 1844.2 | 1631.3 | 11.5 % | coimbatore five-buses-morning, coimbatore five-buses-evening, chennai five-buses-morning, chennai five-buses-evening |

## Coimbatore

Run on 2026-12-20 06:28 UTC. Road matrix of 161 places (312 nodes; 9 stops passable in one direction only) in 1.0 s. Data: stops e50f8ddb9404, students b279f436c38f, buses 7898bfa34f6f.

| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |
|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| full-morning | 1 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 2 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 3 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 1 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 369.8 | 10.9 % | 6.9 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 2 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 369.8 | 10.9 % | 6.9 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 3 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 369.8 | 10.9 % | 6.9 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| five-buses-morning | 1 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 683.9 | 336.5 | – | – | 3 / 5 | 30.1 | 0.5 | The baseline has no plan that keeps every rule |
| five-buses-morning | 2 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 683.9 | 336.6 | – | – | 3 / 5 | 30.1 | 0.7 | The baseline has no plan that keeps every rule |
| five-buses-morning | 3 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 683.9 | 336.6 | – | – | 3 / 5 | 30.2 | 1.4 | The baseline has no plan that keeps every rule |
| five-buses-evening | 1 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 666.6 | 322.8 | – | – | 3 / 5 | 30.1 | 0.9 | The baseline has no plan that keeps every rule |
| five-buses-evening | 2 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 666.6 | 322.8 | – | – | 3 / 5 | 30.2 | 0.8 | The baseline has no plan that keeps every rule |
| five-buses-evening | 3 | 150 / 150 / 5 of 5 (280) | FEASIBLE | NOT_FOUND (packing) | 666.6 | 322.8 | – | – | 3 / 5 | 30.1 | 0.9 | The baseline has no plan that keeps every rule |
| tight-capacity-morning | 1 | 947 / 152 / 18 of 18 (990) | FEASIBLE | FEASIBLE (sweep) | 476.5 | 400.4 | 16.0 % | 11.8 % | 18 / 18 | 30.1 | 0.1 | Both pass, same students |
| unavailable-buses-morning | 1 | 947 / 152 / 18 of 20 (990) | FEASIBLE | FEASIBLE (sweep) | 476.5 | 400.4 | 16.0 % | 11.8 % | 18 / 18 | 30.1 | 0.1 | Both pass, same students |
| too-few-seats-morning | 1 | 947 / 152 / 10 of 10 (550) | INFEASIBLE | INFEASIBLE | – | – | – | – | – / – | 0.0 | 0.1 | – |

Reasons given:

- too-few-seats-morning #1: TOO_FEW_SEATS: 947 students and 550 seats: 397 more seats are needed

Every route calculated again as publishing does (OSRM route, no turning at stops). Plans that pass the checks: 22 plans, 321 routes, 0 over the limit of their scenario, 0 without a road shape; largest difference from the measure of the checks 5.0 s and 160.4 m. Plans that already break a rule (baseline by packing): 6, 18 of 18 routes over the limit.

The baseline is not shorter in any fair comparison.

## Chennai

Run on 2026-12-20 06:56 UTC. Road matrix of 161 places (307 nodes; 14 stops passable in one direction only) in 0.9 s. Data: stops 358838ee0d30, students 37b878f92c6b, buses a3e9b03af6f9.

| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |
|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| full-morning | 1 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 498.7 | 430.3 | 13.7 % | 9.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 2 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 498.7 | 430.3 | 13.7 % | 9.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 3 | 949 / 150 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 498.7 | 430.3 | 13.7 % | 9.0 % | 19 / 19 | 30.2 | 0.2 | Both pass, same students |
| full-evening | 1 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 474.5 | 448.8 | 5.4 % | 4.3 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 2 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 474.5 | 448.8 | 5.4 % | 4.3 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 3 | 892 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 474.5 | 448.5 | 5.5 % | 5.5 % | 17 / 18 | 30.2 | 0.3 | Both pass, same students |
| five-buses-morning | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 650.2 | – | – | – | 3 / – | 30.2 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-morning | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 650.2 | – | – | – | 3 / – | 30.3 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-morning | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 650.2 | – | – | – | 3 / – | 30.3 | 1.3 | Neither has a plan that keeps every rule |
| five-buses-evening | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 656.4 | – | – | – | 3 / – | 30.1 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-evening | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 656.4 | – | – | – | 3 / – | 30.1 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-evening | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 656.4 | – | – | – | 3 / – | 30.2 | 1.5 | Neither has a plan that keeps every rule |
| tight-capacity-morning | 1 | 949 / 150 / 18 of 18 (990) | FEASIBLE | NOT_FOUND (packing) | 1366.9 | 439.4 | – | – | 18 / 18 | 30.1 | 0.1 | The baseline has no plan that keeps every rule |
| unavailable-buses-morning | 1 | 949 / 150 / 18 of 20 (990) | FEASIBLE | NOT_FOUND (packing) | 1366.9 | 439.4 | – | – | 18 / 18 | 30.1 | 0.1 | The baseline has no plan that keeps every rule |
| too-few-seats-morning | 1 | 949 / 150 / 10 of 10 (550) | INFEASIBLE | INFEASIBLE | – | – | – | – | – / – | 0.0 | 0.1 | – |

Reasons given:

- five-buses-morning #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- too-few-seats-morning #1: TOO_FEW_SEATS: 949 students and 550 seats: 399 more seats are needed

Every route calculated again as publishing does (OSRM route, no turning at stops). Plans that pass the checks: 14 plans, 255 routes, 0 over the limit of their scenario, 0 without a road shape; largest difference from the measure of the checks 21.0 s and 165.9 m. Plans that already break a rule (baseline by packing): 8, 48 of 54 routes over the limit.

The baseline is not shorter in any fair comparison.

