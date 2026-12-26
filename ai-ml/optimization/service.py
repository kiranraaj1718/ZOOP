"""One optimisation: proofs first, then the baseline and the optimiser on the same problem, then the same checks."""

from dataclasses import replace

import ortools

from optimization.baseline import solve_baseline
from optimization.checks import exclude, pack, seat_proofs, unreachable_or_too_far
from optimization.contract import (
    Baselines,
    Current,
    OptimisationRequest,
    OptimisationResponse,
    Reason,
    SolverAttempt,
    SolverInfo,
)
from optimization.problem import Group, Problem, build_problem, to_plan
from optimization.solver import OPTIMISER_VERSION, STRATEGIES, solve_routes


def _current(problem: Problem, request: OptimisationRequest, groups_of: dict[str, list[Group]]) -> Current | None:
    """The routes in force, measured with the same rule, in their own stop order."""
    if not request.currentRoutes:
        return None
    available = {vehicle.vehicle_id for vehicle in problem.vehicles}
    assignment: dict[str, list[Group]] = {}
    for route in request.currentRoutes:
        if route.vehicleId not in available:
            continue
        sequence = []
        for stop in route.stops:
            # A current route may carry part of a stop's students: only those seated on it are counted.
            on_route = set(stop.studentIds)
            for group in groups_of.get(stop.stopId, []):
                riders = tuple(student for student in group.student_ids if student in on_route)
                if riders:
                    sequence.append(replace(group, student_ids=riders))
        if sequence:
            assignment[route.vehicleId] = sequence
    plan = to_plan(problem, assignment)
    return Current(feasible=not plan.constraintViolations and not plan.unallocatedStudents, plan=plan)


def optimise(request: OptimisationRequest) -> OptimisationResponse:
    problem = build_problem(request)
    reasons: list[Reason] = []

    def answer(status, proposals, baseline, solved=None, first_solution=None, termination=None):
        return OptimisationResponse(
            schemaVersion="1.2" if request.schemaVersion == "1.2" else "1.1",
            requestId=request.requestId,
            status=status,
            statusReasons=reasons,
            proposals=proposals,
            baselines=Baselines(naive=baseline, current=_current(problem, request, groups_of)),
            solver=SolverInfo(
                version=ortools.__version__,
                optimiserVersion=OPTIMISER_VERSION,
                elapsedMs=solved.elapsed_ms if solved else 0,
                timeLimitReached=solved.time_limit_reached if solved else False,
                firstSolution=first_solution or (solved.first_solution if solved else STRATEGIES[0]),
                metaheuristic="GUIDED_LOCAL_SEARCH",
                startedFromPacking=solved.started_from_packing if solved else False,
                termination=termination or (solved.termination if solved else "not_run"),
                attempts=[
                    SolverAttempt(
                        strategy=attempt.strategy,
                        status=attempt.status,
                        outcome=attempt.outcome,
                        elapsedMs=attempt.elapsed_ms,
                        stoppedByTimeLimit=attempt.stopped_by_time_limit,
                        startedFromPacking=attempt.started_from_packing,
                    )
                    for attempt in (solved.attempts if solved else [])
                ],
            ),
        )

    groups_of: dict[str, list[Group]] = {}
    for group in problem.groups:
        groups_of.setdefault(group.stop_id, []).append(group)

    # Stops that no bus can serve, even alone. Without "allowUnallocated" that alone proves infeasibility.
    impossible = unreachable_or_too_far(problem)
    if impossible:
        reasons.extend(reason for _, reason in impossible)
        if not problem.allow_unallocated:
            baseline, _ = solve_baseline(problem)
            return answer("INFEASIBLE", [], _not_compared(baseline, "The problem is infeasible"), termination="infeasible")
        exclude(problem, impossible)
        groups_of = {}
        for group in problem.groups:
            groups_of.setdefault(group.stop_id, []).append(group)

    proofs = [] if problem.allow_unallocated else seat_proofs(problem)
    if not problem.vehicles and problem.groups:
        proofs.append(Reason(code="NO_VEHICLES", message="No available vehicle was given"))
    packing = None
    if not proofs and not problem.allow_unallocated:
        packing = pack(problem, seed=request.solver.seed)
        if packing.status == "IMPOSSIBLE":
            proofs.append(Reason(code="SEATS_DO_NOT_FIT", message="The groups cannot be fitted into the buses, as the packing check proves"))
    if proofs:
        reasons.extend(proofs)
        baseline, _ = solve_baseline(problem, packing)
        return answer("INFEASIBLE", [], _not_compared(baseline, "The problem is infeasible"), termination="infeasible")

    baseline, _ = solve_baseline(problem, packing)
    solved = solve_routes(problem, request.solver.timeLimitSeconds, request.solver.alternatives, packing)
    if solved.failure:
        if solved.termination == "infeasible":
            # OR-Tools itself proved it: as certain as the proofs above.
            reasons.append(Reason(code="NO_SOLUTION_FOUND", message="The solver proved that no plan keeps every rule with these buses"))
            return answer("INFEASIBLE", [], _not_compared(baseline, "The problem is infeasible"), solved)
        reasons.append(Reason(code="NO_SOLUTION_FOUND", message=NO_PLAN_MESSAGE.get(solved.termination, NO_PLAN_MESSAGE["failed"])))
        return answer("NO_SOLUTION_FOUND", [], baseline, solved)

    found = [(to_plan(problem, _ordered(assignment)), strategy) for assignment, strategy in zip(solved.assignments, solved.strategies)]
    found.sort(key=lambda item: (bool(item[0].constraintViolations), -item[0].totals.students, item[0].totals.distanceMeters))
    proposals = [plan.model_copy(update={"rank": rank}) for rank, (plan, _) in enumerate(found, start=1)]
    # The strategy whose search found the plan that is proposed first, not simply the first one tried.
    first_solution = found[0][1]
    best = proposals[0]
    if best.constraintViolations:
        reasons.append(Reason(code="CHECK_FAILED", message="The optimiser's plan breaks a rule: " + "; ".join(best.constraintViolations)))
        return answer("ERROR", proposals, baseline, solved, first_solution)
    status = "PARTIAL" if best.unallocatedStudents else "FEASIBLE"
    return answer(status, proposals, baseline, solved, first_solution)


# Why no plan came back, by the run's ending (solver.termination_of). Only "timed_out" is about the time limit.
NO_PLAN_MESSAGE = {
    "timed_out": "No plan was found within the time limit. A plan may still exist: try again with more time",
    "failed": "The solver stopped without a plan before its time limit. This does not prove that no plan exists: check the buses, seats and route time",
    "not_run": "No search was run",
}


def _ordered(assignment: dict[str, list[Group]]) -> dict[str, list[Group]]:
    return {vehicle_id: list(sequence) for vehicle_id, sequence in assignment.items()}


def _not_compared(baseline, why):
    return baseline.model_copy(update={"feasible": False, "reasons": [*baseline.reasons, Reason(code="NOT_COMPARED", message=why)]})

