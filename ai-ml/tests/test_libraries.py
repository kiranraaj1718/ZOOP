"""Checks that the AI libraries work together on this Python version. These are not model results."""

import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor
from ortools.constraint_solver import pywrapcp, routing_enums_pb2
from ortools.sat.python import cp_model


def test_routing_solver_respects_capacity():
    distances = np.abs(np.subtract.outer([0, 10, 20, -10, -20], [0, 10, 20, -10, -20]))
    demand, capacities = [0, 3, 3, 3, 3], [6, 6]
    manager = pywrapcp.RoutingIndexManager(5, 2, 0)
    routing = pywrapcp.RoutingModel(manager)
    node = manager.IndexToNode
    transit = routing.RegisterTransitCallback(lambda a, b: int(distances[node(a), node(b)]))
    routing.SetArcCostEvaluatorOfAllVehicles(transit)
    load = routing.RegisterUnaryTransitCallback(lambda a: demand[node(a)])
    routing.AddDimensionWithVehicleCapacity(load, 0, capacities, True, "load")
    parameters = pywrapcp.DefaultRoutingSearchParameters()
    parameters.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION

    solution = routing.SolveWithParameters(parameters)

    assert solution is not None
    assert solution.ObjectiveValue() == 80  # One bus each way: 2 x 20 + 2 x 20


def test_exact_solver_proves_impossible_packing():
    """Nine seats are needed and ten exist, but three groups of three cannot fit two buses of five."""
    model = cp_model.CpModel()
    placed = [[model.new_bool_var(f"{group}-{bus}") for bus in range(2)] for group in range(3)]
    for group in placed:
        model.add_exactly_one(group)
    for bus in range(2):
        model.add(sum(3 * group[bus] for group in placed) <= 5)
    assert cp_model.CpSolver().solve(model) == cp_model.INFEASIBLE


def test_gradient_boosting_trains_with_missing_values():
    random = np.random.default_rng(0)
    features = pd.DataFrame({"distance": random.uniform(0, 1000, 500), "weather": random.choice([0, 1, np.nan], 500)})
    target = features["distance"] / 8
    model = LGBMRegressor(n_estimators=50, verbose=-1).fit(features, target)
    assert np.abs(model.predict(features) - target).mean() < 5
