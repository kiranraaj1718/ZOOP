# 04 Integration contract: Node.js and Python

Contract version 1.0, for developers on both sides.

## 1. General rules

| Topic | Rule |
|---|---|
| Caller | Only the Node.js backend calls the Python service |
| Authentication | `X-Internal-Key` header, with the key held in an environment variable |
| Format | JSON, checked on both sides. Unknown fields are rejected |
| Units | Metres, seconds, metres per second |
| Coordinates | `[longitude, latitude]`, as in GeoJSON |
| Times | ISO 8601 in UTC. Optimisation uses seconds after local midnight |
| Personal data | Opaque IDs only. Names, phone numbers and addresses are never sent |
| State | Python keeps no operational state and has no MongoDB access |
| Tracing | `requestId` is returned unchanged and written to both logs |

| Endpoint | Purpose | Node.js timeout |
|---|---|---|
| `GET /health` | Service, solver and model status | 2 s |
| `POST /v1/routes/optimize` | Create route proposals | Solver limit + 30 s |
| `POST /v1/eta/predict` | Predict arrivals for one trip | 1 s |
| `POST /v1/models/train` | Train a model from a dataset file | Background job |
| `GET /v1/models/train/{jobId}` | Training progress and results | 5 s |
| `POST /v1/models/{version}/load` | Load an approved model | 10 s |

Optimisation runs in a separate process, so a 30-second calculation does not hold up ETA requests.

### Health response

```json
{
  "status": "ok",
  "solver": { "name": "ortools", "version": "9.15.6755", "ready": true },
  "model": { "library": "lightgbm", "libraryVersion": "4.7.0", "loaded": false, "version": null }
}
```

While `loaded` is false, arrival times use the baseline.

### Errors

Every error has the same shape as the backend's own errors:

```json
{ "error": { "code": "UNAUTHENTICATED", "message": "A valid internal key is required.", "requestId": "1c9d6a52-8a3f-4b7e-a0a5-3c1f5b8e2d70" } }
```

| HTTP status | Meaning | Node.js action |
|---|---|---|
| 401 | Wrong internal key | Log an alert; do not retry |
| 422 | Invalid request | Log as a bug; do not retry |
| 503 | Starting up or busy | ETA: use the baseline. Optimisation: retry once |
| Timeout or 5xx | Failure | ETA: use the baseline. Optimisation: mark as failed |

After five consecutive ETA failures, Node.js stops calling for 30 seconds and uses the baseline directly.

## 2. Route optimisation

### 2.1 Request

**Schema 1.2 since Phase 8.1: a bus does not turn round at a stop.** The rule of route publishing (Phase 4: OSRM `route`, which passes a stop and drives on) now holds for the optimiser, the baseline and every check too. Changes from 1.1:

- A stop has `nodeIndexes` instead of `nodeIndex`: one node of the matrix for each direction in which a bus can pass it on its road, one or two. The nodes of all stops are numbered 1, 2, 3 … in stop order; the matrix has the school and every node. A route takes each of its stops in exactly one of its nodes.
- A vehicle may carry its own `trafficFactor`: the buffer of its own route, which publishing applies. Without it the matrix's applies.
- The matrix ([`optimisationMatrix.js`](../backend/src/services/optimisationMatrix.js), "headed"): OSRM gives the bearing of the road where a bus leaves the stop for the school; the stop becomes a node for that bearing and one for the opposite (OSRM `bearings`, range 45 degrees). A direction is kept only where OSRM places it within 3 m of the stop's own point on the road: on a one-way or divided road the opposite direction lands on another road and is dropped. A stop with no road to the school keeps one node without a direction and is reported as unreachable. More than 400 nodes are asked for in blocks of rows.
- Requests of schema 1.0 and 1.1 are still answered, with one node per stop and the measure of Phase 8: the original evaluation can be repeated. The answer carries the schema of the request (1.1 for 1.0).

Measured on the demonstration data of Coimbatore (Phase 8.1): 311 of 320 directions kept, 9 stops passable in one direction only. The OSRM route through a route's stops, as publishing calculates it, equals the measure through these nodes to 0.0 s on all but one of the routes checked; on that one OSRM passed a stop the other way, 5 s slower and 160 m shorter, because OSRM chooses by its own routing weight, which the `table` service does not give. Over every plan of the aligned evaluation that keeps the rules, the largest difference was 5.0 s and 160.4 m in Coimbatore (321 routes) and 21.0 s and 165.9 m in Chennai (255 routes). With the measured directions passed as `bearings`, OSRM gives the measure exactly. The approval therefore still calculates every route as publishing does (section 2.5).

**Schema 1.1 since Phase 8** (`POST /optimisation` of the Python service, [contract.py](../ai-ml/optimization/contract.py)). Changes from 1.0: a vehicle may carry its own `maxRouteDurationSeconds`, `schoolLegCountsInTime` and `schoolTime` (a bus that makes two trips); every model refuses unknown fields; the matrix must be square, of the size of the places, with no negative or missing value (an unreachable pair is `null` and is handled as unreachable, never as a straight line).

```json
{
  "schemaVersion": "1.1",
  "requestId": "7b0c3f1e-5f0c-4a55-9d39-0f4f2f0d9a11",
  "direction": "morning",
  "school": { "nodeIndex": 0, "location": [77.209, 28.6139] },
  "vehicles": [
    { "vehicleId": "bus-1", "capacity": 50, "available": true, "garageNodeIndex": null }
  ],
  "stops": [
    {
      "stopId": "stop-1",
      "nodeIndex": 1,
      "location": [77.215, 28.62],
      "studentIds": ["stu-1", "stu-2"],
      "serviceSeconds": 40,
      "timeWindow": { "earliest": 24300, "latest": 28800 }
    }
  ],
  "matrix": {
    "source": "osrm",
    "distanceMeters": [[0, 1150], [1210, 0]],
    "durationSeconds": [[0, 210], [225, 0]],
    "trafficFactor": 1.25
  },
  "constraints": {
    "schoolTime": 29700,
    "maxRouteDurationSeconds": 5400,
    "keepStopTogether": "prefer",
    "allowUnallocated": false
  },
  "currentRoutes": [
    { "vehicleId": "bus-1", "stops": [{ "stopId": "stop-1", "studentIds": ["stu-1", "stu-2"] }] }
  ],
  "solver": { "timeLimitSeconds": 30, "alternatives": 2, "seed": 42 }
}
```

- `vehicles` lists only what can be used: every published route whose bus and driver are ready (`vehicleId` is the route, because one bus can make two trips), and every other ready bus that has a driver (`vehicleId` is the bus). Node.js decides that before calling.
- `timeWindow` is null until times at locations become a wish that has to be kept.
- `trafficFactor` is 1 plus the extra time for traffic from the settings.
- **Since Phase 8** [`optimisationService.js`](../backend/src/services/optimisationService.js) builds this request from the stored data and sends it. The request holds IDs, coordinates and numbers only, never names.
- The matrix comes from OSRM `table` ([`optimisationMatrix.js`](../backend/src/services/optimisationMatrix.js)): 30 s timeout, two more tries after 0.5 s and 1.5 s when OSRM does not answer, the last 12 matrices kept by a hash of the places, and every answer checked (size, numbers). A place OSRM cannot reach is reported per place.
- `schoolTime` is the arrival deadline in the morning and the departure time in the evening. Here 29,700 is 08:15.
- `keepStopTogether` is `require`, `prefer` (split only when necessary) or `off`.

### 2.2 Response

```json
{
  "schemaVersion": "1.1",
  "requestId": "7b0c3f1e-5f0c-4a55-9d39-0f4f2f0d9a11",
  "status": "FEASIBLE",
  "statusReasons": [],
  "proposals": [
    {
      "rank": 1,
      "routes": [
        {
          "vehicleId": "bus-1",
          "stops": [
            { "stopId": "stop-1", "studentIds": ["stu-1", "stu-2"], "arrivalSecond": 28800, "loadAfter": 2 }
          ],
          "distanceMeters": 1210,
          "durationSeconds": 321,
          "capacityUtilisation": 0.04
        }
      ],
      "totals": { "distanceMeters": 1210, "durationSeconds": 321, "stops": 1, "students": 2, "capacityUtilisation": 0.04 },
      "unallocatedStudents": [],
      "constraintViolations": []
    }
  ],
  "baselines": {
    "naive": { "version": "naive 1.0.0", "status": "FEASIBLE", "method": "sweep", "feasible": true, "reasons": [], "plan": { "…": "a plan like a proposal" }, "elapsedMs": 4 },
    "current": { "feasible": true, "plan": { "…": "the routes in force, measured with the same rule" } }
  },
  "solver": {
    "name": "ortools", "version": "9.15.6755", "optimiserVersion": "bell-cvrp 1.0.0", "elapsedMs": 30012,
    "timeLimitReached": true, "firstSolution": "PATH_CHEAPEST_ARC", "metaheuristic": "GUIDED_LOCAL_SEARCH", "startedFromPacking": false
  }
}
```

With one stop there is nothing to improve, so every total is the same. The duration is 225 s of driving × 1.25 traffic, plus 40 s at the stop.

**From proposal to route (Phase 8):** a person with `routes.approve` approves a proposal on the page "AI Route Optimisation", with a reason and a first day (tomorrow at the earliest, at most 60 days ahead). Node.js first rebuilds the fingerprint of the input (buses, capacities, drivers, route versions, stops and seats); if anything changed since the run, the proposal is marked **stale** and nothing changes. Otherwise one MongoDB transaction ends changed seats the day before, gives the routes new versions from the first day through the normal publishing checks (a spare bus gets a new route, a route that is no longer needed stops), gives the new seats and writes the audit entries. Any refusal undoes all of it. Earlier versions stay in the history, and trips before the first day, including those under way, are not touched.

### 2.3 Status values

| Status | Meaning | Shown to the administrator |
|---|---|---|
| `FEASIBLE` | Every student is placed and every rule met. Not a claim that the result is the best possible | Review the proposal |
| `PARTIAL` | Some students could not be placed; only when `allowUnallocated` is true | Review, with the list of students |
| `INFEASIBLE` | **Proven** impossible, with the reason | What must change, for example "12 more seats needed" |
| `NO_SOLUTION_FOUND` | The time ran out. A solution may still exist | Try again with more time |
| `ERROR` | Unexpected failure, or the best plan failed the checks of Python itself | Try again; logged |

Node.js adds the failures that happen outside the solver. The page shows seven categories: **valid** (`FEASIBLE`, or `PARTIAL` with the list), **found within the time limit** (always said: no plan is called optimal), **proven infeasible**, **no solution found**, **timeout** (`AI_TIMEOUT`: no answer within the time limit plus 120 s), **invalid input** (`INVALID_INPUT`, `INVALID_MATRIX`) and **service failure** (`AI_UNAVAILABLE`, `ROADS_UNAVAILABLE`). A run still going when the server restarts is marked `interrupted`.

`INFEASIBLE` is returned only after one of these checks proves it:

1. There are more students than seats.
2. A stop's group is larger than the largest bus, and groups must stay together.
3. A stop is too far from the school for the maximum route time, even when driven directly.
4. An exact packing check (OR-Tools CP-SAT) proves that the groups cannot fit the buses.

The packing check also supplies a valid starting solution when the normal starting method fails, so the module does not depend on a greedy method alone.

### 2.4 Baselines

#### Naive baseline (decision M1), version `naive 1.0.0`

**Proposed and approved on 19 December 2026 as written here, before any optimisation experiment.** It was not changed after the results were seen. Any later change gets a new version, and every optimisation run stores the version it was compared with. Implementation: [baseline.py](../ai-ml/optimization/baseline.py).

It is the classic sweep method, done carefully, not a plan made weak on purpose. It gets exactly the same request as the optimiser (section 2.1): the same students, stops, available buses and capacities, the same matrix, traffic factor, time at stops, school time and maximum route time. Nothing in it is random.

**1. Groups.** The students who use a stop in this direction form one group. A group stays on one bus. Only a group larger than the largest available bus is split, into pieces of that size, students in ID order, and only if `keepStopTogether` is not `require`; otherwise the request is infeasible (check 2 in section 2.3).

**2. Allocating groups to buses (sweep).**

- Each stop gets its compass bearing from the school, 0 to 360 degrees clockwise from north.
- The buses are taken largest first, then by `vehicleId`.
- Starting at one stop and going round in one direction, groups are added to the current bus while the seats suffice **and** the route of step 3 stays within the maximum route time. When the next group does not fit, the next bus is opened.
- This is done from **every stop as the starting point, clockwise and anticlockwise**. Of the attempts that place every student within the available buses, the one with the shortest total distance is kept. Ties: fewer buses, then the earlier start in bearing order, clockwise first.
- If no attempt places every student, the groups are packed with the exact packing check (OR-Tools CP-SAT, one worker, fixed seed, so the result is repeatable) and each bus is then ordered by step 3. Reports mark this as "baseline by packing".
- If the packing check proves that the groups cannot fit, or a single group alone takes longer than the maximum route time, the baseline is `INFEASIBLE` with that reason. The same proven checks apply to the optimiser.

**3. Order of stops in a bus (nearest next stop).**

- Morning: start at the stop with the longest road distance **to** the school, then always drive to the stop with the shortest road distance from where the bus is, then to the school.
- Evening: start at the school, drive to the stop with the shortest road distance from the school, then always to the nearest next stop. The route ends at the last stop.
- Ties: the lower `stopId`. Distances are read in the driving direction, because A to B may differ from B to A on one-way roads.
- **Schema 1.2 (Phase 8.1), how a stop with two directions is read:** the road distance to a stop is that to the nearer of its nodes, and the bus is then at that node; the first stop of a morning route is left in the direction that is shortest to the school. With one node per stop nothing changes (tested: the same plan as schema 1.1). The rules above are unchanged and the version stays `naive 1.0.0`; this reading had to be defined for the new measure and is to be confirmed by the reviewer (report of Phase 8.1).

**4. Capacity.** A bus takes at most its `capacity`. Unlike the demonstration routes of Phase 4, there is no 85% target and no overfull route.

**5. Distance and time,** the same rule as for the optimiser:

- Distance: the sum of `distanceMeters` of the matrix over the legs in driving order. Morning: first stop to last stop, then to the school. Evening: school to first stop, then to the last stop. No legs from or to a garage, for either.
- Duration: the sum of `durationSeconds` of those legs × `trafficFactor`, plus `serviceSeconds` at each stop.
- **Schema 1.2 (Phase 8.1):** for a given stop order, each stop is passed in the direction that makes the route quickest (ties: shortest), which is what OSRM's route for publishing chooses; the time-only school leg of a bus that makes another trip takes part in that choice. The traffic factor is the vehicle's own when it has one. The same rule for the baseline, the optimiser, the routes in force and the Node.js checks.
- Time: the morning route arrives at `schoolTime`, and the evening route leaves at `schoolTime`. A limit that the request sets for a single bus (for example because it makes another trip) counts for both in the same way.

**6. Infeasible results.** The baseline never leaves a student out. If it cannot place everyone it reports why, and no saving is claimed. A baseline that breaks any rule is `"feasible": false` and is not used to claim savings either.

**7. Comparison.**

- Python computes the baseline in the same call and from the same matrix as the optimiser. The optimiser does not start from the baseline's solution, so the comparison measures the optimiser alone.
- Node.js checks both results with the same checks (section 2.5): every ID known, each student exactly once, no bus over capacity, no route over the maximum time, and distances recalculated from the matrix.
- Shown for both: total distance, total duration, students placed and not placed, buses used, seats used, rule violations, and estimated fuel (marked as an estimate).
- A percentage saving is shown only when both are feasible and both place the **same students**. Otherwise the page shows the figures without a saving, and why.
- **Evaluation:** the scenarios (city, direction, students, buses, seed) are written to a file and committed **before** the first run. Results are reported per scenario and in total, for both cities and both directions, also where the baseline is better. The acceptance criterion is a lower total distance than the baseline on that set, with no violation.

#### Current routes

The published routes, when they exist, are shown as a third column for the office. They are **not** used for the acceptance criterion. The demonstration routes were made on purpose with three overfull routes (8 students more than seats) and buses filled to 85%, so savings against them would look larger than they are.

### 2.5 Checks by Node.js

[`optimisationCheck.js`](../backend/src/services/optimisationCheck.js) checks every proposal, the baseline and the routes in force in the same way, independently of Python: every vehicle known and available, every student known and at the stop of the request, each student once, no bus over capacity, every stop known, a road between consecutive places, no route over its time limit, the distance and duration recalculated from the matrix within 1 m and 1 s of what Python claims, and every student either placed or listed with a reason. A proposal that fails is shown with its problems and cannot be approved.

Each proposed route is also calculated as publishing will calculate it (`calculateRoute` of Phase 4: OSRM `route` with the full road shape, the route's own buffer and stop times). A proposal is approvable only if every route has a road shape and is within the limit of the settings; otherwise it is marked as not approvable, with the minutes per route. For each route the difference from the optimiser's measure is kept, and the page shows the largest.

In Phase 8 (schema 1.1) the optimiser measured every pair of places on its own, as if a bus could turn round at a stop, and 2 of 15 routes of a demonstration evening were 94 and 95 minutes at publishing against 90. **Since Phase 8.1 (schema 1.2) the optimiser measures as publishing does**: on the demonstration data the difference is 0 s on almost every route and at most a few seconds (Phase 8.1 report).

## 3. ETA prediction

### 3.1 Shared baseline

For the upcoming stop number *i* (decision M2):

```text
remaining time = sum over segments 1..i of  distance / expected speed
               + sum over stops 1..i-1 of   planned stop time

expected speed = max(1.5 m/s, OSRM segment speed x time-of-day factor)
```

- Segment 1 starts at the bus's current position on the route.
- If the bus is waiting at a stop, the unused part of that stop's planned time is added.
- Time-of-day factors are calculated from training trips only, saved in `shared/eta-baseline.json` and versioned.

#### What the figures are taken from (approved 18 December 2026)

Approved as proposed (decision M2) and implemented in Phase 5 as version 1.0.0: [`shared/eta-baseline.json`](../shared/eta-baseline.json), in Node.js [`etaBaseline.js`](../backend/src/services/etaBaseline.js) and Python [`eta_baseline.py`](../ai-ml/prediction/eta_baseline.py). How it is used during a trip: [12 Trips and tracking, section 7](12-trips-and-tracking.md#7-estimated-arrival-times).

| Term | Taken from |
|---|---|
| Distance of a segment | `calculation.legs[i].distanceMeters` of the version the trip follows. For the first segment, the part that is still ahead |
| OSRM segment speed | `distanceMeters / drivingSeconds` of the same leg |
| Time-of-day factor, until it has been learned | `1 / (1 + bufferPercent / 100)`, so 0.8 for the usual 25%. At the start of a trip the ETA then equals the timetable |
| Planned stop time | `dwellSeconds` of the location |
| Smallest speed | 1.5 m/s, so that a standing bus does not give an endless time |

The same baseline is used in both languages, for the fallback and for judging the model. It is fixed before any model is trained.

Node.js and Python each implement this formula. Both must match the same values in `shared/eta-baseline-vectors.json` to within 0.5 seconds, and a mismatch fails the build.

Worked example with a factor of 0.8:

| Segment | Distance | OSRM speed | Expected speed | Time |
|---|---|---|---|---|
| To stop 1 | 800 m | 8 m/s | 6.4 m/s | 125 s |
| Wait at stop 1 | | | | 30 s |
| To stop 2 | 1,200 m | 10 m/s | 8 m/s | 150 s |

Stop 1 is 125 seconds away and stop 2 is 305 seconds away.

### 3.2 Request

```json
{
  "schemaVersion": "1.0",
  "requestId": "1c9d6a52-8a3f-4b7e-a0a5-3c1f5b8e2d70",
  "tripId": "66f0000000000000000000a1",
  "direction": "morning",
  "requestedAt": "2026-12-16T02:10:00Z",
  "position": {
    "location": [77.215, 28.62],
    "speedMps": 6.1,
    "headingDegrees": 184,
    "accuracyMeters": 9,
    "deviceTime": "2026-12-16T02:09:58Z"
  },
  "route": { "routeVersionId": "66f0000000000000000000c1", "progressMeters": 4200, "totalMeters": 11800 },
  "recent": { "averageSpeed1Min": 5.8, "averageSpeed5Min": 6.4, "stoppedSeconds": 0, "currentDelaySeconds": 190 },
  "remainingStops": [
    {
      "stopId": "66f0000000000000000000b1",
      "order": 7,
      "segmentDistanceMeters": 800,
      "osrmSpeedMps": 8,
      "historicalSpeedMps": null,
      "plannedDwellSeconds": 30,
      "scheduledArrival": "2026-12-16T02:06:45Z",
      "delayEpisode": 1
    }
  ],
  "context": { "minuteOfDay": 460, "dayOfWeek": 3, "trafficLevel": null, "weather": null }
}
```

`null` means "not available". Weather, traffic and historical speed may be missing. If position, distance or OSRM speed is missing, the baseline is used, or no prediction is returned if that is impossible too.

### 3.3 Response

```json
{
  "schemaVersion": "1.0",
  "requestId": "1c9d6a52-8a3f-4b7e-a0a5-3c1f5b8e2d70",
  "tripId": "66f0000000000000000000a1",
  "predictedAt": "2026-12-16T02:10:00Z",
  "modelVersion": null,
  "predictions": [
    {
      "stopId": "66f0000000000000000000b1",
      "method": "baseline",
      "fallbackReason": "MODEL_NOT_LOADED",
      "predictedArrival": "2026-12-16T02:12:05Z",
      "remainingSeconds": 125,
      "baselineSeconds": 125,
      "predictedDelaySeconds": 320,
      "isDelayed": true,
      "delayEventId": "delay_1933ce86ead2fde0693e038e"
    }
  ]
}
```

- `method` is `ml` or `baseline`. `fallbackReason` is null for `ml`.
- `isDelayed` is true only above 300 seconds; exactly 300 is not a delay.
- `delayEventId` is null when there is no delay.

### 3.4 Delay event ID

```text
"delay_" + first 24 hex characters of SHA-256("v1|" + tripId + "|" + stopId + "|" + delayEpisode)
```

The same inputs always give the same ID, so repeated GPS updates describe one event. Node.js owns the episode number: it starts at 1 and increases only when a resolved delay starts again. Node.js uses the same formula when Python is unavailable.

Test values for the trip and stop above: episode 1 gives `delay_1933ce86ead2fde0693e038e` and episode 2 gives `delay_cfc6b0c32a3cd91bbd99fddd`.

## 4. Model training and evaluation

| Step | Method |
|---|---|
| Data | The default dataset of Phase 7: 1,280 simulated trips of 28 buses on 20 school days, 257 pickup locations, seed 42. One city's routes have fewer than 150 locations, so both cities are used. See [14 Simulator and datasets](14-simulator-and-datasets.md#4-datasets) |
| Rows | One per upcoming stop every 30 seconds of a trip |
| Split | By whole days in date order: 70% training, 15% validation, 15% test. Fixed in the manifest of the dataset: 14, 3 and 3 days |
| Target | Difference between the actual time and the baseline, so the model learns a correction |
| Missing data | Weather and traffic are hidden at random in training, because real trips will not have them |
| Tuning | Validation days only. The test days are used once, for the final model |
| Measures | MAE and RMSE for model and baseline, each test trip weighted equally; also by time remaining (0–5, 5–15, over 15 minutes) |
| Uncertainty | 95% range from resampling whole test days |

Rules that keep the result honest:

- Simulator settings and the split are fixed and recorded **before** the first evaluation. Any later change is listed in the report.
- Historical speeds and time-of-day factors use training days only.
- The report states that results come from simulated trips.
- If the model does not beat the baseline, the criterion is reported as unmet and the baseline stays in use.

Each model is saved with its version, file checksum, dataset checksum, settings, measures and whether it was trained on simulated data. Python writes the files; Node.js records them in MongoDB. Nothing becomes active until an administrator activates it.
