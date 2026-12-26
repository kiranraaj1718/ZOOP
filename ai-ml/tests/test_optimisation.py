"""Route optimisation on small problems that can be checked by hand. No demonstration data is used here."""

import itertools
import math

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from api.main import create_app
from api.settings import Settings
from optimization.baseline import VERSION, bearing, solve_baseline
from optimization.checks import pack
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem, measure, nearest_order
from optimization.service import optimise

SCHOOL = (76.95, 11.0)


def north_east(meters_north: float, meters_east: float) -> tuple[float, float]:
    lat = SCHOOL[1] + meters_north / 111_195
    lon = SCHOOL[0] + meters_east / (111_195 * math.cos(math.radians(SCHOOL[1])))
    return (lon, lat)


def straight(a, b) -> float:
    dx = (a[0] - b[0]) * 111_195 * math.cos(math.radians(SCHOOL[1]))
    dy = (a[1] - b[1]) * 111_195
    return math.hypot(dx, dy)


def request(stops, vehicles, direction="morning", limit=3600, keep="prefer", allow=False, seconds=2, matrix=None, **extra):
    """stops: [(north, east, students)]; vehicles: [capacity or dict]. Roads are 1.3 x straight, at 10 m/s."""
    places = [SCHOOL] + [north_east(n, e) for n, e, _ in stops]
    distance = matrix or [[0.0 if i == j else straight(a, b) * 1.3 for j, b in enumerate(places)] for i, a in enumerate(places)]
    duration = [[None if value is None else value / 10 for value in row] for row in distance]
    counter = iter(range(1, 10_000))
    return OptimisationRequest.model_validate(
        {
            "schemaVersion": "1.1",
            "requestId": "test-request",
            "direction": direction,
            "school": {"nodeIndex": 0, "location": SCHOOL},
            "vehicles": [
                {"vehicleId": f"bus-{i}", "capacity": v, "available": True} if isinstance(v, int) else {"vehicleId": f"bus-{i}", **v}
                for i, v in enumerate(vehicles, start=1)
            ],
            "stops": [
                {
                    "stopId": f"stop-{i:02d}",
                    "nodeIndex": i,
                    "location": places[i],
                    "studentIds": [f"s-{next(counter):04d}" for _ in range(count)],
                    "serviceSeconds": 40,
                }
                for i, (_, _, count) in enumerate(stops, start=1)
            ],
            "matrix": {"source": "osrm", "distanceMeters": distance, "durationSeconds": duration, "trafficFactor": 1.25},
            "constraints": {"schoolTime": 8 * 3600, "maxRouteDurationSeconds": limit, "keepStopTogether": keep, "allowUnallocated": allow},
            "solver": {"timeLimitSeconds": seconds, "alternatives": 1, "seed": 42},
            **extra,
        }
    )


RING = [(3000 * math.cos(a), 3000 * math.sin(a), 3) for a in [i * math.pi / 6 for i in range(12)]]


def students_of(plan):
    return sorted(student for route in plan.routes for stop in route.stops for student in stop.studentIds)


class TestContract:
    def test_refuses_a_matrix_of_the_wrong_size_negative_values_and_repeated_students(self):
        good = request([(1000, 0, 2), (2000, 0, 2)], [10]).model_dump()
        bad = dict(good, matrix=dict(good["matrix"], distanceMeters=good["matrix"]["distanceMeters"][:2]))
        with pytest.raises(ValidationError, match="3 x 3"):
            OptimisationRequest.model_validate(bad)
        negative = [row[:] for row in good["matrix"]["durationSeconds"]]
        negative[1][2] = -5
        with pytest.raises(ValidationError, match="negative"):
            OptimisationRequest.model_validate(dict(good, matrix=dict(good["matrix"], durationSeconds=negative)))
        twice = [dict(stop) for stop in good["stops"]]
        twice[1]["studentIds"] = twice[0]["studentIds"]
        with pytest.raises(ValidationError, match="student appears"):
            OptimisationRequest.model_validate(dict(good, stops=twice))

    def test_a_vehicle_limit_cannot_be_longer_than_the_general_one(self):
        with pytest.raises(ValidationError, match="longer than the general"):
            request([(1000, 0, 2)], [{"capacity": 10, "available": True, "maxRouteDurationSeconds": 7200}])


class TestBaseline:
    def test_is_the_approved_version_and_gives_the_same_plan_every_time(self):
        problem = build_problem(request(RING, [20, 20]))
        first, _ = solve_baseline(problem)
        second, _ = solve_baseline(build_problem(request(RING, [20, 20])))
        assert first.version == VERSION == "naive 1.0.0"
        assert first.model_dump(exclude={"elapsedMs"}) == second.model_dump(exclude={"elapsedMs"})
        assert first.status == "FEASIBLE" and first.feasible and first.method == "sweep"
        assert len(students_of(first.plan)) == 36

    def test_bearings_go_clockwise_from_north(self):
        problem = build_problem(request([(1000, 0, 1), (0, 1000, 1), (-1000, 0, 1), (0, -1000, 1)], [10]))
        assert [round(bearing(problem, g)) for g in problem.groups] == [0, 90, 180, 270]

    def test_a_morning_route_starts_furthest_from_the_school_then_takes_the_nearest_stop(self):
        problem = build_problem(request([(1000, 0, 1), (3000, 0, 1), (2000, 0, 1)], [10]))
        assert [g.stop_id for g in nearest_order(problem, problem.groups)] == ["stop-02", "stop-03", "stop-01"]
        evening = build_problem(request([(1000, 0, 1), (3000, 0, 1), (2000, 0, 1)], [10], direction="evening"))
        assert [g.stop_id for g in nearest_order(evening, evening.groups)] == ["stop-01", "stop-03", "stop-02"]

    def test_the_nearest_next_stop_is_measured_in_the_driving_direction(self):
        # From stop 1 the bus drives on. Stop 2 is near in that direction and stop 3 far (one-way streets);
        # the way back to stop 1 is the other way round, and must not decide.
        places = [SCHOOL, north_east(3000, 0), north_east(2000, 0), north_east(2000, 300)]
        matrix = [[0.0 if i == j else straight(a, b) * 1.3 for j, b in enumerate(places)] for i, a in enumerate(places)]
        matrix[1][2], matrix[2][1] = 1300.0, 6000.0
        matrix[1][3], matrix[3][1] = 5000.0, 100.0
        problem = build_problem(request([(3000, 0, 1), (2000, 0, 1), (2000, 300, 1)], [10], matrix=matrix))
        assert [g.stop_id for g in nearest_order(problem, problem.groups)] == ["stop-01", "stop-02", "stop-03"]

    def test_fills_the_largest_bus_first_and_never_beyond_its_seats(self):
        result, assignment = solve_baseline(build_problem(request(RING, [10, 30, 20])))
        assert result.feasible
        loads = {route.vehicleId: route.students for route in result.plan.routes}
        assert all(route.students <= route.capacity for route in result.plan.routes)
        assert loads["bus-2"] == 30  # the 30-seat bus first, filled before the next bus is opened

    def test_tries_every_starting_stop_and_keeps_the_shortest(self):
        # Three clusters; the first one lies across north (350 to 2 degrees). A sweep that starts at north puts
        # the stop at 2 degrees with the eastern cluster; only a start at 350 degrees keeps each cluster whole.
        def at(degrees):
            return (3000 * math.cos(math.radians(degrees)), 3000 * math.sin(math.radians(degrees)), 2)

        bearings = [350, 352, 354, 2, 120, 122, 124, 240, 242, 244]
        problem = build_problem(request([at(b) for b in bearings], [8, 6, 6]))
        result, _ = solve_baseline(problem)
        groups = sorted(sorted(stop.stopId for stop in route.stops) for route in result.plan.routes)
        assert groups == [["stop-01", "stop-02", "stop-03", "stop-04"], ["stop-05", "stop-06", "stop-07"], ["stop-08", "stop-09", "stop-10"]]

    def test_respects_the_time_limit_by_opening_the_next_bus(self):
        far = [(8000 * math.cos(a), 8000 * math.sin(a), 1) for a in [0, 2, 4]]
        result, _ = solve_baseline(build_problem(request(far, [50, 50, 50], limit=1500)))
        assert result.feasible and len(result.plan.routes) == 3


class TestProofs:
    def test_too_few_seats_is_proven_infeasible(self):
        result = optimise(request(RING, [10, 10]))
        assert result.status == "INFEASIBLE"
        assert [r.code for r in result.statusReasons] == ["TOO_FEW_SEATS"]
        assert "16 more seats" in result.statusReasons[0].message
        assert not result.baselines.naive.feasible

    def test_a_group_that_must_stay_together_and_fits_no_bus_is_proven_infeasible(self):
        result = optimise(request([(1000, 0, 12)], [10, 10], keep="require"))
        assert result.status == "INFEASIBLE" and result.statusReasons[0].code == "GROUP_TOO_LARGE"

    def test_an_oversized_group_is_split_the_same_way_for_both_when_allowed(self):
        result = optimise(request([(1000, 0, 12)], [10, 10]))
        assert result.status == "FEASIBLE"
        sizes = sorted(len(stop.studentIds) for route in result.proposals[0].routes for stop in route.stops)
        base = sorted(len(stop.studentIds) for route in result.baselines.naive.plan.routes for stop in route.stops)
        assert sizes == base == [2, 10]

    def test_groups_that_cannot_be_packed_are_proven_infeasible_by_the_packing_check(self):
        # 9 students and 10 seats, but three groups of 3 do not fit two buses of 5.
        problem = build_problem(request([(1000, 0, 3), (2000, 0, 3), (3000, 0, 3)], [5, 5]))
        assert pack(problem).status == "IMPOSSIBLE"
        result = optimise(request([(1000, 0, 3), (2000, 0, 3), (3000, 0, 3)], [5, 5]))
        assert result.status == "INFEASIBLE" and result.statusReasons[0].code == "SEATS_DO_NOT_FIT"

    def test_when_nothing_proves_it_a_failed_search_is_no_solution_found_not_infeasible(self):
        # Seats fit (packing succeeds), each stop alone is within the limit, but the one bus cannot drive both
        # in time. None of the proofs covers that, so the answer must not claim infeasibility.
        stops = [(4000, 0, 2), (-4000, 0, 2)]
        result = optimise(request(stops, [10], limit=900, seconds=1))
        assert result.status == "NO_SOLUTION_FOUND"
        assert result.baselines.naive.status == "NOT_FOUND" and not result.baselines.naive.feasible

    def test_a_stop_without_roads_is_left_out_for_both_or_proves_infeasibility(self):
        stops = [(1000, 0, 2), (2000, 0, 2)]
        base = request(stops, [10]).model_dump()
        for name in ("distanceMeters", "durationSeconds"):
            rows = base["matrix"][name]
            for i in range(3):
                if i != 2:
                    rows[i][2] = rows[2][i] = None
        strict = optimise(OptimisationRequest.model_validate(base))
        assert strict.status == "INFEASIBLE" and strict.statusReasons[0].code == "UNREACHABLE"
        base["constraints"]["allowUnallocated"] = True
        lenient = optimise(OptimisationRequest.model_validate(base))
        assert lenient.status == "PARTIAL"
        left = {u.reason for u in lenient.proposals[0].unallocatedStudents}
        assert left == {"UNREACHABLE"}
        assert students_of(lenient.proposals[0]) == students_of(lenient.baselines.naive.plan)


class TestOptimiser:
    def test_never_longer_than_the_baseline_here_never_over_capacity_and_places_the_same_students(self):
        result = optimise(request(RING + [(1500, 1500, 4), (-1500, 900, 5)], [20, 15, 15], seconds=3))
        assert result.status == "FEASIBLE"
        best, base = result.proposals[0], result.baselines.naive.plan
        assert not best.constraintViolations and not base.constraintViolations
        assert all(route.students <= route.capacity for route in best.routes)
        assert students_of(best) == students_of(base)
        assert best.totals.distanceMeters <= base.totals.distanceMeters
        assert result.solver.optimiserVersion == "bell-cvrp 1.1.0"

    def test_follows_road_distances_in_the_driving_direction(self):
        # From stop 1 to stop 2 is short, from 2 to 1 a long detour (a one-way street).
        places = [SCHOOL, north_east(2000, 0), north_east(1000, 0)]
        matrix = [[0.0 if i == j else straight(a, b) * 1.3 for j, b in enumerate(places)] for i, a in enumerate(places)]
        matrix[2][1] = 9000.0
        problem = build_problem(request([(2000, 0, 1), (1000, 0, 1)], [10], matrix=matrix))
        a, b = problem.groups
        assert measure(problem, problem.vehicles[0], [a, b]).distance < measure(problem, problem.vehicles[0], [b, a]).distance
        result = optimise(request([(2000, 0, 1), (1000, 0, 1)], [10], matrix=matrix))
        assert [s.stopId for s in result.proposals[0].routes[0].stops] == ["stop-01", "stop-02"]

    def test_keeps_the_limit_of_a_bus_that_makes_another_trip_with_the_drive_from_the_school(self):
        stops = [(3000, 0, 2), (3200, 0, 2)]
        second = {"capacity": 10, "available": True, "maxRouteDurationSeconds": 700, "schoolLegCountsInTime": True}
        result = optimise(request(stops, [second, 10]))
        assert result.status == "FEASIBLE"
        for route in result.proposals[0].routes:
            if route.vehicleId == "bus-1":
                assert route.durationSeconds <= 700
        assert not result.proposals[0].constraintViolations

    def test_evening_routes_start_at_the_school(self):
        result = optimise(request(RING, [20, 20], direction="evening"))
        assert result.status == "FEASIBLE"
        for route in result.proposals[0].routes:
            assert route.stops[0].loadAfter == route.students - len(route.stops[0].studentIds)
            assert route.stops[-1].loadAfter == 0

    def test_unavailable_buses_are_never_used(self):
        result = optimise(request(RING, [{"capacity": 40, "available": False}, 20, 20]))
        assert {route.vehicleId for route in result.proposals[0].routes} <= {"bus-2", "bus-3"}
        assert {route.vehicleId for route in result.baselines.naive.plan.routes} <= {"bus-2", "bus-3"}

    def test_measures_the_current_routes_with_the_same_rule(self):
        stops = [(1000, 0, 2), (2000, 0, 2)]
        current = [{"vehicleId": "bus-1", "stops": [{"stopId": "stop-01", "studentIds": ["s-0001", "s-0002"]}, {"stopId": "stop-02", "studentIds": ["s-0003", "s-0004"]}]}]
        result = optimise(request(stops, [10], currentRoutes=current))
        measured = result.baselines.current.plan.totals.distanceMeters
        assert measured > result.proposals[0].totals.distanceMeters  # 1 -> 2 -> school drives past the school's side

    def test_counts_only_the_students_seated_on_a_current_route(self):
        # Stop 2 has two students; only one is seated on the route in force, the other has no seat yet.
        stops = [(1000, 0, 2), (2000, 0, 2)]
        current = [{"vehicleId": "bus-1", "stops": [{"stopId": "stop-01", "studentIds": ["s-0001", "s-0002"]}, {"stopId": "stop-02", "studentIds": ["s-0003"]}]}]
        plan = optimise(request(stops, [10], allow=True, currentRoutes=current)).baselines.current.plan
        carried = [student for route in plan.routes for stop in route.stops for student in stop.studentIds]
        assert sorted(carried) == ["s-0001", "s-0002", "s-0003"]
        assert plan.routes[0].students == 3 and plan.routes[0].stops[-1].loadAfter == 3
        assert [item.studentId for item in plan.unallocatedStudents] == ["s-0004"]


TURN = 800.0  # metres of detour to turn round somewhere, because a bus does not turn at a stop


def street(positions, direction="morning", limit=3600, vehicles=(20,), traffic=None, seconds=2, allow=False):
    """
    Stops on one straight street north of the school at the given metres, each passable heading north (+1) or
    south (-1): schema 1.2, two nodes per stop. Driving on in the same heading costs the distance; turning round
    costs TURN more, twice if the bus must go back the way it came.
    """
    nodes = [(0.0, 0)] + [(p, h) for p in positions for h in (+1, -1)]

    def cost(a, b):
        (p1, h1), (p2, h2) = a, b
        if a == b:
            return 0.0
        gap = abs(p2 - p1)
        if h1 == 0:  # from the school: any heading
            return gap + (0.0 if h2 * (p2 - p1) >= 0 else TURN)
        if h2 == 0:
            return gap + (0.0 if h1 * (p2 - p1) >= 0 else TURN)
        if h1 == h2:
            return gap + (0.0 if h1 * (p2 - p1) >= 0 else 2 * TURN)
        return gap + TURN

    distance = [[cost(a, b) for b in nodes] for a in nodes]
    counter = iter(range(1, 10_000))
    body = {
        "schemaVersion": "1.2",
        "requestId": "street",
        "direction": direction,
        "school": {"nodeIndex": 0, "location": SCHOOL},
        "vehicles": [
            {"vehicleId": f"bus-{i}", "capacity": v, "available": True, **({"trafficFactor": traffic} if traffic else {})}
            for i, v in enumerate(vehicles, start=1)
        ],
        "stops": [
            {
                "stopId": f"stop-{i + 1:02d}",
                "nodeIndexes": [2 * i + 1, 2 * i + 2],
                "location": north_east(p, 0),
                "studentIds": [f"s-{next(counter):04d}"],
                "serviceSeconds": 40,
            }
            for i, p in enumerate(positions)
        ],
        "matrix": {"source": "osrm", "distanceMeters": distance, "durationSeconds": [[v / 10 for v in row] for row in distance], "trafficFactor": 1.25},
        "constraints": {"schoolTime": 8 * 3600, "maxRouteDurationSeconds": limit, "keepStopTogether": "prefer", "allowUnallocated": allow},
        "solver": {"timeLimitSeconds": seconds, "alternatives": 1, "seed": 42},
    }
    return OptimisationRequest.model_validate(body), distance


def brute_force(distance, nodes_of, order, direction):
    """The quickest route for a stop order over every choice of heading, the slow way."""
    best = None
    for pick in itertools.product(*[nodes_of[i] for i in order]):
        path = list(pick) + [0] if direction == "morning" else [0] + list(pick)
        total = sum(distance[a][b] for a, b in zip(path, path[1:]))
        best = total if best is None else min(best, total)
    return best


class TestNoTurningAtStops:
    def test_a_stop_order_is_measured_with_the_quickest_headings_as_publishing_does(self):
        for direction in ("morning", "evening"):
            req, distance = street([1000, 2000, 3000, 2500], direction=direction)
            problem = build_problem(req)
            nodes_of = [group.nodes for group in problem.groups]
            for order in itertools.permutations(range(4)):
                measured = measure(problem, problem.vehicles[0], [problem.groups[i] for i in order])
                assert measured.distance == brute_force(distance, nodes_of, order, direction)
                # Every stop is passed in exactly one of its two directions.
                assert [problem.groups[i].nodes.index(n) in (0, 1) for i, n in zip(order, measured.nodes)] == [True] * 4

    def test_going_back_to_a_stop_behind_the_bus_costs_a_turn(self):
        req, _ = street([1000, 2000])
        problem = build_problem(req)
        near, far = problem.groups
        # Morning from the far stop towards the school: no turn. The other way round: north to the near stop,
        # on to the far one, which is then passed heading south after one turn, and back to the school.
        assert measure(problem, problem.vehicles[0], [far, near]).distance == 2000
        assert measure(problem, problem.vehicles[0], [near, far]).distance == 1000 + TURN + 2000

    def test_the_optimiser_and_the_baseline_use_one_heading_per_stop_and_the_same_measure(self):
        positions = [600, 1400, 2100, 2900, 3300, 4100, 900, 3700]
        req, distance = street(positions, vehicles=(3, 3, 3))
        result = optimise(req)
        assert result.status == "FEASIBLE" and result.schemaVersion == "1.2"
        problem = build_problem(req)
        index = {group.stop_id: group.index for group in problem.groups}
        nodes_of = [group.nodes for group in problem.groups]
        for plan in (result.proposals[0], result.baselines.naive.plan):
            assert not plan.constraintViolations
            assert sorted(stop.stopId for route in plan.routes for stop in route.stops) == sorted(index)
            for route in plan.routes:
                order = [index[stop.stopId] for stop in route.stops]
                assert route.distanceMeters == round(brute_force(distance, nodes_of, order, "morning"), 1)
        assert result.proposals[0].totals.distanceMeters <= result.baselines.naive.plan.totals.distanceMeters

    def test_when_everybody_must_be_placed_a_plan_that_leaves_a_stop_out_is_no_solution(self):
        # One bus; each stop alone fits the limit, both together do not; the seats suffice: nothing proves it.
        # The far stop alone: 9000 m at 10 m/s x 1.25 + 40 s = 1165 s; with the near one on the way 1205 s.
        req, _ = street([1000, 9000], limit=1180, vehicles=(10,))
        result = optimise(req)
        assert result.status == "NO_SOLUTION_FOUND"
        assert result.proposals == []
        assert [reason.code for reason in result.statusReasons] == ["NO_SOLUTION_FOUND"]

    def test_a_vehicle_takes_its_own_traffic_factor(self):
        plain, _ = street([1000, 2000])
        slow, _ = street([1000, 2000], traffic=2.0)
        p, q = build_problem(plain), build_problem(slow)
        a = measure(p, p.vehicles[0], list(reversed(p.groups)))
        b = measure(q, q.vehicles[0], list(reversed(q.groups)))
        assert a.distance == b.distance
        assert round(a.duration - 80, 6) == round(200 * 1.25, 6) and round(b.duration - 80, 6) == round(200 * 2.0, 6)

    def test_one_node_per_stop_in_schema_1_2_gives_the_plan_of_schema_1_1(self):
        old = request(RING + [(1500, 1500, 4)], [20, 15, 15], seconds=2)
        body = old.model_dump(mode="json")
        body["schemaVersion"] = "1.2"
        for stop in body["stops"]:
            stop["nodeIndexes"], stop["nodeIndex"] = [stop["nodeIndex"]], None
        new = OptimisationRequest.model_validate(body)
        a, b = optimise(old), optimise(new)
        assert a.baselines.naive.plan == b.baselines.naive.plan
        assert a.proposals[0].totals == b.proposals[0].totals

    def test_the_contract_keeps_the_nodes_of_each_version_apart(self):
        req, _ = street([1000, 2000])
        body = req.model_dump(mode="json")
        with pytest.raises(ValidationError):
            OptimisationRequest.model_validate(dict(body, schemaVersion="1.1"))
        gap = dict(body, stops=[dict(body["stops"][0], nodeIndexes=[1, 3]), dict(body["stops"][1], nodeIndexes=[2, 4])])
        with pytest.raises(ValidationError):
            OptimisationRequest.model_validate(gap)
        with pytest.raises(ValidationError):
            request([(1000, 0, 2)], [{"capacity": 10, "available": True, "trafficFactor": 1.5}])


class TestEndpoint:
    def test_needs_the_key_checks_the_contract_and_answers(self):
        client = TestClient(create_app(Settings(internal_key="k" * 32)))
        body = request([(1000, 0, 2)], [10]).model_dump(mode="json")
        assert client.post("/optimisation", json=body).status_code == 401
        headers = {"X-Internal-Key": "k" * 32}
        broken = dict(body, stops=[])
        refused = client.post("/optimisation", json=broken, headers=headers)
        assert refused.status_code == 422 and refused.json()["error"]["code"] == "VALIDATION_FAILED"
        answered = client.post("/optimisation", json=body, headers=headers)
        assert answered.status_code == 200
        assert answered.json()["status"] == "FEASIBLE" and answered.json()["schemaVersion"] == "1.1"


class TestSolverReporting:
    """OR-Tools' own status per search, the strategy that found the proposed plan and how the run ended."""

    def test_status_names_come_from_the_installed_library(self):
        from optimization.solver import ROUTING_STATUS

        assert ROUTING_STATUS[1] == "ROUTING_SUCCESS"
        assert ROUTING_STATUS[3] == "ROUTING_FAIL"
        assert ROUTING_STATUS[4] == "ROUTING_FAIL_TIMEOUT"
        assert ROUTING_STATUS[6] == "ROUTING_INFEASIBLE"
        assert ROUTING_STATUS[7] == "ROUTING_OPTIMAL"

    def test_the_time_limit_is_read_from_the_status_and_for_guided_local_search_from_the_time_used(self):
        from optimization.solver import stopped_by_time_limit

        assert stopped_by_time_limit("ROUTING_FAIL_TIMEOUT", 0.1, 10)
        assert stopped_by_time_limit("ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED", 0.1, 10)
        assert stopped_by_time_limit("ROUTING_SUCCESS", 9.8, 10)
        assert not stopped_by_time_limit("ROUTING_SUCCESS", 2.0, 10)
        assert not stopped_by_time_limit("ROUTING_OPTIMAL", 10.0, 10)
        assert not stopped_by_time_limit("ROUTING_FAIL", 0.2, 10)

    def test_the_ending_distinguishes_optimal_feasible_time_limit_timed_out_infeasible_and_failed(self):
        from optimization.solver import Attempt, termination_of

        def attempt(status, outcome, limit=False):
            return Attempt("PATH_CHEAPEST_ARC", status, outcome, 10, limit, False)

        assert termination_of([attempt("ROUTING_OPTIMAL", "plan")]) == "optimal"
        assert termination_of([attempt("ROUTING_SUCCESS", "plan")]) == "feasible"
        assert termination_of([attempt("ROUTING_SUCCESS", "plan", True)]) == "feasible_time_limit"
        assert termination_of([attempt("ROUTING_FAIL", "no_plan"), attempt("ROUTING_SUCCESS", "same_plan")]) == "feasible"
        assert termination_of([attempt("ROUTING_FAIL_TIMEOUT", "no_plan", True)]) == "timed_out"
        assert termination_of([attempt("ROUTING_SUCCESS", "incomplete", True)]) == "timed_out"
        assert termination_of([attempt("ROUTING_INFEASIBLE", "no_plan")]) == "infeasible"
        assert termination_of([attempt("ROUTING_FAIL", "no_plan")]) == "failed"
        assert termination_of([attempt("ROUTING_INVALID", "no_plan")]) == "failed"
        assert termination_of([]) == "not_run"

    def test_a_quick_failure_is_not_blamed_on_the_time_limit(self):
        result = optimise(request([(4000, 0, 2), (-4000, 0, 2)], [10], limit=900, seconds=1))
        assert result.status == "NO_SOLUTION_FOUND"
        assert result.solver.termination == "failed"
        assert [(a.status, a.outcome, a.stoppedByTimeLimit) for a in result.solver.attempts] == [("ROUTING_FAIL", "no_plan", False)]
        assert result.statusReasons[0].message.startswith("The solver stopped without a plan before its time limit")
        assert not result.solver.timeLimitReached

    def test_a_plan_that_still_leaves_somebody_out_at_the_time_limit_is_timed_out(self):
        req, _ = street([1000, 9000], limit=1180, vehicles=(10,))
        result = optimise(req)
        assert result.solver.termination == "timed_out"
        assert [attempt.outcome for attempt in result.solver.attempts] == ["incomplete"]
        assert result.solver.timeLimitReached

    def test_a_plan_found_when_the_time_ran_out_says_so_and_names_each_search(self):
        req = request(RING, [20, 20], seconds=3)
        result = optimise(req.model_copy(update={"solver": req.solver.model_copy(update={"alternatives": 3})}))
        assert result.status == "FEASIBLE"
        assert result.solver.termination == "feasible_time_limit"
        assert [attempt.strategy for attempt in result.solver.attempts] == ["PATH_CHEAPEST_ARC", "SAVINGS", "PARALLEL_CHEAPEST_INSERTION"]
        assert all(attempt.status == "ROUTING_SUCCESS" for attempt in result.solver.attempts)
        kept = [attempt.strategy for attempt in result.solver.attempts if attempt.outcome == "plan"]
        assert result.solver.firstSolution in kept

    def test_reports_the_strategy_of_the_best_plan_not_the_first_strategy(self, monkeypatch):
        """Defect found on 26 December 2026: firstSolution was always PATH_CHEAPEST_ARC."""
        import optimization.service as service
        from optimization.solver import Attempt, Solved

        req = request([(3000, 0, 3), (0, 3000, 3)], [10, 10])
        problem = build_problem(req)
        north, east = problem.groups
        # The first strategy's plan drives one bus to both stops (9.4 km); the second strategy's sends one bus from
        # each stop straight to the school (7.8 km), so the second plan is proposed first.
        longer = {"bus-1": [east, north]}
        shorter = {"bus-1": [north], "bus-2": [east]}
        solved = Solved(
            [longer, shorter],
            20,
            True,
            "PATH_CHEAPEST_ARC",
            False,
            None,
            ["PATH_CHEAPEST_ARC", "SAVINGS"],
            [Attempt("PATH_CHEAPEST_ARC", "ROUTING_SUCCESS", "plan", 10, True, False), Attempt("SAVINGS", "ROUTING_SUCCESS", "plan", 10, True, False)],
            "feasible_time_limit",
        )
        monkeypatch.setattr(service, "solve_routes", lambda *args: solved)
        result = optimise(req)
        assert result.proposals[0].totals.distanceMeters < result.proposals[1].totals.distanceMeters
        assert len(result.proposals[0].routes) == 2
        assert result.solver.firstSolution == "SAVINGS"
