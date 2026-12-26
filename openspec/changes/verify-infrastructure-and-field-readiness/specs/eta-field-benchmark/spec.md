## ADDED Requirements

### Requirement: Observation format

Each stop visit SHALL be recorded in the `zoop-eta-observation` v1 format, defined as a JSON schema. It holds:

- the planned and actual arrival, and the actual arrival's source (observer, GPS or driver);
- GPS timestamps, route and stop references, direction and service date;
- the time-of-day band, network availability, GPS quality, segment speed, and dwell and waiting time.

#### Scenario: Observer's arrival

- **WHEN** an observer records a bus arriving at a stop
- **THEN** the observation carries the observer's time as the actual arrival with the source `observer`, next to the GPS-detected time

### Requirement: Prediction and result formats

Predictions SHALL use the `zoop-eta-prediction` v1 format: the method, the version, the time made, the predicted arrival, the look-ahead, and `live` or `shadow-replay`. Results SHALL use `zoop-eta-benchmark-result` v1. Both SHALL be defined as JSON schemas, and Window 1 SHALL confirm all three formats before the benchmark is built.

#### Scenario: Prediction from a replay

- **WHEN** a prediction comes from a shadow replay
- **THEN** its record says `shadow-replay`, and it is never counted as a live prediction

### Requirement: Labels kept apart

Every observation, prediction and result SHALL carry a `field` or `synthetic` label, and the benchmark SHALL never combine the two.

#### Scenario: Synthetic observation in a field report

- **WHEN** a dataset mixes `field` and `synthetic` records
- **THEN** the benchmark refuses to compute a combined result and reports each label separately

### Requirement: Error measures

The benchmark SHALL report, per method:

- the number of estimates;
- mean absolute error, median absolute error, P90 and P95 absolute error;
- bias (mean signed error) and RMSE.

It SHALL report the same by route, stop, time of day and look-ahead band (0–5, 5–10, 10–15, 15–30 and over 30 minutes). Every measure SHALL be tested against fixtures with known answers.

#### Scenario: Known fixture

- **WHEN** the benchmark runs on the fixture with errors of −60, 0, 60, 120 and 300 seconds
- **THEN** it reports MAE 108 s, median 60 s and bias 84 s

### Requirement: Baseline and model on the same trips

The benchmark SHALL compare the baseline and the model on identical trip, stop and prediction-time pairs. It SHALL give the mean difference with a 95 % bootstrap interval, resampled by service day. Predictions for the method not in force SHALL come from a shadow replay of the recorded trip in the simulation environment, labelled `shadow-replay`.

#### Scenario: Pilot with the baseline in force

- **WHEN** only baseline predictions were made live
- **THEN** the recorded trips are replayed with the model, and the paired comparison uses the live baseline and the shadow model predictions

### Requirement: Real data kept, private and out of Git

Pilot observations and predictions SHALL be exported weekly, before their 30-day expiry, unless the owner decides on a longer retention. The export SHALL use pseudonymous trip references and contain no names or account IDs. It SHALL be encrypted and kept outside Git, and deleted after the evaluation, at most 90 days unless the owner decides otherwise.

#### Scenario: Export after a pilot week

- **WHEN** the weekly export runs
- **THEN** it writes encrypted files under `.data/field/` with no names or account IDs, and Git ignores them

### Requirement: No fabricated field evidence

The benchmark SHALL NOT present simulated or generated data as real-world observations. A report without field records SHALL say that no real-world result exists.

#### Scenario: Report before the pilot

- **WHEN** the benchmark runs with only synthetic records
- **THEN** the report is titled as synthetic, and the real-world section says that no field data exists yet
