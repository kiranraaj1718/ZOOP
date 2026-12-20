"""
Proofs of infeasibility, docs/04 section 2.3. Only these may lead to INFEASIBLE. A failed attempt of a heuristic,
or a solver that ran out of time, proves nothing. A packing that fits proves only that the seats suffice, not that
the routes can be driven in time.
"""

from dataclasses import dataclass

from ortools.sat.python import cp_model

from optimization.contract import Reason, Unallocated
from optimization.problem import Group, Problem, measure


@dataclass
class Packing:
    """The result of the exact packing check: proven impossible, a grouping that fits, or no answer in time."""

    status: str  # "FITS", "IMPOSSIBLE" or "UNKNOWN"
    assignment: dict[str, list[Group]]


def unreachable_or_too_far(problem: Problem) -> list[tuple[Group, Reason]]:
    """Groups that no vehicle can serve, even alone: no road to or from the school, or too long a drive."""
    found = []
    for group in problem.groups:
        times = [measure(problem, vehicle, [group]) for vehicle in problem.vehicles]
        if not times:
            continue
        if not any(item.reachable for item in times):
            found.append((group, Reason(code="UNREACHABLE", message=f"Stop {group.stop_id} cannot be reached by road")))
        elif all(not item.reachable or item.duration > vehicle.limit_seconds for item, vehicle in zip(times, problem.vehicles)):
            shortest = min(item.duration for item in times if item.reachable) / 60
            message = f"Stop {group.stop_id} alone takes {shortest:.0f} minutes, longer than any allowed route"
            found.append((group, Reason(code="TOO_FAR", message=message)))
    return found


def exclude(problem: Problem, impossible: list[tuple[Group, Reason]]) -> None:
    """Takes groups that no vehicle can serve out of the problem, for both methods alike, with the reason."""
    drop = {group.index for group, _ in impossible}
    reason_of = {group.index: reason.code for group, reason in impossible}
    problem.excluded.extend(
        Unallocated(studentId=student, stopId=group.stop_id, reason=reason_of[group.index])
        for group in problem.groups
        if group.index in drop
        for student in group.student_ids
    )
    kept = [group for group in problem.groups if group.index not in drop]
    problem.groups = [Group(i, g.stop_id, g.nodes, g.student_ids, g.service_seconds, g.piece) for i, g in enumerate(kept)]


def seat_proofs(problem: Problem) -> list[Reason]:
    """Checks 1 and 2: not enough seats in total, or a group that must stay whole and fits no bus."""
    reasons = []
    students = sum(group.size for group in problem.groups)
    seats = sum(vehicle.capacity for vehicle in problem.vehicles)
    if students > seats:
        reasons.append(Reason(code="TOO_FEW_SEATS", message=f"{students} students and {seats} seats: {students - seats} more seats are needed"))
    largest = max((vehicle.capacity for vehicle in problem.vehicles), default=0)
    for group in problem.groups:
        if group.size > largest:
            message = f"{group.size} students at stop {group.stop_id} must stay together, and the largest bus has {largest} seats"
            reasons.append(Reason(code="GROUP_TOO_LARGE", message=message))
    return reasons


def pack(problem: Problem, seconds: float = 10.0, seed: int = 42) -> Packing:
    """
    Check 4: can the groups be put into the buses at all, by seats alone? Exact (CP-SAT), with one worker and a
    fixed seed, so the same question always gets the same answer. It prefers fewer buses, then lower vehicle order.
    """
    groups, vehicles = problem.groups, problem.vehicles
    if not groups:
        return Packing("FITS", {})
    if not vehicles:
        return Packing("IMPOSSIBLE", {})
    model = cp_model.CpModel()
    put = {(g, v): model.new_bool_var(f"x{g}_{v}") for g in range(len(groups)) for v in range(len(vehicles))}
    used = [model.new_bool_var(f"u{v}") for v in range(len(vehicles))]
    for g in range(len(groups)):
        model.add_exactly_one(put[g, v] for v in range(len(vehicles)))
    for v, vehicle in enumerate(vehicles):
        model.add(sum(groups[g].size * put[g, v] for g in range(len(groups))) <= vehicle.capacity * used[v])
    model.minimize(sum((len(vehicles) + 1) * used[v] + v * used[v] for v in range(len(vehicles))))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = 1
    solver.parameters.random_seed = seed
    status = solver.solve(model)
    if status == cp_model.INFEASIBLE:
        return Packing("IMPOSSIBLE", {})
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return Packing("UNKNOWN", {})
    assignment: dict[str, list[Group]] = {}
    for v, vehicle in enumerate(vehicles):
        chosen = [groups[g] for g in range(len(groups)) if solver.value(put[g, v])]
        if chosen:
            assignment[vehicle.vehicle_id] = chosen
    return Packing("FITS", assignment)
