"""
Cluster first, route second, then balance (Phase 8.1, revised-method.json, configuration I7). Diagnostic only.

1. Sectors: the stops in compass order around the school, cut into one sector per bus with equal numbers of stops,
   from every 5th starting stop.
2. Each sector routed for one bus by OR-Tools (no turning at stops, the measure of problem.headings).
3. Balance: the end stop of the longest route's sector moves to the neighbouring sector while the longest route
   gets shorter.
4. The most balanced plan starts OR-Tools on the whole problem, minimising the longest route.

A plan whose routes are all within the limit and within their seats is a plan; anything else proves nothing.

    python -m evaluation.clusters <request.json> <out.json> [route seconds] [final seconds]
"""

import dataclasses
import json
import sys
import time

from optimization.baseline import bearing
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem, headings
from optimization.solver import _model, _parameters, _routes


def minutes(seconds):
    return round(seconds / 60, 1)


def duration(problem, vehicle, sequence):
    taken = headings(problem, vehicle, sequence)
    return float("inf") if taken is None else taken[2] + sum(g.service_seconds for g in sequence)


def route_one(problem, groups, vehicle, seconds):
    """The quickest order for one bus through these stops: OR-Tools on the stops alone, time limit relaxed."""
    local = [dataclasses.replace(g, index=k) for k, g in enumerate(groups)]
    relaxed = dataclasses.replace(vehicle, limit_seconds=vehicle.limit_seconds * 10)
    sub = dataclasses.replace(problem, groups=local, vehicles=[relaxed])
    manager, routing, owner, _ = _model(sub)
    # Cost by time: the limit is about time.
    routing.GetDimensionOrDie("Time").SetGlobalSpanCostCoefficient(100)
    solution = routing.SolveWithParameters(_parameters("PATH_CHEAPEST_ARC", seconds))
    if solution is None:
        return None, float("inf")
    found = _routes(sub, manager, routing, solution, owner).get(vehicle.vehicle_id, [])
    order = [groups[g.index] for g in found]
    if len(order) != len(groups):
        return None, float("inf")
    return order, duration(problem, vehicle, order)


def main():
    source, target = sys.argv[1], sys.argv[2]
    route_seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 2
    final_seconds = float(sys.argv[4]) if len(sys.argv) > 4 else 300
    problem = build_problem(OptimisationRequest.model_validate(json.load(open(source, encoding="utf-8"))))
    vehicles = sorted(problem.vehicles, key=lambda v: -v.capacity)
    k = len(vehicles)
    limit = min(v.limit_seconds for v in vehicles)
    ordered = sorted(problem.groups, key=lambda g: (bearing(problem, g), g.stop_id))
    n = len(ordered)
    started = time.perf_counter()
    log = []

    def plan_of(sizes, start):
        cut, sectors = start, []
        for size in sizes:
            sectors.append([ordered[(cut + i) % n] for i in range(size)])
            cut += size
        routes = [route_one(problem, s, v, route_seconds) for s, v in zip(sectors, vehicles)]
        return sectors, routes

    best = None
    for start in range(0, n, 5):
        sizes = [n // k + (1 if i < n % k else 0) for i in range(k)]
        sectors, routes = plan_of(sizes, start)
        longest = max(t for _, t in routes)
        log.append({"start": start, "minutes": [minutes(t) for _, t in routes]})
        if best is None or longest < best[0]:
            best = (longest, start, sizes, sectors, routes)
    print(json.dumps({"sectorsBest": minutes(best[0]), "start": best[1]}), flush=True)

    # Balance: move one end stop of the longest sector to the shorter neighbour, while it helps.
    longest, start, sizes, sectors, routes = best
    for _ in range(60):
        worst = max(range(k), key=lambda i: routes[i][1])
        tried = False
        for move in ("end", "first"):
            # Sectors are contiguous in compass order from "start"; sector 0 follows sector k-1.
            new_sizes, new_start = list(sizes), start
            new_sizes[worst] -= 1
            if move == "end":  # its last stop to the next sector
                new_sizes[(worst + 1) % k] += 1
                if worst == k - 1:
                    new_start = (start - 1) % n
            else:  # its first stop to the previous sector
                new_sizes[(worst - 1) % k] += 1
                if worst == 0:
                    new_start = (start + 1) % n
            candidate_sectors, candidate_routes = plan_of(new_sizes, new_start)
            candidate = max(t for _, t in candidate_routes)
            if candidate < longest - 1:
                longest, start, sizes, sectors, routes = candidate, new_start, new_sizes, candidate_sectors, candidate_routes
                tried = True
                break
        if not tried:
            break
    balanced = {"minutes": sorted(minutes(t) for _, t in routes), "sizes": sizes}
    print(json.dumps({"balanced": balanced}), flush=True)

    # Whole problem from this start, minimising the longest route (limit relaxed so the start is accepted).
    relaxed = dataclasses.replace(problem, vehicles=[dataclasses.replace(v, limit_seconds=v.limit_seconds * 2) for v in problem.vehicles])
    manager, routing, owner, first_of = _model(relaxed)
    routing.GetDimensionOrDie("Time").SetGlobalSpanCostCoefficient(1000)
    parameters = _parameters("PARALLEL_CHEAPEST_INSERTION", final_seconds)
    routing.CloseModelWithParameters(parameters)
    by_vehicle = {v.vehicle_id: order for v, (order, _) in zip(vehicles, routes)}
    starts = []
    for v in problem.vehicles:
        order = by_vehicle[v.vehicle_id]
        nodes = headings(problem, v, order)[0]
        starts.append([manager.NodeToIndex(first_of[g.index][g.nodes.index(m)]) for g, m in zip(order, nodes)])
    initial = routing.ReadAssignmentFromRoutes(starts, True)
    final = None
    if initial is not None:
        solution = routing.SolveFromAssignmentWithParameters(initial, parameters)
        if solution is not None:
            found = _routes(relaxed, manager, routing, solution, owner)
            vehicle = {v.vehicle_id: v for v in problem.vehicles}
            times = {vid: duration(problem, vehicle[vid], seq) for vid, seq in found.items()}
            seats = {vid: sum(g.size for g in seq) <= vehicle[vid].capacity for vid, seq in found.items()}
            placed = sum(len(seq) for seq in found.values())
            final = {
                "minutes": sorted(minutes(t) for t in times.values()),
                "placed": placed,
                "withinLimit": all(t <= limit + 0.5 for t in times.values()),
                "withinSeats": all(seats.values()),
                "routes": {vid: [g.stop_id for g in seq] for vid, seq in found.items()},
            }
    out = {
        "configuration": "I7",
        "routeSeconds": route_seconds,
        "finalSeconds": final_seconds,
        "limitMinutes": minutes(limit),
        "sectors": log,
        "sectorsBestLongest": minutes(best[0]),
        "balanced": balanced,
        "final": final,
        "found": bool(final and final["placed"] == n and final["withinLimit"] and final["withinSeats"]),
        "seconds": round(time.perf_counter() - started),
    }
    print(json.dumps({k2: v for k2, v in out.items() if k2 not in ("sectors",)} | {"final": final and {x: final[x] for x in final if x != "routes"}}))
    json.dump(out, open(target, "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main()
