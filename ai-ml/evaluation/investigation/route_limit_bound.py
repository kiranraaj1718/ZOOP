"""I6. Relaxation with each route's limit (MTZ): k paths to the school, each <= limit and <= largest seats. Stop-level cheapest arcs."""
import json, math, sys, time
sys.path.insert(0, '.')
from ortools.linear_solver import pywraplp
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem
from evaluation.diagnose import stop_time, school_time

req = OptimisationRequest.model_validate(json.load(open(sys.argv[1], encoding='utf-8')))
problem = build_problem(req)
seconds = float(sys.argv[2])
backend = sys.argv[3] if len(sys.argv) > 3 else 'SCIP'
g = problem.groups
n = len(g)
morning = problem.direction == 'morning'
k = len(problem.vehicles)
L = max(v.limit_seconds for v in problem.vehicles)
Q = max(v.capacity for v in problem.vehicles)
S = n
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
svc = [x.service_seconds for x in g]
# Arcs that alone exceed the limit cannot be used.
cost = {a: c for a, c in cost.items() if svc[a[0]] + c + (svc[a[1]] + cost.get((a[1], S), 0) if a[1] != S else 0) <= L}
solver = pywraplp.Solver.CreateSolver(backend)
x = {a: solver.BoolVar(f'x{a[0]}_{a[1]}') for a in cost}
u = [solver.NumVar(svc[i] + cost.get((i, S), 0), L, f'u{i}') for i in range(n)]  # time from i (its stop included) to the school
q = [solver.NumVar(g[i].size, Q, f'q{i}') for i in range(n)]
for i in range(n):
    solver.Add(sum(x[i, j] for j in list(range(n)) + [S] if (i, j) in x) == 1)
    solver.Add(sum(x[j, i] for j in range(n) if (j, i) in x) <= 1)
for (i, j), c in cost.items():
    if j != S:
        solver.Add(u[i] >= svc[i] + c + u[j] - (L + svc[i] + c) * (1 - x[i, j]))
        solver.Add(q[i] >= g[i].size + q[j] - (Q + g[i].size) * (1 - x[i, j]))
solver.Add(sum(x[i, S] for i in range(n) if (i, S) in x) <= k)
solver.Minimize(sum(c * x[a] for a, c in cost.items()))
solver.SetTimeLimit(int(seconds * 1000))
solver.EnableOutput()
t0 = time.perf_counter()
status = solver.Solve()
names = {0: 'OPTIMAL', 1: 'FEASIBLE', 2: 'INFEASIBLE', 3: 'UNBOUNDED', 4: 'ABNORMAL', 6: 'NOT_SOLVED'}
out = {'status': names.get(status, status), 'seconds': round(time.perf_counter() - t0), 'availableMinutes': k * L / 60}
service = sum(svc)
out['boundMinutes'] = round((solver.Objective().BestBound() + service) / 60, 1) if status in (0, 1, 6) else None
if status in (0, 1):
    out['objectiveMinutes'] = round((solver.Objective().Value() + service) / 60, 1)
    succ = {i: j for (i, j), v in x.items() if v.solution_value() > 0.5}
    pred = {j: i for i, j in succ.items() if j != S}
    paths = []
    for s in range(n):
        if s not in pred:
            p = [s]
            while succ[p[-1]] != S:
                p.append(succ[p[-1]])
            paths.append(p)
    out['paths'] = [[g[i].stop_id for i in (p if morning else list(reversed(p)))] for p in paths]
    out['pathMinutes'] = [round(u[p[0]].solution_value() / 60, 1) for p in paths]
print(json.dumps({k2: v for k2, v in out.items() if k2 != 'paths'}))
json.dump(out, open(sys.argv[4] if len(sys.argv) > 4 else 'mtz.json', 'w'), indent=1)
