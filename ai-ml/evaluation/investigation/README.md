# Chennai five-bus investigation (Phase 8.1)

Scripts of the configurations in [revised-method.json](../revised-method.json), kept so that every result in
[results/phase-8.1-revised/investigation-chennai.json](../results/phase-8.1-revised/investigation-chennai.json) can be
repeated. Diagnostic only. Run from `ai-ml/` on an aligned request written by `node scripts/diagnose-optimisation.mjs`:

| Configuration | Script | Example |
|---|---|---|
| I2 balance first | `balance_first.py` | `python evaluation/investigation/balance_first.py <request> 300 2 SAVINGS` |
| I3 bound by stop | `stop_bound.py` | `python evaluation/investigation/stop_bound.py <request> 600` |
| I4 bound with directions | `direction_bound.py` | `python evaluation/investigation/direction_bound.py <request> 1800 <log>` |
| I5 exact search | `../feasibility.py` | `python -m evaluation.feasibility <request> 2700 <log>` |
| I6 route limit (MTZ) | `route_limit_bound.py` | `python evaluation/investigation/route_limit_bound.py <request> 900 SCIP <out>` |
| I7 cluster first | `../clusters.py` | `python -m evaluation.clusters <request> <out> 1 300` |
