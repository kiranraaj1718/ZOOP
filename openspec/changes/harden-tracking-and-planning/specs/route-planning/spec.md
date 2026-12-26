## ADDED Requirements

### Requirement: Honest solver termination

The optimisation result SHALL state how the search ended, using OR-Tools' own status values, and SHALL list each strategy tried. Only runs with the status `FEASIBLE` or `PARTIAL` SHALL be approvable.

#### Scenario: Time limit reached with a plan

- **WHEN** guided local search stops at the time limit with a plan
- **THEN** the run reports `feasible_time_limit` and the page says that a better plan may exist

#### Scenario: Run without a plan

- **WHEN** an office user tries to approve a run that ended without a valid plan
- **THEN** approval is refused and the routes in force are unchanged

### Requirement: Traffic-aware planned buffer

With at least 5 completed trips of the same school and direction in the last 28 days, planning SHALL use the 75th percentile of the measured slowdown as the buffer, capped at 100 % and never below the school's own buffer, and approval SHALL publish that buffer with the routes. With fewer trips the static buffer SHALL be used and shown as such.

#### Scenario: Morning history only

- **WHEN** a school has 6 completed morning trips that took 30 % longer than the road times, and evening trips that did not
- **THEN** morning planning uses 30 % and evening planning keeps the static buffer

### Requirement: Stored road times as fallback

The system SHALL keep a copy of each road-time matrix for 30 days and SHALL use a stored copy that covers the requested stops when OSRM does not answer, saying so on the page. When no copy covers them, the run SHALL stop with `ROADS_UNAVAILABLE` and the routes in force SHALL stay unchanged.

#### Scenario: OSRM down, stops known

- **WHEN** OSRM does not answer and yesterday's matrix covers today's stops
- **THEN** the run completes with the stored road times and the page warns that they came from a stored copy
