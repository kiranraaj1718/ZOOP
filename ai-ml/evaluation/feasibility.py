"""
Exact feasibility search for a five-bus scenario (Phase 8.1, revised-method.json, configuration I5). Diagnostic only.

Each stop is entered and left in one of its directions (no turning at a stop); at most one route per bus reaches
the school; cycles are removed by cuts; and for every route over the time limit a cut forbids the shortest part of
it that touches the school and is already over the limit, timed exactly over its directions (problem.headings).
Seats are checked on the plan found. Every cut removes only what no valid plan can contain, so:

- FOUND: five routes within the limit (a plan exists; written to <log>.plan.json);
- INFEASIBLE, or a bound above the time the buses have: no plan exists (a proof);
- TIME: neither within the time limit (nothing is proven).

    python -m evaluation.feasibility <request.json> <seconds> <log>
"""
import json, math, sys, time
from ortools.linear_solver import pywraplp
from optimization.contract import OptimisationRequest
from optimization.problem import build_problem, SCHOOL, headings

req = OptimisationRequest.model_validate(json.load(open(sys.argv[1], encoding='utf-8')))
problem = build_problem(req)
limit_s = float(sys.argv[2])
g = problem.groups
morning = problem.direction == 'morning'
k = len(problem.vehicles)
nodes = [(i, h) for i, grp in enumerate(g) for h in grp.nodes]  # (stop, matrix node)
SCH = 'S'
cost = {}
for a, (i, h) in enumerate(nodes):
    for b, (j, m) in enumerate(nodes):
        if i != j:
            leg = problem.leg(h, m) if morning else problem.leg(m, h)
            if leg is not None:
                cost[a, b] = leg[1]
    leg = problem.leg(h, SCHOOL) if morning else problem.leg(SCHOOL, h)
    if leg is not None:
        cost[a, SCH] = leg[1]
solver = pywraplp.Solver.CreateSolver('SCIP')
x = {e: solver.BoolVar('') for e in cost}
y = [solver.BoolVar('') for _ in nodes]
out_of = {a: [] for a in range(len(nodes))}
into = {a: [] for a in range(len(nodes))}
for (a, b) in cost:
    out_of[a].append(x[a, b])
    if b != SCH:
        into[b].append(x[a, b])
for i in range(len(g)):
    solver.Add(sum(y[a] for a, (s, _) in enumerate(nodes) if s == i) == 1)
for a in range(len(nodes)):
    solver.Add(sum(out_of[a]) == y[a])
    solver.Add(sum(into[a]) <= y[a])
solver.Add(sum(x[a, SCH] for a in range(len(nodes)) if (a, SCH) in x) <= k)
# No two stops follow each other (a 2-cycle), added at once instead of one cut at a time.
pair = {}
for (a, b), v in x.items():
    if b != SCH:
        i, j = nodes[a][0], nodes[b][0]
        pair.setdefault((min(i, j), max(i, j)), []).append(v)
for vs in pair.values():
    solver.Add(sum(vs) <= 1)
solver.Minimize(sum(c * x[e] for e, c in cost.items()))
service = sum(grp.service_seconds for grp in g)
started = time.perf_counter()
best = 0
cuts = 0
final = 'TIME'
limitcuts = [0]
L = max(v.limit_seconds for v in problem.vehicles)
while True:
    left = limit_s - (time.perf_counter() - started)
    if left <= 5:
        break
    solver.SetTimeLimit(int(left * 1000))
    status = solver.Solve()
    bound = solver.Objective().BestBound()
    if status not in (solver.OPTIMAL, solver.FEASIBLE):
        final = 'INFEASIBLE' if status == solver.INFEASIBLE else f'STATUS_{status}'
        break
    best = max(best, bound)
    open(sys.argv[3], 'a').write(f'{(bound + service) / 60:.1f} {cuts} {time.perf_counter() - started:.0f}\n')
    print(f'status {status} bound {(bound + service) / 60:.1f} min cuts {cuts} t {time.perf_counter() - started:.0f}s', flush=True)
    if status != solver.OPTIMAL:
        break
    succ = {}
    for (a, b), v in x.items():
        if v.solution_value() > 0.5:
            succ[nodes[a][0]] = SCH if b == SCH else nodes[b][0]
    seen = set(); found = []
    for s0 in range(len(g)):
        if s0 in seen:
            continue
        path = []; cur = s0; on = {}
        while cur != SCH and cur not in seen and cur not in on:
            on[cur] = len(path); path.append(cur); cur = succ[cur]
        if cur != SCH and cur in on:
            found.append(set(path[on[cur]:]))
        seen.update(path)
    if not found:
        # Paths in route order (morning: ... -> school; evening: school -> ...), each timed exactly over its directions.
        pred = {v: u for u, v in succ.items() if v != SCH}
        vehicle = problem.vehicles[0]
        def duration(stops):
            taken = headings(problem, vehicle, [g[i] for i in stops])
            return math.inf if taken is None else taken[2] + sum(g[i].service_seconds for i in stops)
        long = 0
        routes = []
        for s0 in range(len(g)):
            if s0 in pred:
                continue
            chain = [s0]
            while succ[chain[-1]] != SCH:
                chain.append(succ[chain[-1]])
            order = chain if morning else list(reversed(chain))
            routes.append((order, duration(order)))
            if routes[-1][1] > L:
                # The shortest part touching the school that is already over the limit: no route may contain it.
                for m in range(1, len(chain) + 1):
                    part = chain[-m:] if morning else list(reversed(chain[-m:]))
                    if duration(part) > L:
                        break
                arcs = list(zip(part, part[1:])) if morning else list(zip(reversed(part), list(reversed(part))[1:]))
                last = part[-1] if morning else part[0]
                terms = [v for (a, b), v in x.items() if (b == SCH and nodes[a][0] == last)]
                for (i, j) in arcs:
                    terms += [v for (a, b), v in x.items() if b != SCH and nodes[a][0] == i and nodes[b][0] == j]
                solver.Add(sum(terms) <= len(arcs))
                long += 1
                limitcuts[0] += 1
        open(sys.argv[3], 'a').write('routes ' + json.dumps([round(d / 60, 1) for _, d in routes]) + f' limit cuts {limitcuts[0]}\n')
        if not long:
            seats = sorted(sum(g[i].size for i in o) for o, _ in routes)
            final = 'FOUND'
            json.dump({'routes': [[g[i].stop_id for i in o] for o, _ in routes], 'minutes': [round(d / 60, 1) for _, d in routes], 'students': seats}, open(sys.argv[3] + '.plan.json', 'w'))
            break
        continue
    for cs in found:
        solver.Add(sum(v for (a, b), v in x.items() if nodes[a][0] in cs and (b == SCH or nodes[b][0] not in cs)) >= 1)
        cuts += 1
result = {'boundMinutes': round((best + service) / 60, 1), 'availableMinutes': round(sum(v.limit_seconds for v in problem.vehicles) / 60, 1), 'cuts': cuts, 'limitCuts': limitcuts[0], 'final': final, 'seconds': round(time.perf_counter() - started)}
print(json.dumps(result))
open(sys.argv[3], 'a').write(json.dumps(result) + '\n')
