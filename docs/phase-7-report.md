# Phase 7 report: simulator and AI datasets

**Date:** 19 December 2026. **State:** complete, waiting for approval. Phase 8 has not been started.

## 1. Result

The office can drive many simulated buses at once through the same checks as real phones, and watch them on the map. The same simulator writes training data for the ETA model to files. The same seed gives the same data, byte for byte.

| Check | Result |
|---|---|
| Backend, on the project's MongoDB | 1,182 passed, 1 skipped (needs a real Redis, which is switched off) |
| Frontend | 59 of 59 passed |
| Python service | 26 of 26 passed |
| Scripts | 17 of 17 passed |
| Browser, Coimbatore, at phone, tablet and desktop size | 151 passed, 2 skipped (the live run runs at desktop size only, as one run at a time is allowed). See section 4 about two earlier runs |
| Browser, Chennai | 151 passed, 2 skipped |
| **Dataset meets section 4 of the specification** | **Met.** 1,280 trips, 28 buses, 257 pickup locations, all positions 10 seconds apart |
| **The same seed makes the same dataset** | **Met.** Made again on 19 December: the same three files and the same dataset hash `cc74ce1519fc5f6b` |
| Records from before Phase 7 | 52,528 compared by ID, none is missing |

These include all tests of Phases 1 to 6. Output: [test results](test-results/phase-7.md). The phone and tablet sizes are simulated in Chrome. **Nothing was tested on a real phone.** All results of this phase come from simulated data.

## 2. Acceptance criteria

| Specification | Where | State |
|---|---|---|
| Realistic routes on roads | The road shapes of the approved routes (OSRM) | Done |
| Several buses at the same time | A live run takes up to 20; the dataset 28 buses a day | Done |
| A position every 10 seconds | Engine and dataset; the dataset checks every gap | Done |
| Movement, varying speed, traffic jams | Road speed × traffic by time of day × weather × driver, plus jams of 1 to 5 minutes | Done |
| Waiting at stops, early and late arrivals | Stop times vary with the number of students; late starts; 576 trips more than a minute early, 396 more than 5 minutes late | Done |
| Breakdowns | The bus stands still 6 to 22 minutes; a live run interrupts and resumes the trip | Done |
| Lost GPS, lost network | The phone reports "no GPS"; positions wait and arrive later together | Done |
| Duplicate, late and impossible positions | Sent through the Phase 5 checks: recognised, stored as late, refused | Done |
| Historical data for ML | `npm run dataset`, files with a description and checksums | Done |
| Start, pause, resume, stop; speed; number of buses; scenarios | Simulator page, for the office (right "Run the simulator") | Done |
| GPS event log and live map | On the same page, the last 300 events | Done |
| Dataset controls | On the same page, and as a command | Done |
| Normal and faster runs | 1, 2, 5 or 10 times real speed | Done |
| Same seed, same data | See section 1 | Done |
| Simulated data labelled and kept apart | Live runs only in the simulation database; datasets say "simulated" in every description, and the Python loader refuses data without the label | Done |
| Weather scenarios | Clear, rain, heavy rain | Done |
| Training, validation and test by whole days in date order, 70/15/15 | 14, 3 and 3 school days | Done |

## 3. How it works

- **One engine** drives a trip in steps of 2 seconds and reports every 10 seconds. A second step turns the true positions into what a phone would send, with its faults. Live runs and datasets use the same engine. Details: [14 Simulator and datasets](14-simulator-and-datasets.md).
- **Live runs** take today's simulated trips, get them ready in the drivers' names and send positions through the same service as a phone. Every rule of Phase 5 and 6 runs: GPS checks, estimates, the parent portal.
- **Each run has its own clock.** It starts five minutes before the first trip and can run faster or stand still. Every rule that asks for the time asks the trip, so a morning run can be watched in the evening. Real trips have no clock.
- **Datasets** are written to files in `ai-ml/datasets`, not into MongoDB. Git ignores them. Each one has a description (`README.md`), and a `manifest.json` with settings, split, counts, checks and checksums.

### The default dataset

`npm run dataset` makes it in about 5 seconds: seed 42, 28 calendar days from 5 October 2026 (20 school days), both cities, the "mixed" scenario.

| | |
|---|---|
| Trips | 1,280 on 64 routes, 28 buses, 257 pickup locations |
| Positions | 466,689 true positions, 464,110 of them reported |
| Days | 12 normal, 2 rush, 2 rain, 4 with many faults. Weather 16 clear, 3 rain, 1 heavy rain |
| Faults | 121 late starts, 96 breakdowns, 205 trips with lost GPS, 198 offline, 8,167 duplicates, 4,528 out of order, 2,570 jumps |
| Delay at the end | Median −2 seconds; 10% more than 7 minutes early, 10% more than 16 minutes late |
| Split | Training 5 to 22 October, validation 23 to 27 October, test 28 to 30 October |

### A live run in the browser

On 18 December: evening, 6 buses, mixed scenario (the day came out rainy), 10 times faster. 2,471 positions sent, 2,430 accepted, 35 recognised as duplicates, 6 refused as impossible movements, one breakdown. One trip was left out and named in the log: Bus 5's fitness certificate had expired, as planned in the demonstration data.

## 4. Tests of the rules

21 rules of the simulator and its clock were broken on purpose, one at a time. The tests as they were noticed 10 and missed 10; one was only tried after I had already made a test stronger. I added tests for the 10 missed ones, and now all 21 are noticed. The fix of the finished run's time (below) was checked the same way. This was a review by the developer, not an independent audit.

### Defects and test gaps found and fixed

| Found | Fix |
|---|---|
| A test of stopping a run never had a waiting trip, because that trip was too far in the future to join | The trip now joins, and the test checks it goes back to the plan |
| No test proved that the trip, tracking and parent views use the run's clock | Tests with a run that stands still in the past |
| A batch of positions that was sent again after a failure was counted twice | Counted once the server answered |
| A finished run showed a simulated time that kept running, hours after its end | It stands still at the moment the run ended, on the server and the page |
| The scrolling event log could not be reached with the keyboard (found by the accessibility check) | It can |
| "1 buses" in the list of runs, and in the event log when a run starts | "1 bus" in both |
| A test of the demonstration data assumed that every day is a school day. It failed on Saturday, 19 December | It expects the running trip only on school days. On a Saturday that part is not checked |
| The browser test of a live run failed in Coimbatore: it waited 90 seconds for the first position. The run starts 5 minutes before the trip, and a planned late start adds up to 12, so the first position can take 102 seconds at 10 times speed | The test waits 140 seconds. The simulator is unchanged |
| The same test then failed in Chennai: it saw "Stopped" in the list of runs before the card of the current run had reloaded, and read the time of the card while it was still running (15:27, then 15:28). The page itself stood still at the right time | The test reads the state and time from the card of the current run only. It then passed 3 times in a row, and the complete runs of both cities passed |
| The browser tests, all from one address, passed the backend's limit of 600 requests a minute on the freshly started machine. 26 and 11 tests failed with "Too many requests" | The browser tests use 3 workers instead of 6. The limit itself is unchanged. They take about 4 minutes per city instead of 3.8 |

## 5. Screens

| | |
|---|---|
| ![Simulator](screenshots/phase-7/simulator-desktop.png) Simulator | ![Phone](screenshots/phase-7/simulator-mobile.png) The same on a phone |
| ![Run](screenshots/phase-7/run-desktop.png) The evening run of 18 December, completed | ![Datasets](screenshots/phase-7/datasets-desktop.png) A dataset written from the page, with its checks |
| ![Tablet](screenshots/phase-7/simulator-tablet.png) Tablet | |

## 6. Limits and open points

- **Invented assumptions.** Traffic, weather, stop times and faults are my assumptions, not measurements. A model that does well on this data may do badly on real roads.
- **No detours.** The Phase 6 report listed detours among the faults. The bus always follows the planned road. Off-route driving needs other roads from the road network, and I left it out to keep the engine independent of it.
- **Demonstration routes as generated.** Datasets use the route files of the demonstration data, not changes made later in the application.
- **Live runs need trips of today** that have not started. On days without school, such as today, the demonstration school has none, so only test schools that run every day can be simulated live. After a run, its trips are over.
- One live run at a time, driven by the backend process that started it. A restart ends it as "interrupted".
- **Redis:** off until your virus scan, so this mandatory requirement is still open.
- **Real phones and real journeys:** not tested.
- The CI workflow has still never run, because nothing is pushed.
- **Simulated data:** my tests and the browser run started and ended trips of 18 December in `bell_sim`. For the screenshot I wrote a second dataset from the page (seed 7), which is in `ai-ml/datasets` beside the default one.

## 7. Plan for Phase 8: route optimisation

| Part | Content |
|---|---|
| Solver | OR-Tools in the Python service: stops to buses and order, with capacity, ride time and school time |
| Feasibility | Every proposal is checked by the same rules as a manual route |
| Proposals | Shown next to the current routes, with distance, time and load. The office approves; nothing changes by itself |
| Comparison | Against the naive baseline on at least 150 stops and 5 buses |

Done when the optimiser beats the naive baseline on the evaluation data with no violations.

**One decision is needed before Phase 8: M1, the naive baseline.** Proposed: group stops by direction around the school until each bus is full, then always drive to the nearest next stop, with the same limits and distances as the optimiser. The comparison only means something if this is fixed before it is run.
