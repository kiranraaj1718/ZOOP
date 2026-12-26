# Phase 8.1 optimisation evaluation: a bus does not turn round at a stop

A new experiment, reported apart from the original evaluation of Phase 8 ([phase-8-evaluation.md](phase-8-evaluation.md)), which stays as it was. Same registered scenarios, same data, same baseline rules (naive 1.0.0). What changed is the measure, for every plan alike: each stop is a node for each direction a bus can pass it in on its road, so a route is measured as the road calculation for publishing measures it (OSRM route, which does not turn round at a stop). Optimiser bell-cvrp 1.1.0.

Scenarios registered on 2026-12-19 ([scenarios.json](../../ai-ml/evaluation/scenarios.json)), baseline naive 1.0.0. Solver time limit 30 s, 3 repetitions of the acceptance scenarios. Distances are road distances from OSRM; times include the traffic factor 1.25 and 45 s at each stop. Fuel is not part of the evaluation.

## Acceptance

**Not decided.** No results yet for chennai

Totals over all acceptance scenarios are shown only when every comparison is fair; otherwise they would add up unlike things.

| Repetition | Fair in every scenario | Baseline total (km) | Optimiser total (km) | Saving |
|---|---|---:|---:|---:|

For information only, not the registered criterion: the same totals over the fair comparisons alone.

| Repetition | Fair comparisons | Baseline (km) | Optimiser (km) | Saving | Not fair |
|---|---|---:|---:|---:|---|

## Coimbatore

Run on 2026-12-19 18:33 UTC. Road matrix of 161 places (312 nodes; 9 stops passable in one direction only) in 1.0 s. Data: stops e50f8ddb9404, students b279f436c38f, buses 7898bfa34f6f.

| Scenario | # | Students / locations / buses (seats) | Status | Baseline | Baseline km | Optimiser km | Distance saving | Time saving | Buses used B / O | Solver s | Baseline s | Checks |
|---|---|---|---|---|---:|---:|---:|---:|---|---:|---:|---|
| full-morning | 1 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 2 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-morning | 3 | 947 / 152 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 455.9 | 382.8 | 16.0 % | 11.0 % | 19 / 19 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 1 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 370.2 | 10.8 % | 7.2 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 2 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 370.2 | 10.8 % | 7.2 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| full-evening | 3 | 892 / 155 / 20 of 20 (1100) | FEASIBLE | FEASIBLE (sweep) | 415.1 | 370.2 | 10.8 % | 7.2 % | 17 / 18 | 30.1 | 0.1 | Both pass, same students |
| five-buses-morning | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 683.9 | – | – | – | 3 / – | 30.2 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-morning | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 683.9 | – | – | – | 3 / – | 30.2 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-morning | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 683.9 | – | – | – | 3 / – | 30.1 | 0.4 | Neither has a plan that keeps every rule |
| five-buses-evening | 1 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 666.6 | – | – | – | 3 / – | 30.2 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-evening | 2 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 666.6 | – | – | – | 3 / – | 30.2 | 0.5 | Neither has a plan that keeps every rule |
| five-buses-evening | 3 | 150 / 150 / 5 of 5 (280) | NO_SOLUTION_FOUND | NOT_FOUND (packing) | 666.6 | – | – | – | 3 / – | 30.2 | 0.5 | Neither has a plan that keeps every rule |
| tight-capacity-morning | 1 | 947 / 152 / 18 of 18 (990) | FEASIBLE | FEASIBLE (sweep) | 476.5 | 399.2 | 16.2 % | 11.3 % | 18 / 18 | 30.1 | 0.1 | Both pass, same students |
| unavailable-buses-morning | 1 | 947 / 152 / 18 of 20 (990) | FEASIBLE | FEASIBLE (sweep) | 476.5 | 399.2 | 16.2 % | 11.3 % | 18 / 18 | 30.1 | 0.1 | Both pass, same students |
| too-few-seats-morning | 1 | 947 / 152 / 10 of 10 (550) | INFEASIBLE | INFEASIBLE | – | – | – | – | – / – | 0.0 | 0.1 | – |

Reasons given:

- five-buses-morning #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-morning #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #1: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #2: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- five-buses-evening #3: NO_SOLUTION_FOUND: No plan was found within the time limit. A plan may still exist: try again with more time
- too-few-seats-morning #1: TOO_FEW_SEATS: 947 students and 550 seats: 397 more seats are needed

Every route of both plans calculated again as publishing does (OSRM route, no turning at stops): 309 routes, 18 over the limit of their scenario, 0 without a road shape. Largest difference from the measure of the checks: 5.0 s and 159.5 m.

The baseline is not shorter in any fair comparison.

