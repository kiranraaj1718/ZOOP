"""
The naive baseline, decision M1, version "naive 1.0.0", exactly as approved in docs/04 section 2.4. Changing
anything here that changes a result needs a new version and a new approval.
"""

import math
import time

from optimization.checks import Packing, pack
from optimization.contract import Baseline, Reason
from optimization.problem import Group, Problem, Vehicle, measure, nearest_order, to_plan

VERSION = "naive 1.0.0"


def bearing(problem: Problem, group: Group) -> float:
    """Compass bearing from the school, 0 to 360 degrees clockwise from north."""
    x0, y0 = problem.school_location
    x1, y1 = problem.locations[group.node]
    angle = math.degrees(math.atan2((x1 - x0) * math.cos(math.radians(y0)), y1 - y0))
    return angle % 360


class _Routes:
    """Remembers the nearest-next-stop route of a set of groups, because the sweeps meet the same sets often."""

    def __init__(self, problem: Problem):
        self.problem = problem
        self.known: dict[tuple, tuple[list[Group], float, float]] = {}

    def of(self, vehicle: Vehicle, groups: list[Group]) -> tuple[list[Group], float, float]:
        key = (vehicle.limit_seconds, vehicle.school_leg_in_time, vehicle.traffic, tuple(sorted(group.index for group in groups)))
        found = self.known.get(key)
        if found is None:
            order = nearest_order(self.problem, groups)
            measured = measure(self.problem, vehicle, order)
            found = (order, measured.distance, measured.duration if measured.reachable else math.inf)
            self.known[key] = found
        return found


def _sweep(problem: Problem, sequence: list[Group], vehicles: list[Vehicle], routes: _Routes):
    """One attempt: fill the buses one after another in the order of the sequence. None if it cannot place all."""
    plans: list[tuple[Vehicle, list[Group]]] = []
    v = 0
    current: list[Group] = []
    load = 0
    for group in sequence:
        if v < len(vehicles) and load + group.size <= vehicles[v].capacity:
            if routes.of(vehicles[v], current + [group])[2] <= vehicles[v].limit_seconds:
                current.append(group)
                load += group.size
                continue
        # The next group does not fit: the next bus is opened, and the next after it if the group fits that one
        # neither. A bus that was passed over stays empty, because a sweep goes round once.
        if current:
            plans.append((vehicles[v], current))
        v += 1
        while v < len(vehicles):
            if group.size <= vehicles[v].capacity and routes.of(vehicles[v], [group])[2] <= vehicles[v].limit_seconds:
                break
            v += 1
        if v >= len(vehicles):
            return None
        current, load = [group], group.size
    if current:
        plans.append((vehicles[v], current))
    return plans


def solve_baseline(problem: Problem, packing: Packing | None = None) -> tuple[Baseline, dict[str, list[Group]] | None]:
    started = time.perf_counter()

    def done(status, method, reasons, assignment):
        plan = to_plan(problem, assignment) if assignment is not None else None
        feasible = plan is not None and not plan.constraintViolations and status == "FEASIBLE"
        elapsed = round((time.perf_counter() - started) * 1000)
        result = Baseline(version=VERSION, status=status, method=method, feasible=feasible, reasons=reasons, plan=plan, elapsedMs=elapsed)
        return result, assignment

    if not problem.groups:
        return done("FEASIBLE", "sweep", [], {})
    # Buses largest first, then by vehicleId.
    vehicles = sorted(problem.vehicles, key=lambda vehicle: (-vehicle.capacity, vehicle.vehicle_id))
    # Stops by bearing. Equal bearings (pieces of one stop, or stops on one line) by stop ID, then piece.
    ordered = sorted(problem.groups, key=lambda group: (bearing(problem, group), group.stop_id, group.piece))
    routes = _Routes(problem)
    best = None
    for start in range(len(ordered)):
        for clockwise in (True, False):
            if clockwise:
                sequence = ordered[start:] + ordered[:start]
            else:
                sequence = list(reversed(ordered[: start + 1])) + list(reversed(ordered[start + 1 :]))
            plans = _sweep(problem, sequence, vehicles, routes)
            if plans is None:
                continue
            distance = sum(routes.of(vehicle, groups)[1] for vehicle, groups in plans)
            # Ties: fewer buses, then the earlier start in bearing order, clockwise first.
            key = (round(distance, 3), len(plans), start, 0 if clockwise else 1)
            if best is None or key < best[0]:
                best = (key, plans)
    if best is not None:
        assignment = {vehicle.vehicle_id: routes.of(vehicle, groups)[0] for vehicle, groups in best[1]}
        return done("FEASIBLE", "sweep", [], assignment)

    # No sweep placed everybody. That proves nothing; the exact packing decides.
    packing = packing or pack(problem)
    if packing.status == "IMPOSSIBLE":
        reason = Reason(code="SEATS_DO_NOT_FIT", message="The groups cannot be fitted into the buses, as the packing check proves")
        return done("INFEASIBLE", None, [reason], None)
    if packing.status == "UNKNOWN":
        reason = Reason(code="NO_GROUPING", message="Neither the sweep nor the packing check found a grouping in time")
        return done("NOT_FOUND", None, [reason], None)
    by_id = {vehicle.vehicle_id: vehicle for vehicle in problem.vehicles}
    assignment = {vehicle_id: routes.of(by_id[vehicle_id], groups)[0] for vehicle_id, groups in packing.assignment.items()}
    plan = to_plan(problem, assignment)
    if plan.constraintViolations:
        # Seats fit, but a route is too long: the baseline has no plan. The problem may still be solvable.
        reason = Reason(code="BASELINE_BREAKS_RULES", message="The grouping by seats gives routes that break a rule: " + "; ".join(plan.constraintViolations))
        return done("NOT_FOUND", "packing", [reason], assignment)
    return done("FEASIBLE", "packing", [], assignment)
