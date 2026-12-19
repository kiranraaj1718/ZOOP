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

```json
{
  "schemaVersion": "1.0",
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
- **Since Phase 4** [`optimisationInput.js`](../backend/src/services/optimisationInput.js) builds this request from the stored data. A test compares it with this contract. Nothing sends it yet.
- `schoolTime` is the arrival deadline in the morning and the departure time in the evening. Here 29,700 is 08:15.
- `keepStopTogether` is `require`, `prefer` (split only when necessary) or `off`.

### 2.2 Response

```json
{
  "schemaVersion": "1.0",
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
    "naive": { "feasible": true, "distanceMeters": 1210, "durationSeconds": 321 },
    "current": { "feasible": true, "distanceMeters": 1210, "durationSeconds": 321 }
  },
  "solver": { "name": "ortools", "version": "9.15.6755", "elapsedMs": 30012, "timeLimitReached": true }
}
```

With one stop there is nothing to improve, so every total is the same. The duration is 225 s of driving × 1.25 traffic, plus 40 s at the stop.

**From proposal to route:** each proposed route becomes a normal draft (`draftFromProposal`). Node.js calculates its distances again, compares it with the version in force on the same page that compares versions, and a person approves it. Seats are moved only after that, by the usual seat functions.

### 2.3 Status values

| Status | Meaning | Shown to the administrator |
|---|---|---|
| `FEASIBLE` | Every student is placed and every rule met. Not a claim that the result is the best possible | Review the proposal |
| `PARTIAL` | Some students could not be placed; only when `allowUnallocated` is true | Review, with the list of students |
| `INFEASIBLE` | **Proven** impossible, with the reason | What must change, for example "12 more seats needed" |
| `NO_SOLUTION_FOUND` | The time ran out. A solution may still exist | Try again with more time |
| `ERROR` | Unexpected failure | Try again; logged |

`INFEASIBLE` is returned only after one of these checks proves it:

1. There are more students than seats.
2. A stop's group is larger than the largest bus, and groups must stay together.
3. A stop is too far from the school for the maximum route time, even when driven directly.
4. An exact packing check (OR-Tools CP-SAT) proves that the groups cannot fit the buses.

The packing check also supplies a valid starting solution when the normal starting method fails, so the module does not depend on a greedy method alone.

### 2.4 Baselines

**Naive (decision M1):**

1. Sort stops by compass direction around the school.
2. Fill one bus after another, starting a new bus when the next group does not fit.
3. In each bus, always go to the nearest remaining stop.
4. If step 2 needs too many buses, use the grouping from the packing check instead.

**Current:** the active routes, when they exist.

**Ready for your review.** The demonstration routes of Phase 4 were made with exactly this method, so it can be looked at on a map ([`demo-routes.mjs`](../scripts/lib/demo-routes.mjs)). Two additions were needed to make it fair:

- A group that would take longer than the time limit gives its last locations to the next bus. Otherwise the baseline would break a rule that the optimiser has to keep.
- The last buses make a second trip if locations are left over, as the optimiser may do too.

For a fair comparison, both must get the same students, buses, matrix, traffic factor and stay at locations, and the result is reported for both cities and both directions, also where the baseline is better.

Both use the same matrix, capacities and distance rule as the optimiser. A baseline that breaks a rule is marked `"feasible": false` and is not used to claim savings.

### 2.5 Checks by Node.js

Before saving a proposal, Node.js confirms that all IDs were in the request, each student appears exactly once, no bus is over capacity, and the distances match the matrix. A failed check discards the result and is logged.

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
