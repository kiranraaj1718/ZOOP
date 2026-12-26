"""
Capacitated vehicle routing with OR-Tools. Every group of students is a node, or two when the bus can pass its stop
in either direction (exactly one of them is used). A morning route ends at the school
and may begin anywhere, an evening route begins at the school and may end anywhere. Seats and the time limit of
each bus are hard rules. The cost is road distance in metres, the measure the comparison uses.

It does not start from the baseline's answer, so the comparison measures the optimiser alone.
"""

import time
from dataclasses import dataclass, field

from ortools.constraint_solver import pywrapcp, routing_enums_pb2

from optimization.checks import Packing
from optimization.problem import SCHOOL, Group, Problem, headings, nearest_order

OPTIMISER_VERSION = "bell-cvrp 1.1.0"
NO_ROAD = 10_000_000  # Metres or seconds for a pair without a road: never worth taking; a plan using it fails its checks.
STRATEGIES = ["PATH_CHEAPEST_ARC", "SAVINGS", "PARALLEL_CHEAPEST_INSERTION"]

# OR-Tools' own status names (RoutingSearchStatus), read from the installed library, not written out by hand.
ROUTING_STATUS = {
    value.number: value.name
    for value in routing_enums_pb2.DESCRIPTOR.message_types_by_name["RoutingSearchStatus"].enum_types_by_name["Value"].values
}
# A search counts as stopped by its time limit when it used at least this share of its time.
TIME_LIMIT_SHARE = 0.95


@dataclass
class Attempt:
    """One search with one first-solution strategy, as OR-Tools ended it."""

    strategy: str
    status: str  # ROUTING_SUCCESS, ROUTING_FAIL, ROUTING_FAIL_TIMEOUT, ... (OR-Tools RoutingSearchStatus)
    outcome: str  # "plan", "same_plan" (as an earlier strategy's), "incomplete" (left somebody out), "no_plan"
    elapsed_ms: int
    stopped_by_time_limit: bool
    started_from_packing: bool


@dataclass
class Solved:
    assignments: list[dict[str, list[Group]]]
    elapsed_ms: int
    time_limit_reached: bool
    first_solution: str  # the strategy of the first assignment; the service reports the strategy of the best plan
    started_from_packing: bool
    failure: str | None  # "NO_SOLUTION_FOUND" when nothing was found
    strategies: list[str] = field(default_factory=list)  # the strategy that found each assignment
    attempts: list[Attempt] = field(default_factory=list)
    termination: str = "not_run"


def stopped_by_time_limit(status: str, elapsed_seconds: float, limit_seconds: float) -> bool:
    """
    Whether the time limit ended a search. OR-Tools reports ROUTING_FAIL_TIMEOUT (no solution in time) or
    ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED for it. With guided local search, OR-Tools 9.15 answers
    ROUTING_SUCCESS also when the limit ended the search (measured on 26 December 2026), because that metaheuristic
    never stops by itself before the limit; then the time used tells.
    """
    if status in ("ROUTING_FAIL_TIMEOUT", "ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED"):
        return True
    if status == "ROUTING_OPTIMAL":
        return False
    return elapsed_seconds >= limit_seconds * TIME_LIMIT_SHARE


def termination_of(attempts: list[Attempt]) -> str:
    """
    The run's ending, from OR-Tools' statuses of its searches:

      optimal              a search proved its plan optimal (ROUTING_OPTIMAL);
      feasible             a plan was found and the search ended by itself (a local optimum);
      feasible_time_limit  a plan was found, and the time limit ended the search: a better plan may exist;
      timed_out            no plan before the time limit (ROUTING_FAIL_TIMEOUT, or only plans that left someone out);
      infeasible           OR-Tools proved that no plan exists (ROUTING_INFEASIBLE);
      failed               no plan, not proven impossible, before the time limit (ROUTING_FAIL, ROUTING_INVALID).
    """
    if not attempts:
        return "not_run"
    planned = [attempt for attempt in attempts if attempt.outcome in ("plan", "same_plan")]
    if planned:
        if any(attempt.status == "ROUTING_OPTIMAL" for attempt in planned):
            return "optimal"
        if any(attempt.stopped_by_time_limit for attempt in planned):
            return "feasible_time_limit"
        return "feasible"
    statuses = {attempt.status for attempt in attempts}
    if "ROUTING_INFEASIBLE" in statuses:
        return "infeasible"
    if "ROUTING_FAIL_TIMEOUT" in statuses or any(attempt.stopped_by_time_limit for attempt in attempts):
        return "timed_out"
    return "failed"


def _model(problem: Problem, soft: bool = False):
    """
    One routing node for each node of each group: a stop that a bus can pass in two directions (schema 1.2) is
    two nodes, of which exactly one is used. Then the school and the open end.
    """
    groups, vehicles = problem.groups, problem.vehicles
    owner: list[int] = []  # routing node -> group
    place: list[int] = []  # routing node -> node of the matrix
    first_of: list[list[int]] = []  # group -> its routing nodes
    for group in groups:
        first_of.append([])
        for node in group.nodes:
            first_of[-1].append(len(owner))
            owner.append(group.index)
            place.append(node)
    r = len(owner)
    school, free = r, r + 1  # the school, then the open end (morning start, evening end)
    morning = problem.direction == "morning"
    starts = [free if morning else school] * len(vehicles)
    ends = [school if morning else free] * len(vehicles)
    manager = pywrapcp.RoutingIndexManager(r + 2, len(vehicles), starts, ends)
    routing = pywrapcp.RoutingModel(manager)
    size = r + 2

    def node_of(n: int) -> int:
        return place[n] if n < r else SCHOOL

    def leg(a: int, b: int, traffic: float) -> tuple[int, int]:
        if a == free or b == free:
            return 0, 0
        found = problem.leg(node_of(a), node_of(b), traffic)
        if found is None:
            return NO_ROAD, NO_ROAD
        return round(found[0]), round(found[1])

    distance = [[leg(a, b, 1.0)[0] for b in range(size)] for a in range(size)]
    service = [round(groups[owner[n]].service_seconds) if n < r else 0 for n in range(size)]

    distance_index = routing.RegisterTransitCallback(
        lambda i, j: distance[manager.IndexToNode(i)][manager.IndexToNode(j)]
    )
    routing.SetArcCostEvaluatorOfAllVehicles(distance_index)

    demand = [groups[owner[n]].size if n < r else 0 for n in range(size)]
    demand_index = routing.RegisterUnaryTransitCallback(lambda i: demand[manager.IndexToNode(i)])
    routing.AddDimensionWithVehicleCapacity(demand_index, 0, [v.capacity for v in vehicles], True, "Seats")

    # Time: stop time when leaving a stop plus the drive, with the vehicle's own traffic factor. A bus that also
    # drives between the school and the route counts that drive in time only, the same rule as problem.measure().
    callbacks: dict[tuple[float, bool], int] = {}

    def time_callback(traffic: float, with_school_leg: bool) -> int:
        key = (traffic, with_school_leg)
        if key not in callbacks:
            driving = [[leg(a, b, traffic)[1] for b in range(size)] for a in range(size)]

            def transit(i: int, j: int) -> int:
                a, b = manager.IndexToNode(i), manager.IndexToNode(j)
                if with_school_leg and morning and a == free and b < r:
                    return driving[school][b]
                if with_school_leg and not morning and b == free and a < r:
                    return service[a] + driving[a][school]
                return service[a] + driving[a][b]

            callbacks[key] = routing.RegisterTransitCallback(transit)
        return callbacks[key]

    transits = [time_callback(v.traffic, v.school_leg_in_time) for v in vehicles]
    routing.AddDimensionWithVehicleTransitAndCapacity(transits, 0, [int(v.limit_seconds) for v in vehicles], True, "Time")

    for n, nodes in enumerate(first_of):
        indexes = [manager.NodeToIndex(k) for k in nodes]
        if problem.allow_unallocated or soft or len(indexes) > 1:
            # Leaving a student out costs more than any detour, so it happens only when nothing else is possible.
            # A stop with two directions has this penalty also when everybody must be placed: with "exactly one of
            # the two" as a hard rule, OR-Tools found no first plan for 150 stops and 5 buses even in 300 s (Phase
            # 8.1 diagnostics). With the penalty it can start from a partial plan; a plan that still leaves
            # somebody out is then not a solution (solve_routes). "soft" does the same for every stop (diagnostics).
            routing.AddDisjunction(indexes, 1_000_000_000 * groups[n].size)
    return manager, routing, owner, first_of


def _routes(problem: Problem, manager, routing, solution, owner: list[int]) -> dict[str, list[Group]]:
    found: dict[str, list[Group]] = {}
    r = len(owner)
    for v, vehicle in enumerate(problem.vehicles):
        index = routing.Start(v)
        sequence = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            if node < r:
                sequence.append(problem.groups[owner[node]])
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
        return Solved([{}], 0, False, STRATEGIES[0], False, None, [STRATEGIES[0]], [], "feasible")
    if not problem.vehicles:
        return Solved([], 0, False, STRATEGIES[0], False, "NO_SOLUTION_FOUND", [], [], "failed")
    share = seconds / alternatives
    results: list[dict[str, list[Group]]] = []
    strategies: list[str] = []
    attempts: list[Attempt] = []
    from_packing = False
    for strategy in STRATEGIES[:alternatives]:
        manager, routing, owner, first_of = _model(problem)
        attempt_started = time.perf_counter()
        attempt_from_packing = False
        solution = routing.SolveWithParameters(_parameters(strategy, share))
        if solution is None and packing and packing.status == "FITS":
            # The usual start failed. The grouping of the packing check, each bus in nearest-stop order, is a
            # start for the search; the search then changes it freely.
            manager, routing, owner, first_of = _model(problem)
            starts = []
            for v in problem.vehicles:
                order = nearest_order(problem, packing.assignment.get(v.vehicle_id, []))
                taken = headings(problem, v, order) if order else None
                nodes = taken[0] if taken else [group.node for group in order]
                # The routing node of each group for the direction chosen by the measure.
                starts.append(
                    [manager.NodeToIndex(first_of[group.index][group.nodes.index(node)]) for group, node in zip(order, nodes)]
                )
            routing.CloseModelWithParameters(_parameters(strategy, share))
            initial = routing.ReadAssignmentFromRoutes(starts, True)
            if initial is not None:
                from_packing = attempt_from_packing = True
                solution = routing.SolveFromAssignmentWithParameters(initial, _parameters(strategy, share))
        used = time.perf_counter() - attempt_started
        status = ROUTING_STATUS.get(routing.status(), f"ROUTING_STATUS_{routing.status()}")
        outcome = "no_plan"
        if solution is not None:
            found = _routes(problem, manager, routing, solution, owner)
            placed = sum(len(sequence) for sequence in found.values())
            # Somebody left out although everybody must be placed: not a solution (see the penalty in _model).
            if not problem.allow_unallocated and placed < len(problem.groups):
                outcome = "incomplete"
            elif found in results:
                outcome = "same_plan"
            else:
                outcome = "plan"
                results.append(found)
                strategies.append(strategy)
        attempts.append(
            Attempt(strategy, status, outcome, round(used * 1000), stopped_by_time_limit(status, used, share), attempt_from_packing)
        )
    elapsed = round((time.perf_counter() - started) * 1000)
    limit_reached = any(attempt.stopped_by_time_limit for attempt in attempts)
    termination = termination_of(attempts)
    if not results:
        return Solved([], elapsed, limit_reached, STRATEGIES[0], from_packing, "NO_SOLUTION_FOUND", [], attempts, termination)
    return Solved(results, elapsed, limit_reached, strategies[0], from_packing, None, strategies, attempts, termination)
