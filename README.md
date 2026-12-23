# Bell — School Transport Management Platform

Manages school buses, students, routes, seat allocations, trips, attendance, privacy requests, and parent concerns, with live tracking, predicted arrival times, AI route optimisation, live weather/traffic, and a seeded simulator across **Coimbatore** (default) and **Chennai**.

**Status (23 December 2026):** Features complete and verified locally on 23 December (lint, 1,658 backend, 70 frontend, 70 Python, 38 script and 201 browser tests passing). The data was migrated to MongoDB Atlas and the app is configured for it (`MONGODB_TARGET=atlas`; this computer's current IP must be on the Atlas allow-list). Deployment waits for approval. Coimbatore is the demonstration city; Chennai data and routing are kept. All six roles (**Super Admin, Transport Admin, Transport Staff, Driver, Parent, Student**), **dual-OSRM routing** (Coimbatore `:5001` and Chennai `:5002`), live **TomTom traffic** (display-only) and **Open-Meteo weather**, **OR-Tools optimisation**, **LightGBM ETA** (Coimbatore-trained; baseline fallback), **offline GPS and attendance queues**, **QR transport cards**, **7 live simulator scenarios**, **16 analytics reports**, and **privacy deletion workflows** are implemented and verified locally. Full results and honest limitations: [Final Report](docs/final-report.md).

> **Important notes**
>
> - All demonstration people, schools, trips, and GPS histories are **synthetic**.
> - Redis caching uses **signed Memurai Developer Edition 8.2.3** (Redis-compatible) for local development and demos only. Its licence automatically stops it after 10 days and forbids production use; production should use official Redis on Linux or licensed Memurai.
> - `eta-lgbm 1.0.0` was trained and evaluated on **Coimbatore simulated data only** (not validated for Chennai or real roads).

## Quick start (Windows)

Requires **Windows 10/11 (64-bit)**, **Node.js ≥ 24.2** (tested with `26.13.1`), and installed **MongoDB ≥ 8** (tested with `9.0.8`; only `mongod.exe` is used — port `27017` is never touched).

```sh
npm run setup     # first time only: downloads local tools, builds maps, prepares DB, creates .env
npm start         # starts all 7 services (MongoDB, Redis, OSRM CBE, OSRM CHN, AI, Backend, Frontend)
npm run seed      # adds idempotent simulated data for Coimbatore and Chennai
npm stop          # stops only the services started by Bell
```

You can also double-click `start.cmd` and `stop.cmd`.

Open <http://127.0.0.1:5273>, tick **Use simulated data (for demonstrations)**, and sign in with any role account listed in the local gitignored `docs/demo-credentials.md` (shared password stored in `.env.demo`). Live mode (`bell` database) rejects demo credentials; create a real admin via `npm run create-admin`.

| Service               | Default Address                      | Notes                                                   |
| --------------------- | ------------------------------------ | ------------------------------------------------------- |
| Frontend (Vite)       | <http://127.0.0.1:5273>              | Proxies `/api` and `/socket.io` to the backend          |
| Backend API & Swagger | `http://127.0.0.1:4100/api/v1/docs/` | REST API, Socket.IO, RBAC, multi-city isolation         |
| AI service (FastAPI)  | `http://127.0.0.1:8000` (internal)   | OR-Tools route optimiser & ETA service                  |
| OSRM (Coimbatore)     | `http://127.0.0.1:5001` (internal)   | Local `.data/maps/coimbatore` road network              |
| OSRM (Chennai)        | `http://127.0.0.1:5002` (internal)   | Auto-started from `.data/maps/chennai`                  |
| MongoDB replica set   | `127.0.0.1:27018` (internal)         | `bell` (live) & `bell_sim` (simulation)                 |
| Redis (Memurai)       | `127.0.0.1:6379` (internal)          | Optional 15 s live-position/ETA cache; MongoDB fallback |

## Common commands

| Command                       | Purpose                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run status`              | Shows running state, ports, and PIDs for all 7 services                                   |
| `npm restart`                 | Restarts services to pick up `.env` changes                                               |
| `npm run lint`                | Runs ESLint and Prettier checks across the workspace                                      |
| `npm test`                    | Runs scripts, backend (sequential Vitest), frontend (Vitest), and AI (`pytest`) suites    |
| `npm run test:e2e`            | Runs Playwright Chrome E2E suite (mobile, tablet, desktop) against the running stack      |
| `npm run build -w frontend`   | Builds production PWA bundle (`frontend/dist`)                                            |
| `npm run seed`                | Seeds synthetic Coimbatore & Chennai demo data idempotently                               |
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

| Folder              | Contents                                                                                |
| ------------------- | --------------------------------------------------------------------------------------- |
| `frontend/`         | Svelte 5 + Tailwind CSS + Leaflet + Chart.js PWA (64 pages across 4 portals)            |
| `backend/`          | Node.js 24, Express 5, Mongoose 9, Socket.IO, Zod OpenAPI API (32 collections)          |
| `ai-ml/`            | Python 3.13, FastAPI, OR-Tools optimiser, LightGBM ETA models & evaluations             |
| `config/`           | City definitions (`cities.json`, incl. TomTom traffic points) and pinned tool versions  |
| `scripts/`          | Setup, service lifecycle, seeding, backup/restore, Atlas check/transfer, and benchmarks |
| `docs/`             | Requirements, architecture, DB schema, guides, phase reports, final report, screenshots |
| `.tools/`, `.data/` | Local binaries, MongoDB data, Redis config, OSRM maps, logs, backups (gitignored)       |

## Key documentation

- **Submission & Demo:** [Final report](docs/final-report.md) · [Demonstration guide](docs/demonstration-guide.md) · [Installation guide](docs/installation-guide.md) · [Deployment plan](docs/18-deployment-plan.md)
- **Design & Spec:** [Requirements](docs/01-requirements.md) · [Architecture](docs/02-architecture.md) · [Database & ER diagram](docs/03-database.md) · [AI integration contract](docs/04-ai-integration-contract.md) · [Decisions](docs/06-decisions.md)
- **Security & Operations:** [Authentication & RBAC (6 roles)](docs/09-authentication.md) · [Administration](docs/10-administration.md) · [Seats & routes](docs/11-seats-and-routes.md) · [Trips & tracking](docs/12-trips-and-tracking.md) · [Parent portal](docs/13-parent-portal.md) · [Simulator & datasets](docs/14-simulator-and-datasets.md) · [Operations, QR & privacy](docs/15-operations-and-privacy.md) · [Atlas & public APIs](docs/16-atlas-and-public-apis.md) · [Installable app & offline](docs/17-pwa-and-offline.md) · [Navigation simplification](docs/19-navigation-simplification.md)
- **Historical & Reference:** [Review package](docs/00-review-package.md) · [Roadmap, tests & risks](docs/05-roadmap-tests-risks.md) · [Tool review](docs/07-tool-review.md) · [Test plan](docs/test-plan.md) · [External demo data](docs/20-external-demo-data.md)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Traffic data © TomTom.
