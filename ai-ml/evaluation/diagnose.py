"""
Diagnostics for the scenarios where a comparison was not fair (Phase 8.1). Not part of the registered evaluation:
nothing here changes a scenario, the baseline or the criterion. For one saved request it reports

- capacity: students, seats, buses;
- geography: driving times between the stops and the school, and to the nearest other stop;
- a lower bound on the total time, which proves infeasibility only if it is above what the buses have;
- the baseline sweep: how many buses each of its sweeps needs, and why;
- the optimiser at longer time limits and with other first solutions (OR-Tools is limited by time, so a plan
  that is not found in 30 s may be found in 120 s; that proves the problem feasible, never the reverse).

    python -m evaluation.diagnose <request.json> <out.json> [--solver 30,120,300] [--strategies 120]
"""

import json
import math
import statistics
import sys
import time

from ortools.constraint_solver import pywrapcp, routing_enums_pb2
from ortools.graph.python import min_cost_flow

from optimization.baseline import _Routes, _sweep, bearing, solve_baseline
from optimization.checks import pack
from optimization.contract import OptimisationRequest
from optimization.problem import SCHOOL, Vehicle, build_problem, to_plan
from optimization.solver import _model, _parameters, _routes


def minutes(seconds: float) -> float:
    return round(seconds / 60, 1)


def stop_time(problem, a, b) -> float:
    """The quickest drive between two stops (any of their directions), with the traffic factor; inf if none."""
    best = math.inf
    for n in a.nodes:
        for m in b.nodes:
            leg = problem.leg(n, m)
            if leg is not None:
                best = min(best, leg[1])
    return best


def school_time(problem, group, towards: bool) -> float:
    best = math.inf
    for n in group.nodes:
        leg = problem.leg(n, SCHOOL) if towards else problem.leg(SCHOOL, n)
        if leg is not None:
            best = min(best, leg[1])
    return best


def geography(problem):
    groups = problem.groups
    morning = problem.direction == "morning"
    to_school = [school_time(problem, g, morning) for g in groups]
    nearest = [min(stop_time(problem, g, h) for h in groups if h is not g) for g in groups]
    angles = sorted(bearing(problem, g) for g in groups)
    gaps = [(b - a) for a, b in zip(angles, angles[1:])] + [360 - angles[-1] + angles[0]]
    return {
        "stops": len({g.stop_id for g in groups}),
        "groups": len(groups),
        "schoolMinutes": {
            "min": minutes(min(to_school)),
            "median": minutes(statistics.median(to_school)),
            "max": minutes(max(to_school)),
        },
        "nearestStopMinutes": {"median": minutes(statistics.median(nearest)), "max": minutes(max(nearest))},
        "largestEmptySectorDegrees": round(max(gaps), 1),
        "serviceMinutesPerStop": minutes(groups[0].service_seconds) if groups else 0,
    }


def lower_bound(problem, vehicles: int):
    """
    Every stop is followed by another stop or the school (morning), or preceded by one (evening); at most one
    stop follows each stop, and at most "vehicles" routes meet the school. Leaving out that routes must not be
    cycles and that each bus keeps its own limit makes it a relaxation: the true total time is at least this.
    Solved exactly as a minimum cost flow. Stops are as near as their nearest directions.
    """
    groups = problem.groups
    n = len(groups)
    morning = problem.direction == "morning"
    flow = min_cost_flow.SimpleMinCostFlow()
    source, sink, school = 2 * n, 2 * n + 1, 2 * n + 2
    scale = 10  # tenths of a second, as integers
    for i, g in enumerate(groups):
        flow.add_arc_with_capacity_and_unit_cost(source, i, 1, 0)
        flow.add_arc_with_capacity_and_unit_cost(n + i, sink, 1, 0)
        for j, h in enumerate(groups):
            if i == j:
                continue
            t = stop_time(problem, g, h) if morning else stop_time(problem, h, g)
            if math.isfinite(t):
                flow.add_arc_with_capacity_and_unit_cost(i, n + j, 1, round(t * scale))
        t = school_time(problem, g, morning)
        if math.isfinite(t):
            flow.add_arc_with_capacity_and_unit_cost(i, school, 1, round(t * scale))
    flow.add_arc_with_capacity_and_unit_cost(school, sink, vehicles, 0)
    flow.set_node_supply(source, n)
    flow.set_node_supply(sink, -n)
    status = flow.solve()
    if status != flow.OPTIMAL:
        return {"status": "NO_FLOW"}
    driving = flow.optimal_cost() / scale
    service = sum(g.service_seconds for g in groups)
    available = sum(v.limit_seconds for v in sorted(problem.vehicles, key=lambda v: -v.limit_seconds)[:vehicles])
    total = driving + service
    return {
        "vehicles": vehicles,
        "drivingMinutes": minutes(driving),
        "serviceMinutes": minutes(service),
        "boundMinutes": minutes(total),
        "availableMinutes": minutes(available),
        "share": round(total / available, 3),
        "proves": "INFEASIBLE" if total > available + 0.5 else "NOTHING",
    }


def sweeps(problem):
    """The baseline's sweeps, every start and both ways round, given as many buses as they ask for."""
    ordered_vehicles = sorted(problem.vehicles, key=lambda v: (-v.capacity, v.vehicle_id))
    many = [
        Vehicle(f"{v.vehicle_id}#{k}", v.capacity, v.limit_seconds, v.school_leg_in_time, v.school_time, v.traffic)
        for k in range(4)
        for v in ordered_vehicles
    ]
    ordered = sorted(problem.groups, key=lambda g: (bearing(problem, g), g.stop_id, g.piece))
    routes = _Routes(problem)
    needed = []
    for start in range(len(ordered)):
        for clockwise in (True, False):
            sequence = ordered[start:] + ordered[:start] if clockwise else list(reversed(ordered[: start + 1])) + list(reversed(ordered[start + 1 :]))
            plans = _sweep(problem, sequence, many, routes)
            if plans is not None:
                needed.append((len(plans), start, clockwise, plans))
    fewest = min(needed, key=lambda item: item[0])
    plans = fewest[3]
    detail = []
    for vehicle, groups in plans:
        order, distance, duration = routes.of(vehicle, groups)
        detail.append(
            {
                "stops": len(groups),
                "students": sum(g.size for g in groups),
                "seats": vehicle.capacity,
                "minutes": minutes(duration),
                "km": round(distance / 1000, 1),
            }
        )
    counts = sorted(item[0] for item in needed)
    return {
        "sweeps": len(needed),
        "fewestBuses": fewest[0],
        "sweepsWithFive": sum(1 for c in counts if c <= len(problem.vehicles)),
        "busesNeeded": {str(k): counts.count(k) for k in sorted(set(counts))},
        "fewestSweep": {"start": fewest[1], "clockwise": fewest[2], "routes": detail},
    }


def solve(problem, seconds, strategy="PATH_CHEAPEST_ARC", cost="distance", from_packing=False, seed_packing=None, soft=False):
    manager, routing, owner, first_of = _model(problem, soft=soft)
    if cost == "time":
        # Feasibility first: the arc cost is the driving time, which is what the limit is made of.
        r = len(owner)

        def driving(i, j):
            a, b = manager.IndexToNode(i), manager.IndexToNode(j)
            if a >= r + 1 or b >= r + 1:  # the open end
                return 0
            node = lambda k: SCHOOL if k == r else problem.groups[owner[k]].nodes[first_of[owner[k]].index(k)]
            leg = problem.leg(node(a), node(b))
            return 10_000_000 if leg is None else round(leg[1])

        routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(driving))
    parameters = _parameters(strategy, seconds)
    started = time.perf_counter()
    solution = None
    if from_packing and seed_packing and seed_packing.status == "FITS":
        from optimization.problem import headings, nearest_order

        starts = []
        for v in problem.vehicles:
            order = nearest_order(problem, seed_packing.assignment.get(v.vehicle_id, []))
            taken = headings(problem, v, order) if order else None
            nodes = taken[0] if taken else [g.node for g in order]
            starts.append([manager.NodeToIndex(first_of[g.index][g.nodes.index(n)]) for g, n in zip(order, nodes)])
        routing.CloseModelWithParameters(parameters)
        initial = routing.ReadAssignmentFromRoutes(starts, True)
        if initial is not None:
            solution = routing.SolveFromAssignmentWithParameters(initial, parameters)
    else:
        solution = routing.SolveWithParameters(parameters)
    elapsed = time.perf_counter() - started
    if solution is None:
        return {"seconds": seconds, "strategy": strategy, "cost": cost, "fromPacking": from_packing, "soft": soft, "found": False, "elapsed": round(elapsed, 1)}
    assignment = _routes(problem, manager, routing, solution, owner)
    plan = to_plan(problem, assignment)
    left_out = sum(1 for item in plan.unallocatedStudents)
    if left_out:
        return {"seconds": seconds, "strategy": strategy, "cost": cost, "fromPacking": from_packing, "soft": soft, "found": False, "leftOut": left_out, "elapsed": round(elapsed, 1)}
    longest = max(r.durationSeconds for r in plan.routes)
    return {
        "seconds": seconds,
        "strategy": strategy,
        "cost": cost,
        "fromPacking": from_packing,
        "soft": soft,
        "found": True,
        "elapsed": round(elapsed, 1),
        "violations": plan.constraintViolations,
        "km": round(plan.totals.distanceMeters / 1000, 1),
        "busesUsed": plan.totals.vehiclesUsed,
        "longestMinutes": minutes(longest),
        "routeMinutes": sorted(minutes(r.durationSeconds) for r in plan.routes),
    }


def main():
    source, target = sys.argv[1], sys.argv[2]
    options = dict(zip(sys.argv[3::2], sys.argv[4::2]))
    request = OptimisationRequest.model_validate(json.load(open(source, encoding="utf-8")))
    problem = build_problem(request)
    vehicles = [v for v in problem.vehicles]
    out = {
        "requestId": request.requestId,
        "schemaVersion": request.schemaVersion,
        "direction": request.direction,
        "capacity": {
            "students": sum(g.size for g in problem.groups),
            "seats": sum(v.capacity for v in vehicles),
            "buses": len(vehicles),
            "limitMinutes": minutes(problem.general_limit),
            "packing": pack(problem).status,
        },
        "geography": geography(problem),
        "lowerBound": [lower_bound(problem, k) for k in (len(vehicles),)],
    }
    baseline, _ = solve_baseline(problem)
    out["baseline"] = {"status": baseline.status, "method": baseline.method, "reasons": [r.message for r in baseline.reasons]}
    out["sweeps"] = sweeps(problem)
    runs = []
    for seconds in [int(x) for x in options.get("--solver", "").split(",") if x]:
        runs.append(solve(problem, seconds))
        print(json.dumps(runs[-1]), flush=True)
    other = int(options.get("--strategies", "0") or 0)
    if other:
        packing = pack(problem)
        for kwargs in (
            {"strategy": "SAVINGS"},
            {"strategy": "PARALLEL_CHEAPEST_INSERTION"},
            {"strategy": "PATH_CHEAPEST_ARC", "cost": "time"},
            {"strategy": "PATH_CHEAPEST_ARC", "from_packing": True, "seed_packing": packing},
        ):
            runs.append(solve(problem, other, **kwargs))
            print(json.dumps(runs[-1]), flush=True)
    for seconds in [int(x) for x in options.get("--soft", "").split(",") if x]:
        runs.append(solve(problem, seconds, soft=True))
        print(json.dumps(runs[-1]), flush=True)
    out["solver"] = runs
    json.dump(out, open(target, "w", encoding="utf-8"), indent=1)


if __name__ == "__main__":
    main()
