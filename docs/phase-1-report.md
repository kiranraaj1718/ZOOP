# Phase 1 completion report

**Date:** 16 December 2026
**Result:** complete. Phase 2 has not been started.

## 1. Summary

The foundation of the platform runs on this computer with one command and stops with another. A web page shows the state of every service, and a map shows the demonstration city with a school, 160 stops and a route along real roads.

There are no school transport features yet: no login, student management, trips or tracking. Those start in Phase 2.

**One answer is needed:** is the primary city Coimbatore or Chennai? The approval names both. Both maps are built and Coimbatore is active. See [section 10](#10-pending-approvals).

## 2. Completed activities

| Requested | Result |
|---|---|
| Project folder structure | Done, following §26 of the specification |
| Development environment | Done. Everything is inside the project folder |
| Dependency installation and compatibility | Done; see section 5 |
| Frontend foundation | Svelte application with layout, navigation, shared components, error handling and two pages |
| Backend foundation | Express API with checked settings, security headers, rate limit, API documentation and a real-time channel that refuses everyone until login exists |
| Python AI service foundation | FastAPI service protected by an internal key, with OR-Tools and LightGBM loaded |
| MongoDB replica set | Running on port 27018 with a login and transactions |
| Redis | Running as a cache only, after a [review](07-tool-review.md#redis-review) |
| OSRM with map data | Road networks built for Coimbatore and Chennai |
| Synthetic data | 160 stops, 1,000 students, their parents, 24 drivers and 20 buses for each city, saved as files |
| Environment configuration | `.env` is created with random passwords; `.env.example` explains each setting |
| Health checks | `/api/v1/health` and `/api/v1/health/ready` |
| Testing infrastructure | Unit, integration, browser, accessibility and load tests |
| Error handling and logging | One error format across both services. Logs hide passwords, contact details and positions |
| Start and stop scripts | `npm start`, `npm stop`, or double-click `start.cmd` and `stop.cmd` |
| Documentation | Ten documents, the README and this report |

## 3. Installed technologies

| Technology | Version | Where |
|---|---|---|
| Node.js | 26.13.1 | Already installed |
| MongoDB | 9.0.8 | Already installed; only the program file is used |
| Python | 3.13.18 | `.tools/` |
| Redis | 8.12.2, community build | `.tools/` |
| OSRM | 26.10.0 | `.tools/` |
| k6 | 2.4.0 | `.tools/` |
| uv | 0.13.16 | `.tools/` |
| Svelte, Vite, Tailwind CSS | 5.61.1, 8.4.4, 4.3.5 | `node_modules/` |
| Leaflet | 1.9.4 | `node_modules/` |
| Express, Mongoose, Socket.IO | 5.3.0, 9.13.6, 4.8.4 | `node_modules/` |
| FastAPI, OR-Tools, LightGBM | 0.168.1, 9.15.6755, 4.7.0 | `ai-ml/.venv/` |
| pandas, NumPy, scikit-learn | 3.1.2, 2.5.5, 1.10.0 | `ai-ml/.venv/` |
| Vitest, Playwright, pytest | 5.1.2, 1.66.0, 9.2.0 | `node_modules/`, `ai-ml/.venv/` |

The project uses about 2.5 GB of disk space, including 0.6 GB of downloads kept for adding more cities.

## 4. Folder structure

```text
bell/
├── frontend/      src: components, layouts, pages, services, stores, styles, utils · tests
├── backend/       src: config, controllers, middleware, routes, services, sockets,
│                       utils, validators (models and workers are empty) · tests
├── ai-ml/         api · tests (optimization, prediction, training and others are empty)
├── simulator/     empty until Phase 7
├── config/        cities.json, tools.json
├── data/demo/     synthetic data for Coimbatore and Chennai
├── scripts/       setup, start, stop, demo data, load test · tests
├── docs/          documents and test results
├── .github/       automated checks for GitHub
├── .tools/        local programs                      (not in Git)
└── .data/         database, maps, logs, downloads     (not in Git)
```

`.github/workflows/ci.yml` has been written but never run, because nothing has been pushed to GitHub.

## 5. Dependency compatibility

| Check | Result |
|---|---|
| JavaScript packages on Node.js 26 | All load. No version conflicts |
| `npm audit` | No known vulnerabilities |
| Python packages on 3.13 | All load. OR-Tools solved a small routing problem and proved an impossible one; LightGBM trained with missing values |
| OR-Tools on Python 3.15 | Not usable yet, so Python 3.13 is used |
| Packages for later phases (Chart.js, idb, csv-parse, Nodemailer, web-push, vite-plugin-pwa) | Work together in a trial build outside the project. Each is added when its phase needs it |
| vite-plugin-pwa 2.0.0 (Phase 12) | Works, but a package it depends on has four moderate security warnings. They affect building only, not the finished application. If they are still open in Phase 12, a hand-written service worker will be used instead |

## 6. Services and ports

All listen on this computer only (127.0.0.1).

| Service | Port | Memory |
|---|---|---|
| Frontend | 5173 | 169 MB |
| Backend API and real-time channel | 4000 | 129 MB |
| Python AI service | 8000 | 170 MB |
| OSRM | 5001 | 55 MB |
| Project MongoDB | 27018 | 150 MB |
| Redis | 6379 | 13 MB |
| Your existing MongoDB | 27017 | Not used |

## 7. Database connectivity

| Check | Result |
|---|---|
| Connection and replica set | Connected to `bell-rs` |
| Failed transaction | Every change is undone |
| 60 simultaneous requests for 10 seats | Exactly 10 accepted |
| Access without a login | Refused |
| Project login opening another database | Refused |
| MongoDB stopped and started again | The backend reconnects without a restart |
| Existing MongoDB service | Never contacted in Phase 1 |

No collections exist yet apart from temporary ones that tests create and delete in `bell_test`. No migration was run.

## 8. Test results

| Tests | Passed | Failed |
|---|---|---|
| Setup scripts and synthetic data | 17 | 0 |
| Backend, with the real MongoDB and Redis | 54 | 0 |
| Frontend | 18 | 0 |
| Python AI service | 14 | 0 |
| Browser, Coimbatore: 6 tests at 3 screen sizes, with accessibility checks | 18 | 0 |
| Browser, Chennai: the same tests | 18 | 0 |
| **Total** | **139** | **0** |

| Other check | Result |
|---|---|
| Code rules and formatting | No problems |
| Load check: 10 users for 15 seconds, health checks only | No errors; 95% of answers within 2 ms |
| Setup in a clean copy of the project | Works after the fixes below |
| Start and stop, four times in each folder | All services ready every time |
| Two safeguards removed on purpose (seat limit, real-time login) | The tests failed, as they should |

The full output is in [test-results/phase-1.md](test-results/phase-1.md).

### Failure drills

Each service was stopped while the platform was running, then started again.

| Stopped | Platform state | After restart |
|---|---|---|
| Redis | Reduced features | Recovered |
| AI service | Reduced features; standard ETA calculation | Recovered |
| OSRM | Reduced features; the map still shows stops | Recovered |
| MongoDB | Unavailable, and says so | Recovered |

### Safety of your other programs

| Test | Result |
|---|---|
| Another program already uses a needed port | Nothing starts, the message names the program, and it keeps running |
| A saved process ID now belongs to another program | That program is not touched |
| Installed Python versions after setup | Unchanged: 3.15 only |

### Problems found and fixed

| Problem | Found by |
|---|---|
| OSRM failed if the project path contained a space | Setup in a clean copy |
| After an incomplete setup, some services started before the problem was reported | Setup in a clean copy |
| The AI service sometimes closed seconds after starting: 6 of 12 starts in the clean copy. Windows was closing a hidden console that belongs to Python's launcher; what triggered it is not known. Python now starts without a console, and 12 of 12 starts succeeded | Setup in a clean copy |
| Health checks flooded the log | Load test |
| Redis wrote nothing to its log | Manual check |

## 9. Risks and limitations

### Remaining technical risks

| Risk | Response |
|---|---|
| The Redis build is unofficial and unsigned, and **no full virus scan was completed** | Local use only, with restricted access. Please scan `.tools\redis` with McAfee |
| The ML model may not beat the baseline (Phase 9) | Baseline fixed first; results reported as measured |
| Phones may stop GPS in the background (Phase 5) | Documented limit, offline queue and clear warnings |
| Nothing is committed, so there is no version history to go back to | See section 10 |
| The automated GitHub checks have never run | They will be checked at the first approved push |

### Known limitations

- Setup and start scripts work on Windows only.
- The map pictures come from OpenStreetMap's public server, so the map needs the internet. Road routing does not.
- OSRM drive times are without traffic. Simulated traffic arrives in Phase 7.
- Some stop names repeat with a number, such as "Puliakulam (2)", because many small roads have no name in OpenStreetMap.
- The fictional schools are at least 600 m from any school in the map data, but the map data may be incomplete.
- The load test covers health checks only. The full test is in Phase 14.
- Parts of the backend that stop on request, such as closing connections cleanly, work on Linux and with Ctrl+C. `npm stop` ends the backend directly, which is safe because nothing is kept only in memory.

## 10. Pending approvals

| # | Decision | Needed before |
|---|---|---|
| 1 | **Primary city:** Coimbatore (current setting) or Chennai | Any time; one setting |
| 2 | **Phase 2**, including the plan in section 12 | Phase 2 |
| 3 | **Local Git commits**, one at the end of each phase and never pushed | Recommended now |
| 4 | M2: definition of the ETA baseline | Phase 5 |
| 5 | M4: what parents see on the map | Phase 6 |
| 6 | M1: definition of the naive route baseline | Phase 8 |
| 7 | M6: no simulated-data model for real trips | Phase 9 |
| 8 | M9: optional features | Phase 12 |
| 9 | M7: how long data is kept | Any real use |

All nine mentor decisions, and the decisions made during this phase, are in [06 Decisions](06-decisions.md).

## 11. Starting and stopping

```sh
npm start          # about 15 seconds
npm run status
npm stop           # about 3 seconds
```

Or double-click `start.cmd` and `stop.cmd`. Then open <http://127.0.0.1:5173>. The [installation guide](installation-guide.md) covers setup on another computer and common problems.

## 12. Phase 2 plan

**Goal:** people can log in, and each role can do only what it is allowed to do.

| Step | Work |
|---|---|
| 1 | Data models with checks and indexes for users, sessions, people, buses, schools, stops, settings and audit logs. Trip and tracking models follow in the phases that use them |
| 2 | Login, logout, renewed sessions, account activation by single-use link, password change, and limits on repeated attempts |
| 3 | The permission table from [02, section 8](02-architecture.md#8-permissions), checked on every route, plus ownership checks for parents and drivers |
| 4 | A command to create the first Super Admin. It prints an activation link; there is no default password |
| 5 | Login for the real-time channel |
| 6 | Login and activation pages, and separate areas for administrators, drivers and parents |
| 7 | Choice between real and simulated data at login, with a clear banner |
| 8 | Loading the synthetic people into the simulation database, with a command that refuses to touch the real one |

**Finished when:** every route is tested against every role, an ended session stops working at once, and a parent or driver cannot read another person's records.

**New packages:** none. bcrypt and jsonwebtoken are already installed and checked.

**Please note:** step 1 creates new collections and indexes, and step 8 adds synthetic records, both only in the project's own MongoDB. Neither changes existing data.
