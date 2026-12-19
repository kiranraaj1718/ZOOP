"""
Capacitated vehicle routing with OR-Tools. Every group of students is a node; a morning route ends at the school
and may begin anywhere, an evening route begins at the school and may end anywhere. Seats and the time limit of
each bus are hard rules. The cost is road distance in metres, the measure the comparison uses.

It does not start from the baseline's answer, so the comparison measures the optimiser alone.
"""

import time
from dataclasses import dataclass

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from optimization.checks import Packing
from optimization.problem import SCHOOL, Group, Problem, nearest_order

OPTIMISER_VERSION = "bell-cvrp 1.0.0"
NO_ROAD = 10_000_000  # Metres or seconds for a pair without a road: never worth taking; a plan using it fails its checks.
STRATEGIES = ["PATH_CHEAPEST_ARC", "SAVINGS", "PARALLEL_CHEAPEST_INSERTION"]


@dataclass
class Solved:
    assignments: list[dict[str, list[Group]]]
    elapsed_ms: int
    time_limit_reached: bool
    first_solution: str
    started_from_packing: bool
    failure: str | None  # "NO_SOLUTION_FOUND" or "INVALID" when nothing was found


def _model(problem: Problem):
    groups, vehicles = problem.groups, problem.vehicles
    g = len(groups)
    school, free = g, g + 1  # node g is the school, g + 1 the open end (morning start, evening end)
    morning = problem.direction == "morning"
    starts = [free if morning else school] * len(vehicles)
    ends = [school if morning else free] * len(vehicles)
    manager = pywrapcp.RoutingIndexManager(g + 2, len(vehicles), starts, ends)
    routing = pywrapcp.RoutingModel(manager)

    def node_of(n: int) -> int:
        return groups[n].node if n < g else SCHOOL

    def leg(a: int, b: int) -> tuple[int, int]:
        if a == free or b == free:
            return 0, 0
        found = problem.leg(node_of(a), node_of(b))
        if found is None:
            return NO_ROAD, NO_ROAD
        return round(found[0]), round(found[1])

    size = g + 2
    distance = [[leg(a, b)[0] for b in range(size)] for a in range(size)]
    driving = [[leg(a, b)[1] for b in range(size)] for a in range(size)]
    service = [round(groups[n].service_seconds) if n < g else 0 for n in range(size)]

    distance_index = routing.RegisterTransitCallback(
        lambda i, j: distance[manager.IndexToNode(i)][manager.IndexToNode(j)]
    )
    routing.SetArcCostEvaluatorOfAllVehicles(distance_index)

    demand = [groups[n].size if n < g else 0 for n in range(size)]
    demand_index = routing.RegisterUnaryTransitCallback(lambda i: demand[manager.IndexToNode(i)])
    routing.AddDimensionWithVehicleCapacity(demand_index, 0, [v.capacity for v in vehicles], True, "Seats")

    # Time: stop time when leaving a stop plus the drive. A bus that also drives between the school and the route
    # counts that drive in time only, the same rule as problem.measure().
    def time_callback(with_school_leg: bool):
        def transit(i: int, j: int) -> int:
            a, b = manager.IndexToNode(i), manager.IndexToNode(j)
            if with_school_leg and morning and a == free and b < g:
                return driving[school][b]
            if with_school_leg and not morning and b == free and a < g:
                return service[a] + driving[a][school]
            return service[a] + driving[a][b]

        return routing.RegisterTransitCallback(transit)

    plain, with_leg = time_callback(False), time_callback(True)
    transits = [with_leg if v.school_leg_in_time else plain for v in vehicles]
    routing.AddDimensionWithVehicleTransitAndCapacity(transits, 0, [int(v.limit_seconds) for v in vehicles], True, "Time")

    if problem.allow_unallocated:
        for n in range(g):
            # Leaving a student out costs more than any detour, so it happens only when nothing else is possible.
            routing.AddDisjunction([manager.NodeToIndex(n)], 1_000_000_000 * groups[n].size)
    return manager, routing


def _routes(problem: Problem, manager, routing, solution) -> dict[str, list[Group]]:
    found: dict[str, list[Group]] = {}
    g = len(problem.groups)
    for v, vehicle in enumerate(problem.vehicles):
        index = routing.Start(v)
        sequence = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            if node < g:
                sequence.append(problem.groups[node])
            index = solution.Value(routing.NextVar(index))
        if sequence:
            found[vehicle.vehicle_id] = sequence
    return found


def _parameters(strategy: str, seconds: float):
    parameters = pywrapcp.DefaultRoutingSearchParameters()
    parameters.first_solution_strategy = getattr(routing_enums_pb2.FirstSolutionStrategy, strategy)
    parameters.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    parameters.time_limit.FromMilliseconds(max(1000, int(seconds * 1000)))
    return parameters


def solve_routes(problem: Problem, seconds: float, alternatives: int, packing: Packing | None) -> Solved:
    started = time.perf_counter()
    if not problem.groups:
        return Solved([{}], 0, False, STRATEGIES[0], False, None)
    if not problem.vehicles:
        return Solved([], 0, False, STRATEGIES[0], False, "NO_SOLUTION_FOUND")
    share = seconds / alternatives
    results: list[dict[str, list[Group]]] = []
    from_packing = False
    limit_reached = False
    for strategy in STRATEGIES[:alternatives]:
        manager, routing = _model(problem)
        attempt_started = time.perf_counter()
        solution = routing.SolveWithParameters(_parameters(strategy, share))
        if solution is None and packing and packing.status == "FITS":
            # The usual start failed. The grouping of the packing check, each bus in nearest-stop order, is a
            # start for the search; the search then changes it freely.
            manager, routing = _model(problem)
            starts = [
                [manager.NodeToIndex(group.index) for group in nearest_order(problem, packing.assignment.get(v.vehicle_id, []))]
                for v in problem.vehicles
            ]
            routing.CloseModelWithParameters(_parameters(strategy, share))
            initial = routing.ReadAssignmentFromRoutes(starts, True)
            if initial is not None:
                from_packing = True
                solution = routing.SolveFromAssignmentWithParameters(initial, _parameters(strategy, share))
        # Guided local search keeps improving until its time is up; finishing early means it stopped by itself.
        limit_reached = limit_reached or (time.perf_counter() - attempt_started) >= share * 0.95
        if solution is not None:
            found = _routes(problem, manager, routing, solution)
            if found not in results:
                results.append(found)
    elapsed = round((time.perf_counter() - started) * 1000)
    if not results:
        return Solved([], elapsed, limit_reached, STRATEGIES[0], from_packing, "NO_SOLUTION_FOUND")
    return Solved(results, elapsed, limit_reached, STRATEGIES[0], from_packing, None)
