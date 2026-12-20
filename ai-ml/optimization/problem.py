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
    nodes: tuple[int, ...]  # one node per direction in which the bus can pass the stop (schema 1.2), else one
    student_ids: tuple[str, ...]
    service_seconds: float
    piece: int = 0

    @property
    def size(self) -> int:
        return len(self.student_ids)

    @property
    def node(self) -> int:
        """The stop's first node: where it is on the map. Its distances are those of all its nodes."""
        return self.nodes[0]


@dataclass(frozen=True)
class Vehicle:
    vehicle_id: str
    capacity: int
    limit_seconds: float
    school_leg_in_time: bool
    school_time: int
    traffic: float = 1.0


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

    def leg(self, a: int, b: int, traffic: float | None = None) -> tuple[float, float] | None:
        """Distance and time of driving from node a to node b, in the driving direction; None if no road."""
        if a == b:
            return 0.0, 0.0
        d, t = self.distance[a][b], self.duration[a][b]
        if d is None or t is None:
            return None
        return d, t * (self.traffic if traffic is None else traffic)

    def road_distance(self, a: int, group: Group) -> tuple[float, int]:
        """The shortest road distance from node a to the stop of a group, and the node it arrives at."""
        found = [(math.inf if a != n and self.distance[a][n] is None else (0.0 if a == n else self.distance[a][n]), n) for n in group.nodes]
        return min(found)

    def distance_to_school(self, group: Group) -> float:
        """The shortest road distance from the stop to the school, whichever way the bus leaves it."""
        found = [self.distance[n][SCHOOL] for n in group.nodes if self.distance[n][SCHOOL] is not None]
        return min(found) if found else math.inf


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
            traffic=vehicle.trafficFactor if vehicle.trafficFactor is not None else request.matrix.trafficFactor,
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
            groups.append(Group(len(groups), stop.stopId, tuple(stop.nodes), piece, stop.serviceSeconds, number))
    return Problem(
        direction=request.direction,
        school_location=request.school.location,
        locations={stop.nodes[0]: stop.location for stop in request.stops},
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
    nodes: tuple[int, ...] = ()  # the node taken at each stop, that is the direction the bus passes it


def headings(problem: Problem, vehicle: Vehicle, sequence: list[Group]) -> tuple[list[int], float, float, float] | None:
    """
    The node of each stop for a stop order: the choice that makes the route quickest, ties by distance, as the
    road calculation for publishing chooses. With one node per stop there is nothing to choose. Returns the nodes,
    the distance, the driving time and the time-only school leg; None if a stop cannot be reached by road.
    The time-only leg takes part in the choice, so the measure is never longer than a route the solver checked.
    """
    morning = problem.direction == "morning"
    traffic = vehicle.traffic
    # (time, distance, school-leg time, nodes) of the best way to arrive at each node of the current stop.
    states: dict[int, tuple[float, float, float, tuple[int, ...]]] = {}
    for n in sequence[0].nodes:
        if morning:
            if vehicle.school_leg_in_time:
                leg = problem.leg(SCHOOL, n, traffic)
                if leg is None:
                    continue
                states[n] = (leg[1], 0.0, leg[1], (n,))
            else:
                states[n] = (0.0, 0.0, 0.0, (n,))
        else:
            leg = problem.leg(SCHOOL, n, traffic)
            if leg is not None:
                states[n] = (leg[1], leg[0], 0.0, (n,))
    for group in sequence[1:]:
        following: dict[int, tuple[float, float, float, tuple[int, ...]]] = {}
        for n in group.nodes:
            for m, (time, distance, extra, path) in states.items():
                leg = problem.leg(m, n, traffic)
                if leg is None:
                    continue
                candidate = (time + leg[1], distance + leg[0], extra, path + (n,))
                if n not in following or candidate[:2] < following[n][:2]:
                    following[n] = candidate
        states = following
    finals = []
    for m, (time, distance, extra, path) in states.items():
        if morning:
            leg = problem.leg(m, SCHOOL, traffic)
            if leg is not None:
                finals.append((time + leg[1], distance + leg[0], extra, path))
        elif vehicle.school_leg_in_time:
            leg = problem.leg(m, SCHOOL, traffic)
            if leg is not None:
                finals.append((time + leg[1], distance, leg[1], path))
        else:
            finals.append((time, distance, 0.0, path))
    if not finals:
        return None
    time, distance, extra, path = min(finals, key=lambda item: (item[0], item[1], item[3]))
    return list(path), distance, time - extra, extra


def measure(problem: Problem, vehicle: Vehicle, sequence: list[Group]) -> Measured:
    """
    Distance and time of one route, the rule of docs/04, section 2.4, step 5. Morning: first stop to last stop,
    then to the school. Evening: school to the first stop, then to the last. Duration: driving time times the
    traffic factor, plus the time at every stop, plus the time-only school leg of a vehicle that has one.
    Each stop is passed in the direction that headings() chooses. Arrivals are seconds after the start.
    """
    if not sequence:
        return Measured(0.0, 0.0, (), True)
    chosen = headings(problem, vehicle, sequence)
    if chosen is None:
        return Measured(math.inf, math.inf, (), False)
    nodes, distance, _, extra = chosen
    path = nodes + [SCHOOL] if problem.direction == "morning" else [SCHOOL] + nodes
    driving = [problem.leg(a, b, vehicle.traffic)[1] for a, b in zip(path, path[1:])]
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
    return Measured(distance, clock, tuple(arrivals), math.isfinite(clock), tuple(nodes))


def nearest_order(problem: Problem, groups: list[Group]) -> list[Group]:
    """
    Step 3 of the baseline: morning, start at the stop with the longest road distance to the school, then always
    the nearest next stop; evening, from the school always the nearest next stop. Ties: the lower stop ID.
    """
    left = sorted(groups, key=lambda group: (group.stop_id, group.piece))
    if not left:
        return []

    # A stop with two nodes (schema 1.2) is as far as its nearer node, and the bus is then at that node. The first
    # stop of a morning route is left the way that is shortest to the school.
    if problem.direction == "morning":
        current = min(left, key=lambda group: (-problem.distance_to_school(group), group.stop_id, group.piece))
        at = min(current.nodes, key=lambda n: (math.inf if problem.distance[n][SCHOOL] is None else problem.distance[n][SCHOOL], n))
        order = [current]
        left.remove(current)
    else:
        at, order = SCHOOL, []
    while left:
        step = min(left, key=lambda group: (problem.road_distance(at, group)[0], group.stop_id, group.piece))
        order.append(step)
        left.remove(step)
        at = problem.road_distance(at, step)[1]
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
