"""I2. Balance first: OR-Tools minimising the longest route, limit relaxed by a factor (argument 3)."""
import json, sys, time
sys.path.insert(0, '.')
from ortools.constraint_solver import pywrapcp, routing_enums_pb2
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem, to_plan, Vehicle
from optimization.solver import _model, _parameters, _routes
import optimization.problem as P

req = OptimisationRequest.model_validate(json.load(open(sys.argv[1], encoding='utf-8')))
problem = build_problem(req)
secs = int(sys.argv[2]); relax = float(sys.argv[3]); strat = sys.argv[4] if len(sys.argv) > 4 else 'PARALLEL_CHEAPEST_INSERTION'
print([ (v.vehicle_id, v.capacity, v.limit_seconds/60, v.traffic) for v in problem.vehicles])
import dataclasses
relaxed = dataclasses.replace(problem, vehicles=[dataclasses.replace(v, limit_seconds=v.limit_seconds*relax) for v in problem.vehicles])
manager, routing, owner, first_of = _model(relaxed)
routing.GetDimensionOrDie('Time').SetGlobalSpanCostCoefficient(1000)
t=time.perf_counter()
sol = routing.SolveWithParameters(_parameters(strat, secs))
print('elapsed', round(time.perf_counter()-t,1))
if sol is None: print('none'); sys.exit()
a = _routes(relaxed, manager, routing, sol, owner)
plan = to_plan(problem, a)
print('placed', sum(len(s) for s in a.values()), 'of', len(problem.groups), 'unalloc', len(plan.unallocatedStudents))
print('km', round(plan.totals.distanceMeters/1000,1), 'minutes', sorted(round(r.durationSeconds/60,1) for r in plan.routes), 'viol', len(plan.constraintViolations))
