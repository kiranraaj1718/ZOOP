"""The route optimisation contract of docs/04, section 2. Every request and answer is checked against it."""

from math import isfinite
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = "1.2"
SchemaVersion = Literal["1.0", "1.1", "1.2"]
Direction = Literal["morning", "evening"]
Status = Literal["FEASIBLE", "PARTIAL", "INFEASIBLE", "NO_SOLUTION_FOUND", "ERROR"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class School(Strict):
    nodeIndex: Literal[0]
    location: tuple[float, float]


class Vehicle(Strict):
    vehicleId: str = Field(min_length=1, max_length=64)
    capacity: int = Field(ge=1, le=200)
    available: bool
    garageNodeIndex: None = None
    # A limit for this vehicle only, for example because its bus makes another trip. Never above the general one.
    maxRouteDurationSeconds: int | None = Field(default=None, ge=60, le=6 * 3600)
    # The bus drives between the school and the route before (morning) or after it (evening): the time of that
    # drive counts against the limit, its distance does not, the same for baseline and optimiser.
    schoolLegCountsInTime: bool = False
    schoolTime: int | None = Field(default=None, ge=0, le=86_400)
    # 1.2: the buffer of this vehicle's own route, if it differs from the matrix's. Publishing uses the route's own.
    trafficFactor: float | None = Field(default=None, ge=1, le=5)


class Stop(Strict):
    stopId: str = Field(min_length=1, max_length=64)
    # 1.1: one node per stop. 1.2: one node per direction in which a bus can drive past the stop on its road
    # (at most two), because a bus does not turn round at a stop. A route takes each of its stops in one of them.
    nodeIndex: int | None = Field(default=None, ge=1)
    nodeIndexes: list[int] | None = Field(default=None, min_length=1, max_length=2)
    location: tuple[float, float]
    studentIds: list[str] = Field(min_length=1)
    serviceSeconds: float = Field(ge=0, le=3600)
    timeWindow: None = None

    @property
    def nodes(self) -> list[int]:
        return self.nodeIndexes if self.nodeIndexes is not None else [self.nodeIndex]


Row = list[float | None]


class Matrix(Strict):
    source: Literal["osrm"]
    distanceMeters: list[Row]
    durationSeconds: list[Row]
    trafficFactor: float = Field(ge=1, le=5)


class Constraints(Strict):
    schoolTime: int = Field(ge=0, le=86_400)
    maxRouteDurationSeconds: int = Field(ge=60, le=6 * 3600)
    keepStopTogether: Literal["require", "prefer", "off"]
    allowUnallocated: bool


class CurrentStop(Strict):
    stopId: str
    studentIds: list[str]


class CurrentRoute(Strict):
    vehicleId: str
    stops: list[CurrentStop]


class Solver(Strict):
    timeLimitSeconds: int = Field(ge=1, le=300)
    alternatives: int = Field(ge=1, le=3)
    seed: int = Field(ge=0, le=2**31 - 1)


class OptimisationRequest(Strict):
    schemaVersion: SchemaVersion
    requestId: str = Field(min_length=1, max_length=64)
    direction: Direction
    school: School
    vehicles: list[Vehicle] = Field(max_length=60)
    stops: list[Stop] = Field(min_length=1, max_length=398)
    matrix: Matrix
    constraints: Constraints
    currentRoutes: list[CurrentRoute] = []
    solver: Solver

    @model_validator(mode="after")
    def consistent(self) -> "OptimisationRequest":
        for stop in self.stops:
            if self.schemaVersion != "1.2" and (stop.nodeIndex is None or stop.nodeIndexes is not None):
                raise ValueError("before schema 1.2 every stop has a nodeIndex and no nodeIndexes")
            if self.schemaVersion == "1.2" and (stop.nodeIndexes is None or stop.nodeIndex is not None):
                raise ValueError("in schema 1.2 every stop has nodeIndexes and no nodeIndex")
        if self.schemaVersion != "1.2" and any(vehicle.trafficFactor is not None for vehicle in self.vehicles):
            raise ValueError("a vehicle's own traffic factor needs schema 1.2")
        size = sum(len(stop.nodes) for stop in self.stops) + 1
        for name in ("distanceMeters", "durationSeconds"):
            rows = getattr(self.matrix, name)
            if len(rows) != size or any(len(row) != size for row in rows):
                raise ValueError(f"matrix.{name} must be {size} x {size}: the school and every node of every stop")
            for i, row in enumerate(rows):
                for j, value in enumerate(row):
                    if value is None:
                        if i == j:
                            raise ValueError(f"matrix.{name} has no value on its diagonal")
                        continue
                    if not isfinite(value) or value < 0:
                        raise ValueError(f"matrix.{name} holds a negative or infinite value")
                    if i == j and value > 1:
                        raise ValueError(f"matrix.{name} must be 0 from a place to itself")
        if [node for stop in self.stops for node in stop.nodes] != list(range(1, size)):
            raise ValueError("stops must have the node indexes 1, 2, 3 ... in order")
        if len({stop.stopId for stop in self.stops}) != len(self.stops):
            raise ValueError("a stop appears twice")
        students = [student for stop in self.stops for student in stop.studentIds]
        if len(set(students)) != len(students):
            raise ValueError("a student appears at two stops or twice at one")
        if len({vehicle.vehicleId for vehicle in self.vehicles}) != len(self.vehicles):
            raise ValueError("a vehicle appears twice")
        known = {vehicle.vehicleId for vehicle in self.vehicles}
        if any(route.vehicleId not in known for route in self.currentRoutes):
            raise ValueError("a current route names an unknown vehicle")
        for vehicle in self.vehicles:
            if vehicle.maxRouteDurationSeconds and vehicle.maxRouteDurationSeconds > self.constraints.maxRouteDurationSeconds:
                raise ValueError("a vehicle's own limit cannot be longer than the general limit")
        return self


class RouteStop(Strict):
    stopId: str
    studentIds: list[str]
    arrivalSecond: int
    loadAfter: int


class Route(Strict):
    vehicleId: str
    capacity: int
    stops: list[RouteStop]
    distanceMeters: float
    durationSeconds: float
    students: int
    capacityUtilisation: float


class Unallocated(Strict):
    studentId: str
    stopId: str
    reason: str


class Totals(Strict):
    distanceMeters: float
    durationSeconds: float
    stops: int
    students: int
    vehiclesUsed: int
    capacityUtilisation: float


class Plan(Strict):
    rank: int
    routes: list[Route]
    totals: Totals
    unallocatedStudents: list[Unallocated]
    constraintViolations: list[str]


class Reason(Strict):
    code: str
    message: str


class Baseline(Strict):
    version: str
    status: Literal["FEASIBLE", "INFEASIBLE", "NOT_FOUND"]
    method: Literal["sweep", "packing"] | None
    feasible: bool
    reasons: list[Reason]
    plan: Plan | None
    elapsedMs: int


class Current(Strict):
    feasible: bool
    plan: Plan


class Baselines(Strict):
    naive: Baseline
    current: Current | None


class SolverAttempt(Strict):
    """One search with one first-solution strategy. status is OR-Tools' own RoutingSearchStatus name."""

    strategy: str
    status: str
    outcome: Literal["plan", "same_plan", "incomplete", "no_plan"]
    elapsedMs: int
    stoppedByTimeLimit: bool
    startedFromPacking: bool


Termination = Literal["optimal", "feasible", "feasible_time_limit", "timed_out", "infeasible", "failed", "not_run"]


class SolverInfo(Strict):
    name: Literal["ortools"] = "ortools"
    version: str
    optimiserVersion: str
    elapsedMs: int
    timeLimitReached: bool
    # The strategy whose search found the best plan (rank 1); the first strategy when no plan was found.
    firstSolution: str
    metaheuristic: str
    startedFromPacking: bool
    # How the run ended (solver.termination_of); "infeasible" also when the proofs settled it before any search.
    termination: Termination = "not_run"
    attempts: list[SolverAttempt] = []


class OptimisationResponse(Strict):
    schemaVersion: SchemaVersion = SCHEMA_VERSION
    requestId: str
    status: Status
    statusReasons: list[Reason]
    proposals: list[Plan]
    baselines: Baselines
    solver: SolverInfo
