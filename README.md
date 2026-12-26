# ZOOP — School Transport Management Platform

ZOOP manages school buses, students, stops, seats, routes, trips, attendance, absence notices, authorised handover, emergencies, privacy requests and parent concerns. It provides live bus tracking, predicted arrival times, route optimisation and a seeded simulator. Coimbatore is the only city used for demonstration, simulation, machine learning and testing since 20 December 2026; the Chennai configuration and map are kept but not used.

ZOOP is the user-facing name. The project folder, the repository, the database names (`bell`, `bell_sim`), the Android package and internal service names still use the earlier working name Bell, and stay unchanged on purpose.

**Status (26 December 2026):** technical development for a supervised pilot is complete and verified **locally only**, on a development computer with synthetic Coimbatore data. ZOOP is not deployed yet, and no physical phone or real bus has run it. Results and open items: [Final development report, 26 December](docs/33-final-application-development-2026-12-26.md). Deployment preparation: [deploy/README.md](deploy/README.md) and the [deployment guide](docs/review/deployment-guide.md).

| Label                         | Meaning                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------- |
| Implemented, locally verified | Built and covered by automated tests on the development computer              |
| Deployment-ready              | Prepared (containers, Railway settings, CI), not yet run in the cloud         |
| Needs physical verification   | Works in tests and simulation; must still be checked on real phones and buses |
| Planned                       | Not built yet                                                                 |

> **Important notes**
>
> - All demonstration people, schools, trips and GPS histories are **synthetic**.
> - The ETA model `eta-lgbm 1.0.0` was trained and evaluated on **simulated Coimbatore trips only**. It is used only for stops up to 15 minutes ahead, where its test errors beat the baseline; further stops use the baseline estimate. Neither has been measured on real roads.
> - Redis caching uses **signed Memurai Developer Edition 8.2.3** (Redis-compatible) for local development only. Its licence stops it after 10 days and forbids production use; production uses official Redis on Linux.

## Seven account types

| Account         | Portal                      | Main work                                                                                                            |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Super Admin     | Office                      | Whole system: settings, schools, roles, audit log, backups, AI model activation, administrative trip closure         |
| Transport Admin | Office                      | Daily operations: students, fleet, seats, routes, optimisation, trips, reports; closure by exception only if granted |
| Transport Staff | Office                      | Only the duties granted to them individually                                                                         |
| Driver          | Driver (web or Android app) | Own trips: start, live GPS, attendance, stop actions, delays, incidents, SOS                                         |
| Attendant       | Attendant                   | Attendance and authorised handover on own trips                                                                      |
| Parent          | Parent                      | Own children: live bus, arrival times, schedules, history, absence notices, concerns                                 |
| Student         | Student                     | Own bus, live view during the trip, schedule, attendance                                                             |

Office users assigned to schools work only with those schools; the others only reach their own records. Full permission matrix: [Authentication and roles](docs/09-authentication.md).

## Architecture in short

```mermaid
flowchart LR
  W[Web app: Svelte 5 PWA] --> C[Caddy: static files and /api proxy]
  A[Android driver app: WebView + native GPS] --> C
  C --> B[Node.js backend: Express 5, Socket.IO, all rules and permissions]
  B --> M[(MongoDB Atlas)]
  B -.->|optional cache| R[(Redis)]
  B -->|internal key| P[Python AI service: OR-Tools optimiser, LightGBM ETA]
  B --> O[OSRM: Coimbatore road network]
  B -.-> N[Firebase push, email]
  K[Backup job] --> M
  K --> S[(S3-compatible storage, encrypted)]
```

- The **backend** owns every rule, permission, transaction and notification. It never depends on Redis, the AI service or public APIs for core trip work.
- The **Python AI service** is a separate service. It solves route optimisation with OR-Tools and serves the LightGBM ETA model. If the model does not answer within 1.5 seconds, the backend's own baseline estimate (road times plus the trip's traffic buffer) is used.
- **OSRM** gives road distances and times from the OpenStreetMap road network (Geofabrik extract). If OSRM does not answer, optimisation reuses a stored copy of its earlier answer for the same stops, or stops without changing any route.

Details: [Architecture](docs/02-architecture.md).

## Quick start (Windows)

Requires **Windows 10/11 (64-bit)**, **Node.js ≥ 24.2** (tested with `26.13.1`), and installed **MongoDB ≥ 8** (tested with `9.0.8`; only `mongod.exe` is used — port `27017` is never touched).

```sh
npm run setup     # first time only: downloads local tools, builds maps, prepares DB, creates .env
npm start         # starts MongoDB, Redis, OSRM, AI, backend and frontend (plus a second city's OSRM if its map is built)
npm run seed      # adds idempotent simulated data
npm stop          # stops only the services started by this project
```

You can also double-click `start.cmd` and `stop.cmd`.

Open <http://127.0.0.1:5273>, tick **Use simulated data (for demonstrations)**, and sign in with any role account listed in the local gitignored `docs/demo-credentials.md` (shared password stored in `.env.demo`). Live mode (`bell` database) rejects demo credentials; create a real admin via `npm run create-admin`.

| Service               | Default Address                      | Notes                                                         |
| --------------------- | ------------------------------------ | ------------------------------------------------------------- |
| Frontend (Vite)       | <http://127.0.0.1:5273>              | Proxies `/api` and `/socket.io` to the backend                |
| Backend API & Swagger | `http://127.0.0.1:4100/api/v1/docs/` | REST API, Socket.IO, permissions, school and city limits      |
| AI service (FastAPI)  | `http://127.0.0.1:8000` (internal)   | Separate Python service: OR-Tools optimiser and LightGBM ETA  |
| OSRM (Coimbatore)     | `http://127.0.0.1:5001` (internal)   | Local `.data/maps/coimbatore` road network                    |
| OSRM (Chennai)        | `http://127.0.0.1:5002` (internal)   | Kept, not used; started only if `.data/maps/chennai` is built |
| MongoDB replica set   | `127.0.0.1:27018` (internal)         | `bell` (live) & `bell_sim` (simulation)                       |
| Redis (Memurai)       | `127.0.0.1:6379` (internal)          | Optional 15 s live-position/ETA cache; MongoDB fallback       |

## Common commands

| Command                       | Purpose                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run status`              | Shows running state, ports, and PIDs of the local services                                |
| `npm restart`                 | Restarts services to pick up `.env` changes                                               |
| `npm run lint`                | Runs ESLint and Prettier checks across the workspace                                      |
| `npm test`                    | Runs scripts, backend (sequential Vitest), frontend (Vitest), and AI (`pytest`) suites    |
| `npm run test:e2e`            | Runs Playwright Chrome E2E suite (mobile, tablet, desktop) against the running stack      |
| `npm run build -w frontend`   | Builds production PWA bundle (`frontend/dist`)                                            |
| `npm run seed`                | Seeds synthetic demo data idempotently                                                    |
| `npm run demo-data`           | Regenerates local synthetic datasets under `data/demo/`                                   |
| `npm run create-admin`        | Creates the first administrator for live data (`bell`)                                    |
| `npm run prepare-database`    | Checks/prepares production indexes and validators                                         |
| `npm run gps-sender`          | Drives today's simulated trips like drivers' phones                                       |
| `npm run test:gps-load`       | Runs 20-bus / 200-parent 10-minute GPS load benchmark on test DBs                         |
| `npm run backup`              | Writes compressed local backups of `bell` and `bell_sim` to `.data/backups/<timestamp>/`  |
| `npm run restore-check`       | Restores newest backup into scratch DBs, verifies counts/ID hashes/indexes, cleans up     |
| `npm run check-atlas`         | Validates MongoDB Atlas URI, TLS, transactions, and change streams (read-only on app DBs) |
| `npm run transfer-to-atlas`   | Dry-run plan for Atlas copy (`--apply --confirm bell,bell_sim` required to write)         |
| `npm run test-records-report` | Read-only report of test leftovers in `bell` and `bell_sim`                               |

## Folder structure

| Folder              | Contents                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `frontend/`         | Svelte 5 + Tailwind CSS + Leaflet + Chart.js PWA (office, driver, attendant, parent, student) |
| `backend/`          | Node.js 24, Express 5, Mongoose 9, Socket.IO, Zod OpenAPI API                                 |
| `ai-ml/`            | Python 3.13, FastAPI, OR-Tools optimiser, LightGBM ETA models and evaluations                 |
| `driver-app/`       | Capacitor Android shell for the driver pages, with native background GPS                      |
| `deploy/`           | Container files and Railway settings for the six cloud services                               |
| `config/`           | City definitions (`cities.json`) and pinned tool versions                                     |
| `scripts/`          | Setup, service lifecycle, seeding, backup/restore, Atlas check/transfer, and benchmarks       |
| `openspec/`         | Approved change proposals and specifications                                                  |
| `docs/`             | Requirements, architecture, database, guides, reports, review and test results                |
| `.tools/`, `.data/` | Local binaries, MongoDB data, Redis config, OSRM maps, logs, backups (gitignored)             |

## Key documentation

- **Status and delivery:** [Final development report, 26 December](docs/33-final-application-development-2026-12-26.md) · [Final development report, 25 December](docs/28-final-development-report-2026-12-25.md) · [Supervised pilot checklist](docs/29-supervised-pilot-checklist.md) · [Deployment plan](docs/18-deployment-plan.md) · [Deployment guide](docs/review/deployment-guide.md)
- **Design and specification:** [Requirements](docs/01-requirements.md) · [Architecture](docs/02-architecture.md) · [Database & ER diagram](docs/03-database.md) · [AI integration contract](docs/04-ai-integration-contract.md) · [Decisions](docs/06-decisions.md)
- **Security and operations:** [Authentication & roles (7 roles)](docs/09-authentication.md) · [Administration](docs/10-administration.md) · [Seats & routes](docs/11-seats-and-routes.md) · [Trips & tracking](docs/12-trips-and-tracking.md) · [Parent portal](docs/13-parent-portal.md) · [Simulator & datasets](docs/14-simulator-and-datasets.md) · [Operations, QR & privacy](docs/15-operations-and-privacy.md) · [Atlas & public APIs](docs/16-atlas-and-public-apis.md) · [Installable app & offline](docs/17-pwa-and-offline.md) · [Secure Atlas access](docs/23-secure-atlas-access.md) · [Android driver app](docs/25-android-driver-app.md) · [Tamil review](docs/26-tamil-review.md)
- **Historical and reference:** [Final report (23 December)](docs/final-report.md) · [Demonstration guide](docs/demonstration-guide.md) · [Installation guide](docs/installation-guide.md) · [Review package](docs/00-review-package.md) · [Roadmap, tests & risks](docs/05-roadmap-tests-risks.md) · [Tool review](docs/07-tool-review.md) · [Test plan](docs/test-plan.md) · [External demo data](docs/20-external-demo-data.md)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Traffic data © TomTom.
