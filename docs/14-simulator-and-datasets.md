# 14 Simulator and datasets

**Phase 7, 18 December 2026.** How the simulator drives buses, which assumptions it makes, and how training data is made and checked.

All of it works with simulated data only, and everything it makes is marked as simulated.

## 1. Two ways to use it

| | Live run | Dataset |
|---|---|---|
| For | Demonstrations, tests, watching the platform at work | Training and judging the ETA model (Phase 9) |
| Trips | Today's trips of the simulated data, in `bell_sim` | Every route of the demonstration files, on every school day of a period |
| Way | Through the same services as a driver's phone: every check runs | Straight to files, without the database |
| Speed | 1 to 10 times real time, with pause | As fast as the computer can: 1,280 trips in 5 seconds |
| Started from | Simulator page, `POST /simulations` | Simulator page, `POST /simulations/datasets`, or `npm run dataset` |

Both use one engine, [`backend/src/simulation/engine.js`](../backend/src/simulation/engine.js), with the same assumptions.

## 2. The engine

For each trip the engine first drives the bus, and then makes what a phone would report of it.

**Driving**, every 2 simulated seconds, recorded every 10 seconds:

- Speed is the road network's speed of the segment, times a factor for traffic and weather, times the driver's own pace (about ±5%), with random variation (about ±8%). At most 80 km/h.
- **Traffic** depends on the time of day, with peaks around 8:45 and 17:45, a smaller one at 13:00, less at weekends, and more in rain. At its peak the bus reaches about 70% of the road network's speed, on free roads up to 108%.
- **Weather** is chosen for each day: clear, rain (12% slower) or heavy rain (28% slower).
- **Jams:** some segments have a jam of 1 to 5 minutes at 15 to 45% of the normal speed.
- **Stops** take the planned time, varied, plus 1 to 4 seconds for each student.
- **Late starts** of 4 to 12 minutes; otherwise the start varies by about ±1.5 minutes.
- **Breakdowns:** the bus stands still for 6 to 22 minutes. A live run interrupts and resumes the trip.

**What the phone reports:**

| Fault | What happens | Live run |
|---|---|---|
| Inaccuracy | Every position is off by a few metres; the stated accuracy is 4 to 18 m | Accepted |
| GPS lost | 1 to 3 minutes without positions | The phone says "no GPS" every 10 seconds |
| Network lost | 1 to 4 minutes; positions wait and leave together afterwards | Arrive late, in one batch |
| Duplicate | A position is sent twice | Recognised as a duplicate |
| Out of order | A position arrives after the next one | Stored as late, the bus does not move back |
| Jump | A position 3 to 8 km off | Refused as an impossible movement |

The same seed always gives the same trips and faults. Every trip and day has its own chain of random numbers, so one more route does not change all the others.

### Scenarios

| Scenario | Traffic | Rain | Jams | Faults |
|---|---|---|---|---|
| Normal day | As above | Clear 75%, rain 20%, heavy 5% | 4% of segments | Breakdown 2% of trips, GPS lost 8%, network lost 8%, duplicates 1%, out of order 0.5%, jumps 0.2% of positions |
| Heavy traffic | 1.6 times | Same | 12% | Same |
| Monsoon rain | 1.2 times | Rain or heavy rain | 8% | Same |
| Many faults | As above | Same | 4% | Breakdowns 25% of trips, GPS and network lost in half, duplicates 5%, out of order 3%, jumps 2% |
| Mixed | One of the above for each day: normal three times as often as each other | | | |

All numbers are in [`scenarios.js`](../backend/src/simulation/scenarios.js), version **1.0.0**. They are invented, not measured: a model trained on them learns these assumptions.

## 3. Live runs

- A run takes today's trips that have not started, in one direction, one for each bus and driver, and gets them ready in the drivers' names. Trips that cannot run, such as those of Bus 5 with its expired certificate, are left out and named in the log.
- The run has **its own clock**. It starts five minutes before the first planned start, so a morning run can be watched in the evening, and runs up to 10 times faster. Pause stops it, and a change of speed goes on from where it stands.
- Each simulated trip carries this clock. Every rule that asks how late it is asks the trip: the GPS checks, how old a position is, estimates, the start window and the parent portal. Screens get the clock and work it out themselves. Real trips have no clock and are not affected.
- Positions go through the same service as the address the phone uses, so every check of Phase 5 runs. The audit log names the driver, with `simulation-<run>` as the request, so these entries can be told apart.
- **One live run at a time.** The database allows only one.
- **Stop:** running trips are completed. Trips that were made ready but had not started go back to the plan.
- A **restart** of the backend ends runs that were going on, the same way, and marks them as interrupted.
- If sending fails, the same positions are sent again on the next step, like a phone would. "Positions sent" counts positions the server answered, so a batch sent twice counts once.
- The dashboard shows the simulated time, counters of everything that was sent and answered, the last 300 events, the buses on the live map, and links to each trip.

## 4. Datasets

```text
npm run dataset                     4 weeks from 5 October 2026, both cities, seed 42, mixed scenario
npm run dataset -- --seed 7 --days 56 --cities coimbatore --scenario rain
```

The result goes to `ai-ml/datasets/<name>/`, which Git ignores; it can always be made again. The name contains all settings, and the same settings are refused a second time because they would give the same files.

| File | One row is |
|---|---|
| `trips.csv` | A trip: date, weekday, city, direction, route, bus, scenario, weather, traffic at the start, planned and real start and end, delay at the end, late start, breakdown, jams, seconds without GPS and network |
| `stop_events.csv` | A visit of a point: order, location, students, segment distance and time of the road network, planned and real arrival, departure, delay |
| `gps.csv` | A moment every 10 seconds: the true place and speed, and what the phone reported (empty while GPS was lost), with the faults as flags |
| `manifest.json` | All settings, the split, counts, coverage, checksums of all files, and the check against the specification |
| `README.md` | The same in words |

**A model may only use what a phone reports.** The true place is there to judge the data, not to learn from.

### The default dataset

| Requirement of the specification | Result |
|---|---|
| At least 100 trips | 1,280 |
| At least 5 buses | 28 |
| At least 150 pickup locations | 257 |
| Positions every 10 seconds | 466,689 positions; every gap measured at 10 s |
| Different traffic, speed, weather and delays | 4 scenarios, 3 kinds of weather; 396 trips over 5 minutes late, 576 over a minute early |

**Split by whole days in date order:** 14 days training, 3 validation, 3 test. Trips of one day share their traffic and weather, so a day is never split. This split is fixed now, before any model exists, as the AI contract asks.

Both cities are used because one city's demonstration routes use 144 locations, fewer than 150.

### Reproducible

Made twice with the same settings, all files are identical byte for byte. Another seed gives other files. Both are tested. The checksums are in the manifest, and `datasetHash` names a dataset in short.

## 5. Limits

- **Invented assumptions.** Traffic, weather, stop times and faults come from my assumptions, not from measurements. A model that does well on this data may do badly on real roads, as the AI contract states.
- **Demonstration routes as they were generated.** The dataset uses the route files of the demonstration data, not later changes made in the application. A bus with two trips starts the second one when the first is over, with 10 minutes in between, so second trips are often late.
- **Live runs need trips of today** that have not started yet. After a run, those trips are over.
- A live run lives in one backend process. With several servers it is driven by the one that started it.
- **No detours.** The Phase 6 report planned detours as a fault. The bus always follows the planned road, so off-route driving is not in the data. It needs other roads from the road network and was left out to keep the engine without the network.
- The simulator does not record attendance (Phase 11) or send notifications (Phase 10).

## 6. Addresses of the API

All need `simulator.manage` and a login with simulated data; with real data they answer `SIMULATION_ONLY`.

| Address | Purpose |
|---|---|
| `GET /simulations` | Runs and datasets, and the scenarios |
| `POST /simulations` | Start a live run: direction, buses, speed 1 to 10, seed, scenario, school |
| `GET /simulations/:id` | One run with counters and its last events |
| `POST /simulations/:id/pause`, `/resume`, `/stop` | Control |
| `PUT /simulations/:id/speed` | Another speed |
| `POST /simulations/datasets` | Write a dataset |

Runs are stored in `simulationRuns`. A trip of a run has `simulationRunId` and `clock`.
