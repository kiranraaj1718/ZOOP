# Change: Judge ETA and route optimisation on real trips

## Why

Audit A-01 and A-02 (`docs/21-product-audit-and-improvement-plan.md`):

- **A-01:** The ETA model `eta-lgbm 1.0.0` beats the baseline by 3.2 % on simulated data, the result is not statistically certain, and the model is worse beyond 15 minutes (`docs/final-report.md` §3).
- **A-02:** The optimiser's 13.6 % saving is on synthetic routes.

Neither tells us about real roads in Coimbatore.

## What Changes

- **Shadow evaluation:**
  - During the pilot both methods are computed for every live estimate, as `etaPredictions` already stores. Parents see the method in force: the baseline, unless the owner switches.
  - A report compares MAE, RMSE and the 15-minute-plus error per real service day against actual arrivals.
- **Switch rule, registered before the pilot:** the model becomes the default only if its MAE is lower than the baseline's on at least 12 real service days, the 95 % interval of the daily difference excludes zero, and it is not worse beyond 15 minutes. Otherwise the baseline stays, and the report says so.
- **Retraining** on real trips is a candidate only, approved on the AI Performance page as today. Synthetic and real results are reported separately and never mixed.
- **Route comparison:** before any optimised route is recommended to the pilot school, the optimiser is compared with the school's actual current routes (distance, longest ride, capacity), and the office approves through the existing workflow.
- **Not proposed:** demand forecasting, maintenance prediction or anomaly models. There is too little data, and the rules of `add-student-safety-alerts` cover the anomalies that matter.

## Impact

- **Affected capabilities:** `real-trip-evaluation` (new).
- **Code:** `scripts/` (a real-trip evaluation report), `ai-ml/evaluation/`, the AI Performance page (a real-trip section).
- **Depends on:** the pilot (at least 12 service days of real trips).
