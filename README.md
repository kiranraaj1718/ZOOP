# School Transport Platform

Manages school buses, students, routes and trips, with live tracking and predicted arrival times for parents.

**Status:** Phases 1–15 and the integration round (MongoDB Atlas option, weather, place search, traffic, parent concerns, installable app, QR attendance) are built; results and what is pending are in the [final report](docs/final-report.md). The only demonstration city is Coimbatore. Redis caching is implemented and verified with the signed Memurai Developer Edition 8.2.3 (Redis-compatible) for local development and demonstrations; its licence shuts it down automatically after 10 days and forbids production use, so production should use official Redis on Linux or a licensed Memurai.

What it does: buses, stops, students and seats; routes planned and optimised by OR-Tools and approved by the office; trips run from the driver's phone with GPS every 10 seconds; parents follow their own child's bus with arrival times from a LightGBM model (baseline fallback); delays over 5 minutes, arrival and attendance notifications in the app; attendance; analytics; and parents' requests to delete a child's data.

## Start and stop

Requires Windows 10 or 11 (64-bit), Node.js 24.2 or later and an installed MongoDB 8 or later.

```sh
npm run setup     # first time only
npm start
npm run seed      # adds simulated people, buses and locations for trying it out
npm stop
```

You can also double-click `start.cmd` and `stop.cmd`. Then open <http://127.0.0.1:5273>, choose "Use simulated data" and log in as `admin1@example.com`. The password is in `.env.demo`. [More accounts](docs/09-authentication.md#8-accounts-for-trying-it-out)

| Command                                            | Purpose                                                                                         |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `npm run status`                                   | Shows what is running                                                                           |
| `npm restart`                                      | Applies changes to `.env`                                                                       |
| `npm test`                                         | Runs the automated tests (MongoDB must be running)                                              |
| `npm run test:e2e`                                 | Runs the browser tests (everything must be running, after `npm run seed`)                       |
| `npm run demo-data`                                | Creates the synthetic demonstration data again                                                  |
| `npm run seed`                                     | Adds simulated records. Can be repeated without duplicates                                      |
| `npm run create-admin`                             | Creates the first administrator for real data                                                   |
| `npm run prepare-database`                         | Shows what a production database is missing. Never needed for development                       |
| `npm run gps-sender`                               | Drives today's simulated trips like drivers' phones, for trying out live tracking               |
| `npm run test:gps-load`                            | 20 buses for 10 minutes against the test databases, with timings                                |
| `npm run dataset`                                  | Writes a simulated dataset for training to `ai-ml/datasets`                                     |
| `npm run evaluate-optimisation`                    | Runs the registered optimisation scenarios for the city in `.env` (services running)            |
| `node scripts/evaluate-optimisation.mjs --aligned` | The same scenarios with no turning at stops, written to `ai-ml/evaluation/results/phase-8.1`    |
| `node scripts/diagnose-optimisation.mjs`           | Capacity, lower bound, baseline sweeps and solver settings for the five-bus scenarios           |
| `node scripts/demo-optimisation-approval.mjs`      | Optimise, approve and publish on the simulation database, with evidence in `docs/test-results`  |
| `npm run backup`                                   | Backs up `bell` and `bell_sim` to `.data/backups/<time>/` (local MongoDB)                       |
| `npm run restore-check`                            | Restores the newest backup into scratch databases, compares everything, removes them again      |
| `npm run check-atlas`                              | Checks the MongoDB Atlas connection in `.env` (TLS, transactions, space); prints no password    |
| `npm run transfer-to-atlas`                        | Shows the plan for copying the local data to Atlas; copies only with `--apply` and confirmation |
| `npm run test-records-report`                      | Lists records left by tests, without changing anything                                          |

The scripts only stop programs they started themselves. Everything they install stays in this folder. More in the [installation guide](docs/installation-guide.md).

## Folders

| Folder              | Contents                                                |
| ------------------- | ------------------------------------------------------- |
| `frontend/`         | Svelte web application                                  |
| `backend/`          | Node.js API, real-time channel and all business rules   |
| `ai-ml/`            | Python service for route optimisation and arrival times |
| `simulator/`        | GPS and trip simulator (Phase 7)                        |
| `config/`           | Cities and tool versions                                |
| `data/demo/`        | Synthetic demonstration data                            |
| `scripts/`          | Setup, start, stop and test tools                       |
| `docs/`             | Requirements, design, decisions and reports             |
| `.tools/`, `.data/` | Local programs, databases, maps and logs. Not in Git    |

## Documentation

- [Review package](docs/00-review-package.md) · [Requirements](docs/01-requirements.md) · [Architecture](docs/02-architecture.md) · [Database](docs/03-database.md)
- [AI integration contract](docs/04-ai-integration-contract.md) · [Roadmap, tests and risks](docs/05-roadmap-tests-risks.md) · [Decisions](docs/06-decisions.md)
- [Delays, notifications, attendance, analytics and privacy](docs/15-operations-and-privacy.md) · [MongoDB Atlas and public APIs](docs/16-atlas-and-public-apis.md) · [Installable app and offline](docs/17-pwa-and-offline.md) ? [Deployment plan](docs/18-deployment-plan.md) · [Navigation simplification](docs/19-navigation-simplification.md) · [Demonstration guide](docs/demonstration-guide.md) · [Final report](docs/final-report.md)
- [Tool review](docs/07-tool-review.md) · [Login, users and permissions](docs/09-authentication.md) · [Administration](docs/10-administration.md) · [Seats and routes](docs/11-seats-and-routes.md) · [Trips and tracking](docs/12-trips-and-tracking.md) · [Parent portal](docs/13-parent-portal.md) · [Simulator and datasets](docs/14-simulator-and-datasets.md) · [Test plan](docs/test-plan.md) · [Installation guide](docs/installation-guide.md)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database Licence.
