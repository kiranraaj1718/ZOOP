"""
The problem as both methods see it: groups of students, the vehicles, and one rule for distance and time.

The baseline and the optimiser get the same Problem, and every plan, whoever made it, is measured and checked
by the functions here. That is what makes the comparison fair.
"""

import math
from dataclasses import dataclass, field

from optimization.contract import OptimisationRequest, Plan, Route, RouteStop, Totals, Unallocated

SCHOOL = 0


@dataclass(frozen=True)
class Group:
    """Students who get on (morning) or off (evening) together at one stop. Only an oversized group is split."""

    index: int
    stop_id: str
    node: int
    student_ids: tuple[str, ...]
    service_seconds: float
    piece: int = 0

    @property
    def size(self) -> int:
        return len(self.student_ids)


@dataclass(frozen=True)
class Vehicle:
    vehicle_id: str
    capacity: int
    limit_seconds: float
    school_leg_in_time: bool
    school_time: int


@dataclass
class Problem:
    direction: str
    school_location: tuple[float, float]
    locations: dict[int, tuple[float, float]]
    distance: list[list[float | None]]
    duration: list[list[float | None]]
    traffic: float
    groups: list[Group]
    vehicles: list[Vehicle]
    general_limit: float
    keep_together: str
    allow_unallocated: bool
    # Students left out before solving, the same for both methods, with the proven reason.
    excluded: list[Unallocated] = field(default_factory=list)

    def leg(self, a: int, b: int) -> tuple[float, float] | None:
        """Distance and time of driving from node a to node b, in the driving direction; None if no road."""
        if a == b:
            return 0.0, 0.0
        d, t = self.distance[a][b], self.duration[a][b]
        if d is None or t is None:
            return None
        return d, t * self.traffic

    def school_leg(self, group: Group, vehicle: Vehicle) -> float:
        """Time between the school and the route for a vehicle that drives it before or after (time only)."""
        if not vehicle.school_leg_in_time:
            return 0.0
        leg = self.leg(SCHOOL, group.node) if self.direction == "morning" else self.leg(group.node, SCHOOL)
        return math.inf if leg is None else leg[1]


def build_problem(request: OptimisationRequest) -> Problem:
    available = [vehicle for vehicle in request.vehicles if vehicle.available]
    general = request.constraints.maxRouteDurationSeconds
    vehicles = [
        Vehicle(
            vehicle_id=vehicle.vehicleId,
            capacity=vehicle.capacity,
            limit_seconds=min(general, vehicle.maxRouteDurationSeconds or general),
            school_leg_in_time=vehicle.schoolLegCountsInTime,
            school_time=vehicle.schoolTime if vehicle.schoolTime is not None else request.constraints.schoolTime,
        )
        for vehicle in available
    ]
    largest = max((vehicle.capacity for vehicle in vehicles), default=0)
    keep = request.constraints.keepStopTogether
    groups: list[Group] = []
    for stop in request.stops:
        students = tuple(sorted(stop.studentIds))
        # The same rule for both methods: a group stays whole unless it is larger than the largest bus.
        pieces = [students]
        if largest and len(students) > largest and keep != "require":
            pieces = [students[i : i + largest] for i in range(0, len(students), largest)]
        for number, piece in enumerate(pieces):
            groups.append(Group(len(groups), stop.stopId, stop.nodeIndex, piece, stop.serviceSeconds, number))
    return Problem(
        direction=request.direction,
        school_location=request.school.location,
        locations={stop.nodeIndex: stop.location for stop in request.stops},
        distance=request.matrix.distanceMeters,
        duration=request.matrix.durationSeconds,
        traffic=request.matrix.trafficFactor,
        groups=groups,
        vehicles=vehicles,
        general_limit=general,
        keep_together=keep,
        allow_unallocated=request.constraints.allowUnallocated,
    )


@dataclass(frozen=True)
class Measured:
    distance: float
    duration: float
    arrivals: tuple[float, ...]
    reachable: bool


def measure(problem: Problem, vehicle: Vehicle, sequence: list[Group]) -> Measured:
    """
    Distance and time of one route, the rule of docs/04, section 2.4, step 5. Morning: first stop to last stop,
    then to the school. Evening: school to the first stop, then to the last. Duration: driving time times the
    traffic factor, plus the time at every stop, plus the time-only school leg of a vehicle that has one.
    Arrivals are seconds after the start of the route.
    """
    if not sequence:
        return Measured(0.0, 0.0, (), True)
    nodes = [group.node for group in sequence]
    path = nodes + [SCHOOL] if problem.direction == "morning" else [SCHOOL] + nodes
    distance = 0.0
    driving: list[float] = []
    for a, b in zip(path, path[1:]):
        leg = problem.leg(a, b)
        if leg is None:
            return Measured(math.inf, math.inf, (), False)
        distance += leg[0]
        driving.append(leg[1])
    extra = problem.school_leg(sequence[0] if problem.direction == "morning" else sequence[-1], vehicle)
    arrivals: list[float] = []
    clock = extra if problem.direction == "morning" else 0.0
    if problem.direction == "morning":
        for index, group in enumerate(sequence):
            arrivals.append(clock)
            clock += group.service_seconds + driving[index]
    else:
        for index, group in enumerate(sequence):
            clock += driving[index]
            arrivals.append(clock)
            clock += group.service_seconds
        clock += extra
    return Measured(distance, clock, tuple(arrivals), math.isfinite(clock))


def nearest_order(problem: Problem, groups: list[Group]) -> list[Group]:
    """
    Step 3 of the baseline: morning, start at the stop with the longest road distance to the school, then always
    the nearest next stop; evening, from the school always the nearest next stop. Ties: the lower stop ID.
    """
    left = sorted(groups, key=lambda group: (group.stop_id, group.piece))
    if not left:
        return []

    def far(value: float | None) -> float:
        return math.inf if value is None else value

    if problem.direction == "morning":
        current = min(left, key=lambda group: (-far(problem.distance[group.node][SCHOOL]), group.stop_id, group.piece))
        at = current.node
        order = [current]
        left.remove(current)
    else:
        at, order = SCHOOL, []
    while left:
        step = min(left, key=lambda group: (0.0 if group.node == at else far(problem.distance[at][group.node]), group.stop_id, group.piece))
        order.append(step)
        left.remove(step)
        at = step.node
    return order


def to_plan(problem: Problem, assignment: dict[str, list[Group]], rank: int = 1) -> Plan:
    """A plan in the contract's form, measured with the one rule, with every rule checked."""
    routes: list[Route] = []
    by_id = {vehicle.vehicle_id: vehicle for vehicle in problem.vehicles}
    for vehicle in problem.vehicles:
        sequence = assignment.get(vehicle.vehicle_id, [])
        if not sequence:
            continue
        measured = measure(problem, vehicle, sequence)
        start = vehicle.school_time - measured.duration if problem.direction == "morning" else vehicle.school_time
        load = 0 if problem.direction == "morning" else sum(group.size for group in sequence)
        stops = []
        for group, arrival in zip(sequence, measured.arrivals or [0.0] * len(sequence)):
            load = load + group.size if problem.direction == "morning" else load - group.size
            stops.append(
                RouteStop(
                    stopId=group.stop_id,
                    studentIds=list(group.student_ids),
                    arrivalSecond=round(start + arrival) if math.isfinite(start) else -1,
                    loadAfter=load,
                )
            )
        students = sum(group.size for group in sequence)
        routes.append(
            Route(
                vehicleId=vehicle.vehicle_id,
                capacity=vehicle.capacity,
                stops=stops,
                distanceMeters=round(measured.distance, 1) if measured.reachable else -1,
                durationSeconds=round(measured.duration, 1) if measured.reachable else -1,
                students=students,
                capacityUtilisation=round(students / vehicle.capacity, 4),
            )
        )
    placed = {student for sequence in assignment.values() for group in sequence for student in group.student_ids}
    unallocated = list(problem.excluded) + [
        Unallocated(studentId=student, stopId=group.stop_id, reason="NOT_PLACED")
        for group in problem.groups
        for student in group.student_ids
        if student not in placed
    ]
    violations = check_plan(problem, assignment, by_id)
    seats = sum(by_id[route.vehicleId].capacity for route in routes)
    students = sum(route.students for route in routes)
    return Plan(
        rank=rank,
        routes=routes,
        totals=Totals(
            distanceMeters=round(sum(max(route.distanceMeters, 0) for route in routes), 1),
            durationSeconds=round(sum(max(route.durationSeconds, 0) for route in routes), 1),
            stops=sum(len(route.stops) for route in routes),
            students=students,
            vehiclesUsed=len(routes),
            capacityUtilisation=round(students / seats, 4) if seats else 0.0,
        ),
        unallocatedStudents=unallocated,
        constraintViolations=violations,
    )


def check_plan(problem: Problem, assignment: dict[str, list[Group]], by_id: dict[str, Vehicle] | None = None) -> list[str]:
    """Every rule, for any plan: known vehicles, capacity, time limit, roads, each group at most once."""
    by_id = by_id or {vehicle.vehicle_id: vehicle for vehicle in problem.vehicles}
    problems: list[str] = []
    seen: set[int] = set()
    for vehicle_id, sequence in assignment.items():
        vehicle = by_id.get(vehicle_id)
        if vehicle is None:
            problems.append(f"{vehicle_id}: not an available vehicle")
            continue
        load = sum(group.size for group in sequence)
        if load > vehicle.capacity:
            problems.append(f"{vehicle_id}: {load} students for {vehicle.capacity} seats")
        measured = measure(problem, vehicle, sequence)
        if not measured.reachable:
            problems.append(f"{vehicle_id}: uses a road that does not exist")
        elif measured.duration > vehicle.limit_seconds + 0.5:
            problems.append(f"{vehicle_id}: takes {measured.duration / 60:.1f} minutes, the limit is {vehicle.limit_seconds / 60:.0f}")
        for group in sequence:
            if group.index in seen:
                problems.append(f"{vehicle_id}: a group of stop {group.stop_id} is placed twice")
            seen.add(group.index)
    if not problem.allow_unallocated:
        missing = [group for group in problem.groups if group.index not in seen]
        if missing:
            problems.append(f"{sum(group.size for group in missing)} students are not placed")
    return problems
