"""I3. Lower bound: at most k paths cover every stop and meet the school, no cycles (lazy cuts), stop-level cheapest arcs."""
import json, math, sys, time
sys.path.insert(0, '.')
from ortools.linear_solver import pywraplp
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem
from evaluation.diagnose import stop_time, school_time

req = OptimisationRequest.model_validate(json.load(open(sys.argv[1], encoding='utf-8')))
problem = build_problem(req)
limit_s = float(sys.argv[2]) if len(sys.argv) > 2 else 600
g = problem.groups
n = len(g)
morning = problem.direction == 'morning'
k = len(problem.vehicles)
S = n  # school index
# cost[i][j]: time when j follows i on a morning route (i -> j); evening reversed so that "successor" always points to school.
cost = {}
for i in range(n):
    for j in range(n):
        if i != j:
            t = stop_time(problem, g[i], g[j]) if morning else stop_time(problem, g[j], g[i])
            if math.isfinite(t):
                cost[i, j] = t
    t = school_time(problem, g[i], morning)
    if math.isfinite(t):
        cost[i, S] = t
service = sum(x.service_seconds for x in g)
solver = pywraplp.Solver.CreateSolver('SCIP')
x = {a: solver.BoolVar(f'x{a[0]}_{a[1]}') for a in cost}
for i in range(n):
    solver.Add(sum(x[i, j] for j in list(range(n)) + [S] if (i, j) in x) == 1)  # one successor
    solver.Add(sum(x[j, i] for j in range(n) if (j, i) in x) <= 1)  # at most one predecessor
solver.Add(sum(x[i, S] for i in range(n) if (i, S) in x) <= k)
solver.Minimize(sum(c * x[a] for a, c in cost.items()))
cuts = 0
started = time.perf_counter()
best_bound = 0
while True:
    left = limit_s - (time.perf_counter() - started)
    if left <= 5:
        break
    solver.SetTimeLimit(int(left * 1000))
    status = solver.Solve()
    bound = solver.Objective().BestBound()
    obj = solver.Objective().Value() if status in (solver.OPTIMAL, solver.FEASIBLE) else None
    print(f'status {status} bound {(bound + service) / 60:.1f} min obj {None if obj is None else round((obj + service) / 60, 1)} cuts {cuts} t {time.perf_counter() - started:.0f}s', flush=True)
    if status != solver.OPTIMAL:
        break
    # The bound of this (relaxed) model is valid at every step; cuts only raise it.
    best_bound = max(best_bound, bound)
    succ = {i: j for (i, j), v in x.items() if v.solution_value() > 0.5}
    # Cycles: follow successors; a component never reaching the school is a cycle.
    seen = set(); found = []
    for s in range(n):
        if s in seen:
            continue
        path = []; cur = s; onpath = {}
        while cur != S and cur not in seen and cur not in onpath:
            onpath[cur] = len(path); path.append(cur); cur = succ[cur]
        if cur != S and cur in onpath:
            found.append(path[onpath[cur]:])
        seen.update(path)
    if not found:
        print('no cycles: optimal relaxation', flush=True)
        break
    for cyc in found:
        cs = set(cyc)
        solver.Add(sum(x[i, j] for i in cs for j in list(range(n)) + [S] if j not in cs and (i, j) in x) >= 1)
        cuts += 1
print(json.dumps({'boundMinutes': round((best_bound + service) / 60, 1), 'availableMinutes': round(sum(v.limit_seconds for v in problem.vehicles) / 60, 1), 'cuts': cuts}))
