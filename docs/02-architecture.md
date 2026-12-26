# 02 System architecture

Diagrams use Mermaid (rendered natively by GitHub and most Markdown viewers).

Updated on 26 December 2026. ZOOP is the user-facing name; internal names such as the `bell` databases and the `X-Bell-City` header are unchanged. The ETA model runs in the separate Python AI service, not inside the backend; the backend keeps its own baseline estimate as the fallback. Seven roles use five portals. Status labels: everything on this page is implemented and verified locally; the cloud layout (Caddy, Railway, encrypted off-site backups) is deployment-ready but not yet run; GPS, push and Android behaviour still need physical verification.

## 1. High-level component architecture

```mermaid
flowchart TB
  subgraph Browser["Svelte 5 Frontend PWA (5 portals)"]
    A[Office portal: Super Admin, Transport Admin, Transport Staff]
    D[Driver portal + GPS/Attendance queues]
    AT[Attendant portal]
    P[Parent portal]
    S[Student portal]
  end
  AND[Android driver app: WebView + native background GPS]
  SIM[Seeded Simulator / 7 live scenarios]
  subgraph Node["Node.js 24 Backend (Express 5 + Socket.IO)"]
    API[REST API + Zod OpenAPI + X-Bell-City]
    IO[Socket.IO + city-scoped fleet rooms]
    ETA_NODE[Baseline ETA: road times + traffic buffer]
    TRUST[GPS trust check]
    W[Workers: notification outbox, retention, trip watch]
  end
  M[(MongoDB 9 replica set: bell & bell_sim, or Atlas)]
  R[(Redis cache: Memurai 8.2.3 local/demo)]
  subgraph Py["Python 3.13 FastAPI AI Service (:8000)"]
    OPT[OR-Tools route optimiser]
    ETA_PY[LightGBM ETA model, training & evaluation]
  end
  subgraph Routing["Local OSRM Router (createOsrmRouter)"]
    O_CBE[OSRM Coimbatore :5001]
    O_CHN[OSRM Chennai :5002]
  end
  subgraph Public["Optional Public APIs (cached, zero PII)"]
    OM[Open-Meteo weather]
    NOM[Nominatim place search]
    TT[TomTom traffic flow & incidents]
  end

  A & D & AT & P & S --> API
  AND --> API
  A & P & S <--> IO
  SIM -->|same REST API/services as driver phone| API
  API --> M
  W --> M
  API -.->|15 s TTL, Mongo fallback| R
  API --> IO
  W --> IO
  API --> TRUST
  API --> ETA_NODE
  API -->|X-Internal-Key| OPT
  API -->|X-Internal-Key, 1.5 s limit, else baseline| ETA_PY
  API -->|auto by city / coordinate| O_CBE
  API -->|auto by city / coordinate| O_CHN
  API -.->|15 min cache per city| OM
  API -.->|1 req/s, 24 h cache, office only| NOM
  API -.->|10 min cache + atomic Mongo quota| TT
```

### Key architectural responsibilities

| Component | Owns | Must not do |
| --- | --- | --- |
| Node.js backend | All business logic, permissions (7 roles), school and city limits (`X-Bell-City`), MongoDB writes, transactions, Socket.IO, notification outbox, audit logging | Depend on Redis, Python, or public APIs for core operations |
| Python AI service | OR-Tools vehicle routing optimisation; serving the active LightGBM ETA model; ETA training and evaluation | Read/write MongoDB directly or send user notifications |
| `createOsrmRouter` | Automatic routing by explicit city key or coordinate `serviceArea` to Coimbatore (`:5001`) or Chennai (`:5002`, kept, not used since 20 December); optimisation stores a copy of each road-time matrix for 30 days as the fallback | Receive student names, emails, phones, or use public demo OSRM |
| Redis (Memurai locally) | Short-lived cache (15 s TTL for `LatestPosition` + ETA, per-city weather/traffic caches) | Store any authoritative record not persisted in MongoDB |
| Public APIs (Open-Meteo, Nominatim, TomTom) | City-level weather, staff-initiated place search, main-road traffic flow/incidents (display-only) | Receive personal data or block core trip/tracking flows |
| Simulator | Deterministic seeded dataset generation and live trip/fault simulation (7 triggerable scenarios) | Bypass validation when running live trips |

### Default local ports

| Service | Port | Access |
| --- | --- | --- |
| Frontend (Vite) | `5273` | Browser (`127.0.0.1`) |
| Backend REST & Socket.IO | `4100` | Proxied via frontend; direct Swagger at `/api/v1/docs/` (`settings.manage`) |
| AI service (FastAPI) | `8000` | Internal (`X-Internal-Key`) |
| OSRM (Coimbatore) | `5001` | Internal |
| OSRM (Chennai) | `5002` | Internal (auto-started when `.data/maps/chennai/build.json` exists) |
| MongoDB replica set (`bell-rs`) | `27018` | Internal (never port `27017`) |
| Redis (Memurai 8.2.3) | `6379` | Internal, password-protected, no persistence (`save ""`) |

## 2. Multi-city isolation design

- `config/cities.json` defines **Coimbatore** (default) and **Chennai** with `center`, `serviceArea`, `timeZone`, `demoSchool`, map source, and verified `trafficPoints` (5 corridors each).
- Admin-portal users select a city via the header `<select>`, which sends `X-Bell-City: coimbatore | chennai` on REST requests and Socket.IO `fleet:subscribe`. Unknown keys return `400 UNKNOWN_CITY`.
- Non-admin roles (`driver`, `attendant`, `parent`, `student`) **ignore** `X-Bell-City` and stay strictly scoped to their own assigned records.
- Socket.IO fleet rooms are partitioned by environment **and** city: `<env>:fleet:<city>`.
- Weather and traffic Redis caches are keyed per city (`weather:current:<slug>`, `traffic:current:<slug>`).
- TomTom quota accounting uses an atomic MongoDB update pipeline in `systemSettings` so counts survive full service restarts and concurrent refreshes.
- `createOsrmRouter` routes every `nearest`, `departure`, `route`, and `table` call to the matching city's `osrm-routed` instance automatically (returning `409 OSRM_CITY_MISMATCH` if an explicit city has no running OSRM).

## 3. GPS update, ETA, and offline reliability flow

```mermaid
sequenceDiagram
  participant D as Driver PWA (IndexedDB queues)
  participant B as Backend
  participant M as MongoDB
  participant R as Redis (15 s cache)
  participant P as Parent / Student / Admin
  D->>B: POST /trips/:id/positions (batch, unique eventId)
  B->>B: Check driver, status, bounds, accuracy, speed, clock
  B->>B: GPS trust: mock location, frozen position while driving
  alt Not trusted
    B->>M: Store point as "untrusted" (history only), alert office once per episode, audit
    B-->>D: late + trust: untrusted (the phone does not resend it)
  end
  B->>M: Insert gpsHistory (unique tripId + eventId)
  B->>M: Conditional update latestBusPositions if recordedAt is newer
  alt Position is newer
    B->>R: Refresh latest-position:<env>:<tripId>
    B-->>P: Socket.IO position update (city/ownership scoped)
    B->>B: Baseline ETA (road times + traffic buffer)
    B->>B: Model ETA from the Python service for stops within its trusted horizon
    B->>B: Evaluate delay (>300 s), recovery (≤240 s), early/deviation/stop/missed
    B->>M: Save ETA + watch state + deduped notifications
    B-->>P: ETA & notification events
  else Late or duplicate
    B->>B: Store late history or ignore duplicate (200 ok)
  end
  B-->>D: accepted / duplicate / rejected summary
```

- **Offline queues (IndexedDB):** Drivers queue both **GPS points** (`gpsQueue.js`, max 2,000) and **attendance marks** (`attendanceQueue.js`) while offline; both flush on reconnect using idempotent keys to prevent duplicates.
- **Jump recovery:** After 3 rejected points that agree with each other, the backend resets the reference position (`GpsPoint.eventId` widened to `68` chars to allow `~0`/`~1` confirmation suffixes).
- **GPS trust (26 December 2026):** a point marked as a mock location by Android, or the same position repeated while the bus reports driving speed, starts an untrusted episode. Untrusted points are stored in the history for the office and the trip's driver, but never become the live position that families see and never move arrival times; families see the last trusted position with its age. The office gets one alert per episode and one when the position is trusted again (three clean points over at least 30 seconds); both are audited. Offline batches of clean points are accepted as before.
- **Tracking status thresholds:** Live (`< 20 s`), Delayed update (`20–60 s`), GPS signal lost (`> 60 s` with heartbeat), Offline (`> 60 s` no contact), Trip completed.

## 4. Trip lifecycle

```mermaid
stateDiagram-v2
  [*] --> scheduled
  scheduled --> ready: bus, driver, route confirmed
  ready --> in_progress: driver starts trip
  in_progress --> completed: driver completes (no child left on board)
  in_progress --> interrupted: breakdown / incident
  interrupted --> in_progress: resume (same or replacement bus)
  interrupted --> completed: office completes with reason
  interrupted --> cancelled: office cancels with reason
  scheduled --> cancelled: office cancels with reason
  ready --> cancelled: office cancels with reason
  completed --> [*]
  cancelled --> [*]
```

Each trip snapshots its `RouteVersion` and `studentIds`, so later edits never rewrite historical or running trips. `trackingEndedFor[]` ends a parent's/student's live bus view immediately after drop-off.

## 5. Seat allocation & capacity guarantees

1. Conditional atomic update (`occupied.<dir> < capacity`).
2. Multi-document MongoDB transaction covering allocation, counter, waiting list, and audit log.
3. MongoDB collection validator on `buses` rejecting `occupied > capacity`.
4. Partial unique indexes allowing one open seat and one open waiting request per student per direction.

## 6. Route optimisation & approval workflow

```mermaid
sequenceDiagram
  participant A as Admin / Super Admin
  participant B as Backend
  participant O as City OSRM (:5001 / :5002)
  participant Y as Python OR-Tools (:8000)
  participant M as MongoDB
  A->>B: POST /optimisations (X-Bell-City)
  B->>M: Create OptimisationRun (status: running)
  B->>M: Traffic profile: completed trips of the last 28 days, same direction
  B->>O: Headed road distance/time matrix (retried + LRU cached)
  alt OSRM does not answer
    B->>M: Stored copy of an earlier matrix covering these stops (30 days)
  end
  B->>Y: Anonymous IDs, numbers, matrix, traffic factor
  Y-->>B: Proposals, baseline (M1), solver status, termination, attempts
  B->>B: Independently validate every constraint & publishing rule
  B->>O: Fetch road shapes for map comparison
  B->>M: Save completed proposals (waiting for decision)
  A->>B: POST /optimisations/:id/approve (reason, effectiveFrom)
  B->>B: Verify inputFingerprint unchanged
  B->>M: Transaction: new RouteVersions, seats, audit log
```

- **Traffic-aware planning:** with at least 5 completed trips of the same school and direction in the last 28 days, the planned buffer is the 75th percentile of how much longer the trips took than the road network's times (capped at 100 %). Morning and evening trips are measured separately. History never lowers the school's own buffer. With fewer trips the static buffer is used, and the page says so. TomTom live traffic stays display-only, because a snapshot of a few corridors at planning time says little about tomorrow's trip.
- **Solver reporting:** the AI service reports how the search ended (optimal, stopped by the time limit with a plan, no plan in time, proven infeasible, or failed) and each strategy it tried, read from OR-Tools' own status values. Only a run with a valid plan (`FEASIBLE` or `PARTIAL`) can be approved; a failed run never replaces the routes in force.

## 7. Roles & portals (summary)

Seven system roles across five portals (`admin`, `driver`, `attendant`, `parent`, `student`); full matrix in [09 Authentication](09-authentication.md):
- **Super Admin / Transport Admin / Transport Staff** → `admin` portal (Staff filtered by effective grants; office users assigned to schools see only those schools; City selector in header)
- **Driver** → `driver` portal, in the browser or the Android app (`own.trips`)
- **Attendant** → `attendant` portal (`own.attendance`: attendance and handover on own trips)
- **Parent** → `parent` portal (`own.children`)
- **Student** → `student` portal (`own.transport`, 4-item simplified nav)

## 8. API outline (`/api/v1`)

Generated live from Zod schemas via `@asteasolutions/zod-to-openapi` (Swagger UI gated to `settings.manage`):

| Area | Key endpoints |
| --- | --- |
| Health & City | `GET /health`, `GET /health/ready`, `GET /cities`, `GET /city`, `GET /dashboard`, `/settings` |
| Auth & Users | `POST /auth/{login,refresh,logout,set-password,change-password}`, `/me`, `/users`, `/roles`, `/audit-logs` |
| Fleet & People | `/schools`, `/buses`, `/maintenance`, `/drivers`, `/parents`, `/students`, `/students/:id/card`, `/stops`, `/stops/:id/road-distance`, `/student-imports` |
| Seats & Routes | `/allocations`, `/allocations/plan`, `/allocations/suggestions`, `/waiting-list`, `/routes`, `/routes/preview`, `/routes/:id/draft`, `/routes/:id/versions`, `/schedules` |
| Optimisation & AI | `GET /optimisation/options`, `/optimisations`, `POST /optimisations/:id/{approve,reject}`, `/ai/models`, `POST /ai/models/train`, `POST /ai/models/:id/activate` |
| Trips & Tracking | `/trips`, `POST /trips/:id/{ready,start,interrupt,resume,complete,cancel,positions,contact,delay,incidents}`, `/tracking/live`, `/tracking/access`, `/driver/trips` |
| Attendance | `GET/POST /trips/:id/attendance`, `POST /trips/:id/attendance/scan`, `GET /attendance` |
| Portals | `/parent/children`, `/parent/children/:id/{live,schedule,history,attendance,deletion-request}`, `/student-portal/{transport,live,schedule,attendance}` |
| Concerns & Privacy | `/concerns`, `/privacy/requests`, `POST /privacy/requests/:id/decision`, `/notifications` |
| Simulator | `/simulations`, `POST /simulations/:id/{pause,resume,stop,scenario}`, `PUT /simulations/:id/speed`, `POST /simulations/datasets` |
| Analytics & Public | `GET /analytics`, `GET /weather`, `GET /traffic`, `GET /places/{search,reverse}` |

## 9. Failure handling

| Failure | Behaviour |
| --- | --- |
| Redis down | Reads/writes continue directly against MongoDB; automatic reconnect |
| Python AI down or slower than 1.5 s | Node baseline ETA answers; optimisation ends cleanly with `AI_UNAVAILABLE` |
| OSRM down | Saved routes continue serving trips; optimisation uses a stored copy of the road times when one covers the stops, and says so; otherwise it stops with `ROADS_UNAVAILABLE` and the routes in force are unchanged |
| Suspicious GPS (mock location, frozen position) | Stored as untrusted, not shown to families, office alerted once per episode |
| Open-Meteo / TomTom / Nominatim down | Stale cache served with notice or `available: false`; never blocks core flows |
| Offline driver device | GPS and attendance queued in IndexedDB and synced idempotently on reconnect |
| Backend restart | MongoDB preserves trips, outbox notifications, and atomic TomTom quota; interrupted imports get 24 h TTL and can be cancelled |
