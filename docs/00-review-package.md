# Review package: School Transport Platform

**Status:** Phases 1 to 7 are complete; see the [Phase 7 report](phase-7-report.md). Phase 8 is waiting for approval.
**Date:** 16 December 2026. Sections 1 to 6 are kept as they were reviewed. Current decisions are in [06 Decisions](06-decisions.md)

This page is the summary to review. The detail is in five supporting documents:

| Document | Contents |
|---|---|
| [01 Requirements](01-requirements.md) | What is mandatory, what is optional, and the gaps found in the specification |
| [02 Architecture](02-architecture.md) | Components, main flows, permissions, API and failure behaviour |
| [03 Database](03-database.md) | Collections, relationships, indexes and retention |
| [04 AI integration contract](04-ai-integration-contract.md) | Exact requests and responses between Node.js and Python |
| [05 Roadmap, tests and risks](05-roadmap-tests-risks.md) | The 15 phases, acceptance tests, dependencies and risks |

## 1. Summary

The full specification can be built on this computer using free, open-source software. No mandatory requirement has been dropped.

Three things differ from a plain reading of the specification:

1. **Python 3.13 is needed alongside the installed 3.15.** The stable release of OR-Tools has no build for Python 3.15.
2. **MongoDB needs a second, project-only instance.** The installed one runs in standalone mode, which does not support transactions.
3. **The AI results will describe simulated traffic.** The ETA model is trained on simulator data, so its accuracy says nothing reliable about real roads. Reports will say so.

## 2. What was tested on this computer

These checks ran in a temporary folder. Nothing was installed system-wide, and the existing MongoDB service and its databases were not changed.

| Check | Result |
|---|---|
| Transactions on a separate MongoDB 9.0.8 replica set | Works. 200 simultaneous requests for a 40-seat bus gave exactly 40 allocations and 160 refusals |
| Database-level capacity rule | Works. MongoDB itself refuses to overfill a bus, or to cut capacity below the seats in use |
| Driver conflict rule | Works. A second trip for the same driver, day and direction is refused; a replacement for a cancelled trip is accepted |
| Late GPS rule | Works. An older position cannot replace a newer one |
| OR-Tools 9.15 on Python 3.13 | Works. Solved 150 stops and 5 buses within a 20-second limit |
| OR-Tools on Python 3.15 | Only a release candidate (10.0.0rc1) is available, and its routing API has moved. The standard import fails |
| LightGBM 4.7, pandas, NumPy, scikit-learn on Python 3.13 | Installs; a toy model trains and predicts |
| OSRM 26.10 on Windows without Docker | Works. Built a small map (Monaco) and answered distance and route requests locally |
| Node.js 26.13.1 with the planned packages | All declared version requirements are met. bcrypt, Mongoose and OSRM were also run |
| Redis and k6 | Redis is now tested with signed Memurai Developer Edition 8.2.3 ([tool review](07-tool-review.md#redis-review)); k6 remains not tested |

The OR-Tools run used random points and straight-line distances. It shows that the solver works, not how much distance the project will save.

## 3. Approvals needed before Phase 1

| # | Approval | Recommendation | Why |
|---|---|---|---|
| A1 | Which city or area should the map cover? | Your school's city, about 25 × 25 km | Routes, stops and the simulator all depend on it. New Delhi is the easiest alternative: a ready-made 38 MB extract exists. Other Indian cities must be cut from a larger regional file, which is 562 MB for the southern zone |
| A2 | Download tools into the project folder only | Python 3.13, Redis and k6 in `.tools/`, which Git ignores | No installers, services or PATH changes. Deleting the folder removes them |
| A3 | Run a second MongoDB on port 27018 | Yes, started by a project script, with its data in `.data/` | Leaves the existing service on port 27017 alone. The alternative is to reconfigure that service, which affects every database on it |
| A4 | Use the community Redis build for Windows | Superseded: signed Memurai Developer Edition 8.2.3 is used for local development/demo only | Redis publishes no official Windows build. The platform also has to work without Redis, and the Developer licence is not for production |
| A5 | Create a local Git repository | Yes, with no commits or pushes unless you ask | The folder is not a repository yet |

## 4. Decisions for the mentor

Each has a default that will be used if there is no objection. M1 and M2 matter most, because they define what "better" means in the acceptance criteria and must be fixed before any results are seen.

| # | Question | Default | Reason |
|---|---|---|---|
| M1 | What is the "naive baseline" for route optimisation? | Group stops by direction around the school until each bus is full, then always drive to the nearest next stop. Same capacity, time limits and distances as the optimiser | The specification does not define it. This is a sensible manual method, so beating it means something |
| M2 | What is the shared ETA baseline? | Remaining road distance ÷ expected segment speed, plus planned stop time. Expected speed is the OSRM speed adjusted by time of day, using training trips only | A baseline that ignored rush hour would be too easy to beat |
| M3 | When does a parent lose live tracking? | When their child is dropped off or marked absent, or when the trip ends, whichever comes first | The specification only says "after trip completion". In the evening, the bus then goes on to other children's homes |
| M4 | What can a parent see on the map? | The bus, their own stop and the number of stops before it. Other stops are hidden | Other stops reveal where other children live |
| M5 | How is simulated data kept separate? | In its own MongoDB database on the same server, with a visible "Simulation" banner | Separate databases cannot be mixed by a forgotten filter |
| M6 | May a model trained on simulated data serve real trips? | No. Real trips use the baseline until an administrator enables a model | Avoids giving parents predictions that were never checked against real traffic |
| M7 | How long is data kept? | GPS and ETA history 90 days; notifications and location access logs 180 days; all configurable | The specification asks for retention but gives no periods |
| M8 | How many schools? | One | The specification describes one. The schema keeps a school reference so more can be added later |
| M9 | Which optional features are included? | Web Push and email: yes. QR attendance and Docker: only if time allows | QR attendance depends on phone cameras. Docker is not installed here, so its files could not be tested locally |

## 5. Points to know before approving

- **Seats are tight.** 1,000 students on 20 buses needs an average of 50 seats with every seat used. The demonstration fleet will total about 1,100 seats. The plan assumes one run per bus per direction per day.
- **100 trips is a small dataset.** It meets the specification, but holding out 15 trips gives a noisy result. The plan generates 300 trips and reports the uncertainty.
- **The ML target could be missed.** If the model does not beat the baseline on unseen trips, the result will be reported as unmet. Test data will not be adjusted.
- **A web page cannot track reliably in the background.** Phones may stop GPS when the screen locks. The driver portal will keep the screen awake where supported and show clearly when tracking has stopped.
- **Phone testing needs HTTPS.** Browsers block GPS on plain HTTP except on the same machine. Desktop demonstrations are unaffected; a phone demonstration needs a local certificate, to be agreed in Phase 5.
- **Real families need a legal review first.** The platform tracks journeys made by children. Data protection obligations have not been reviewed and should be before any real use.

## 6. What happens after approval

Phase 1 sets up the project tools, folder structure, health checks and map data. Each phase ends with working software, its test results and a short review before the next one starts.
