# 02 System architecture

The diagrams use Mermaid, which GitHub displays directly. Some editors need a Mermaid preview extension.

## 1. Components

```mermaid
flowchart TB
  subgraph Browser["Svelte frontend"]
    A[Admin portal]
    D[Driver portal PWA]
    P[Parent portal PWA]
  end
  SIM[Simulator]
  subgraph Node["Node.js backend"]
    API[Express REST API]
    IO[Socket.IO]
    W[Workers: outbox, ETA, retention]
  end
  M[(MongoDB: local replica set or Atlas, MONGODB_TARGET)]
  R[(Redis cache: Memurai, local/demo)]
  subgraph Py["Python FastAPI"]
    OPT[OR-Tools optimiser]
    ETA[LightGBM ETA]
  end
  OSRM[OSRM road routing]

  A & D & P --> API
  A & P <--> IO
  SIM -->|same API as a driver phone| API
  API --> M
  W --> M
  API -.-> R
  API --> IO
  W --> IO
  API -->|internal key| OPT
  W -->|internal key| ETA
  API --> OSRM
  subgraph Public["Public services (optional, cached, no personal data)"]
    OM[Open-Meteo weather]
    NOM[Nominatim place search]
    TT[TomTom traffic, only with a key]
  end
  API -.->|cached 15 min| OM
  API -.->|1 per second at most, office only| NOM
  API -.->|cached 10 min| TT
```

Added on 21 December 2026: the database can be local or MongoDB Atlas (chosen in `.env`, see [16 Atlas and public APIs](16-atlas-and-public-apis.md)); the three public services are optional and the platform works without them. The browser app is installable and opens offline ([17](17-pwa-and-offline.md)). Redis is a short-lived cache for the latest position and ETA (15 s expiry) with environment-labelled keys; MongoDB remains the source of truth and answers whenever Redis is unavailable. The local Windows cache is signed Memurai Developer Edition 8.2.3, for development and demonstrations only ([07](07-tool-review.md#redis-review)).

| Component | Owns | Must not do |
|---|---|---|
| Backend | All business decisions, permissions, data writes and notifications | Rely on Redis or Python being available for core functions |
| Python service | Calculations only | Read or write MongoDB, or contact users |
| Redis | Latest position and latest ETA, with expiry | Hold anything that is not already in MongoDB |
| Simulator | Generating movement and faults | Bypass the driver API when running live |
| OSRM | Distances, durations and road shapes | Receive names or student IDs |
| Open-Meteo, Nominatim, TomTom | Weather, place names and addresses, traffic speed | Receive names, emails, phone numbers or student IDs; be needed for any core function |

OSRM runs locally. The public OSRM demo server would receive children's home locations, so it is not used.

### Local ports

All services listen on this computer only (127.0.0.1) by default.

| Service | Port |
|---|---|
| Frontend (development) | 5273 |
| Backend API and Socket.IO | 4100 |
| Python service | 8000 |
| OSRM | 5001 |
| Project MongoDB | 27018 (the existing service stays on 27017) |
| Redis | 6379 |

### Changes to the recommended folder structure

These folders are added:

- `config/` holds the list of cities and the tool versions.
- `data/demo/` holds the synthetic demonstration data.
- `shared/` will hold the ETA baseline parameters and test values that Node.js and Python both read (Phase 5).
- `.tools/` and `.data/` hold local programs and databases. Git ignores them.

## 2. GPS update flow

```mermaid
sequenceDiagram
  participant D as Driver phone
  participant B as Backend
  participant M as MongoDB
  participant R as Redis
  participant P as Parent
  participant Y as Python ETA
  D->>B: GPS batch (1 or more points)
  B->>B: Check driver, trip status, coordinates, speed
  B->>M: Insert history (unique trip + device time)
  B->>M: Update latest position only if newer
  alt Position is newer
    B->>R: Cache latest position
    B-->>P: Live position
    B->>Y: Request ETA (short timeout)
    Y-->>B: Prediction or failure
    B-->>P: ETA from model or baseline
  else Late or duplicate
    B->>B: Keep in history or ignore
  end
  B-->>D: Accepted, duplicate and rejected points
```

The position is sent to parents before the ETA is requested, so a slow AI service cannot delay live tracking.

**As built:** the newest position is written to `latestBusPositions` in MongoDB first and cached in Redis for at most 15 seconds when `REDIS_ENABLED=true`; reads use the cache and fall back to MongoDB when it is unavailable. The estimate is stored with the position; the shared baseline inside Node.js is the fallback when the Phase 9 model is not used. Positions reach listeners through MongoDB change streams, so several backend servers stay in step. Points are identified by an ID made on the phone. Details: [12 Trips and tracking](12-trips-and-tracking.md).

### Point validation

Limits are settings; these are the starting values.

| Check | Rule | Result |
|---|---|---|
| Trip | Trip is in progress and assigned to this driver | Reject |
| After completion | Point recorded before completion, received within 30 minutes | History only |
| After completion | Point recorded after completion | Reject; not stored |
| Coordinates | Valid range and inside the service area | Reject |
| Accuracy | Worse than 100 m | History only; not shown as the live position |
| Speed | Above 120 km/h between neighbouring points | Reject |
| Clock | More than 2 minutes in the future after clock correction | Reject |
| Duplicate | Same trip and device time | Ignore, and report success so the phone stops retrying |

If the first accepted point was itself wrong, every correct point after it would look like a jump. After three rejected points that agree with each other, the backend accepts the new position as the reference.

### Tracking status

| Status | Condition |
|---|---|
| Live | Position under 20 seconds old |
| Delayed update | Position 20–60 seconds old |
| GPS signal lost | Position over 60 seconds old, but the phone is still in contact |
| Offline | No contact for over 60 seconds |
| Trip completed | Trip has ended |

## 3. Trip lifecycle

```mermaid
stateDiagram-v2
  [*] --> Scheduled
  Scheduled --> Ready: bus, driver and route confirmed
  Ready --> InProgress: driver starts
  InProgress --> Completed: driver completes
  InProgress --> Interrupted: breakdown or emergency
  Interrupted --> InProgress: resumed, same or replacement bus
  Interrupted --> Cancelled: admin, with reason
  Interrupted --> Completed: admin, with reason
  Scheduled --> Cancelled: admin, with reason
  Ready --> Cancelled: admin, with reason
  Completed --> [*]
  Cancelled --> [*]
```

- Each change records who made it, when and why.
- A trip keeps its own copy of the route version and student list, so later route edits do not alter past or running trips.
- A trip cannot be completed or cancelled while a student is recorded as on board. Each must first be dropped off or resolved by an administrator. This rule comes with attendance in Phase 11.

## 4. Seat allocation

Three independent safeguards protect capacity:

1. **Conditional update.** A seat is taken only if `occupied < capacity`, checked and changed in one database operation.
2. **Transaction.** The seat count, allocation record and audit entry are saved together or not at all.
3. **Database rule.** MongoDB rejects any bus record where occupied seats exceed capacity, even if application code has a bug.

Morning and evening seats are counted separately, and since Phase 4 each trip of a bus on its own, because one bus can make several trips. A unique index allows one open allocation per student per direction. Details: [11 Seats and routes](11-seats-and-routes.md).

Refusals return a code and a plain explanation, for example `NO_SEATS` or `BUS_UNAVAILABLE`. Reducing a bus below the seats in use is refused until somebody has moved those students.

## 5. Route optimisation and approval

```mermaid
sequenceDiagram
  participant A as Admin
  participant B as Backend
  participant O as OSRM
  participant Y as Python optimiser
  participant M as MongoDB
  A->>B: Request optimisation (buses, students, rules)
  B->>M: Save run as "running" (one at a time)
  B->>O: Distance and time matrix (checked, retried, reused)
  B->>Y: IDs, numbers and matrix only
  Y-->>B: Proposals, status, baseline (M1), routes in force
  B->>B: Same independent checks for every plan
  B->>O: Road shapes for the maps
  B->>M: Save as "waiting for a decision"
  A->>B: Compare, approve with reason and first day
  B->>B: Fingerprint of the input unchanged?
  B->>M: Seats, route versions, new and stopped routes, audit: one transaction
```

- If students, seats, buses, drivers or route versions changed after the calculation, approval is refused, the proposal is marked "out of date" and a new run is needed.
- Approval creates new route versions from tomorrow at the earliest. Trips before that day, and trips under way, keep their version; planned trips from that day follow the new versions.
- The backend checks the result itself and does not trust the solver's own totals. Python never writes to MongoDB.
- Implemented in Phase 8: [optimisationService.js](../backend/src/services/optimisationService.js), [optimisationCheck.js](../backend/src/services/optimisationCheck.js), [ai-ml/optimization](../ai-ml/optimization).

## 6. ETA, delays and notifications

```mermaid
flowchart LR
  G[New position] --> E[ETA: model or baseline]
  E --> Q{More than 5 min late?}
  Q -->|yes| N[Open delay episode]
  Q -->|no| C{Episode open and under 3 min late twice?}
  C -->|yes| V[Resolve episode]
  N & V --> O[(Outbox event)]
  O --> W[Worker]
  W --> L[(One notification per event and recipient)]
  L --> S[In-app]
  L --> H[Push or email, optional]
```

- The gap between opening at 5 minutes and resolving at 3 prevents repeated messages when a bus hovers around the limit.
- A new message for the same delay is sent only if it grows by another 5 minutes.
- The outbox event is saved in the same transaction as the change that caused it, so a crash cannot lose it.
- Failed deliveries retry after increasing waits, then are marked failed for an administrator to see.
- Breakdowns reach administrators immediately. Parents get a neutral "trip interrupted" message; details follow from an administrator.

## 7. Geofencing

Each stop moves in one direction only: approaching, entered, arrived, departed. The state is stored, so a wandering GPS signal cannot repeat an event.

Starting values: 60 m radius, 50 m maximum GPS error, and two consecutive points inside the area for arrival. With updates every 10 seconds, a stop shorter than that can be missed, so the driver's "Arrived" button always takes priority.

## 8. Permissions

| Action | Super Admin | Transport Admin | Staff | Driver | Parent |
|---|---|---|---|---|---|
| Manage administrators and system settings | Yes | No | No | No | No |
| Manage buses and drivers | Yes | Yes | If granted | No | No |
| Manage students and stops | Yes | Yes | If granted | No | No |
| Allocate seats | Yes | Yes | If granted | No | No |
| Approve routes | Yes | Yes | No | No | No |
| Create or cancel trips | Yes | Yes | If granted | No | No |
| Run trips and record attendance | No | Correct, with reason | No | Own trips | No |
| Live tracking | All buses | All buses | If granted | Own trip | Own child's trip |
| Reports and exports | Yes | Yes | If granted | Own trips | No |
| Simulator and model training | Yes | Yes | No | No | No |
| Audit logs | Yes | View | No | No | No |
| Decide deletion requests | Yes | Yes | No | Submit | Submit |

Parent access is checked against the database on every request and every Socket.IO subscription. Subscriptions are removed as soon as the right to track ends.

## 9. Authentication

Built in Phase 2. Details, diagrams and the full permission matrix are in [09 Login, users and permissions](09-authentication.md).

- Access tokens last 15 minutes and are held in memory. Refresh tokens are in a secure, HTTP-only cookie and change on each use.
- Each session is stored in MongoDB, so logout, password change or an administrator can end it. Ending a session also closes its sockets.
- The Python service accepts only requests carrying an internal key, and only from this computer by default.

## 10. API outline

Base path `/api/v1`. The full definition will be generated from the validation rules and shown in Swagger.

| Area | Main endpoints |
|---|---|
| Setup | `GET /city`, `GET /dashboard`, `/settings` |
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/set-password`, `/auth/change-password` |
| People | `/users`, `/drivers`, `/students`, `/parents`, `/student-imports` |
| Fleet | `/buses`, `/maintenance` |
| Places | `/schools`, `/stops` |
| Allocation | `/allocations`, `/allocations/plan`, `/allocations/suggestions`, `/waiting-list` |
| Routes | `/routes`, `/routes/:id/draft`, `/routes/:id/versions`, `/route-versions`, `/schedules` |
| Optimisation (built) | `GET /optimisation/options`, `GET /optimisations`, `POST /optimisations`, `GET /optimisations/:id`, `POST /optimisations/:id/approve`, `POST /optimisations/:id/reject` |
| Trips (built) | `/trips`, `/trips/summary`, `POST /trips/:id/{ready,start,interrupt,resume,complete,cancel}`, `/trips/:id/assignment`, `/trips/:id/corrections`, `/incidents` |
| Driver (built) | `GET /driver/trips`, `POST /trips/:id/positions`, `POST /trips/:id/contact`, `POST /trips/:id/points/:index/{arrive,depart,skip}`, `POST /trips/:id/{delay,incidents}`. Attendance follows in Phase 11 |
| Tracking (built) | `GET /tracking/live`, `GET /trips/:id/positions`, `GET /tracking/access` |
| Parent (built) | `GET /parent/children`, `GET /parent/children/:id/live`, `/schedule`, `/history`. Concerns and deletion requests follow |
| Notifications | `/notifications`, `POST /notifications/:id/read`, `/notifications/preferences` |
| Simulator (built) | `GET /simulations`, `POST /simulations`, `POST /simulations/:id/{pause,resume,stop}`, `PUT /simulations/:id/speed`, `POST /simulations/datasets` |
| Reports and AI | `GET /reports/:type`, `/ai/models`, `POST /ai/models/train`, `POST /ai/models/:id/activate` |
| Operations | `GET /health`, `GET /health/ready`, `/audit-logs` |

### Socket.IO events

| Direction | Event | Contents |
|---|---|---|
| Client to server | `trip:subscribe`, `trip:unsubscribe`, `fleet:subscribe`, `fleet:unsubscribe` | Trip ID, if any; permission is checked each time, and the answer comes back to the asker only |
| Server to client | `trip:position` (position, estimates and how current they are), `trip:changed` (status, stops, bus or driver), `resync` | As built in Phase 5. Only rooms the recipient was allowed to join |
| Parents | `child:subscribe`, `child:unsubscribe`; `child:position`, `child:changed`, `child:removed` | Built in Phase 6. Only the view of the own child |
| Server to client | `notification:new`, `access:revoked` | Notification, or the reason access ended |

## 11. Simulated and real data

Real data is in database `bell`, simulated data in `bell_sim`. Every session belongs to one of them, set at login, and the same code serves both. Redis keys and Socket.IO rooms carry the same label. Screens in simulation mode show a permanent banner.

In live simulation, buses send GPS through the same API as a phone, so demonstrations exercise the real validation and tracking code. At higher speeds the simulation uses its own clock, limited to 10×. Training datasets are generated directly to files, with no speed limit.

## 12. Behaviour when something fails

| Failure | Behaviour |
|---|---|
| Python service down | Baseline ETA continues and is labelled as such. An optimisation ends as "service failure" (`AI_UNAVAILABLE`) or "timeout" (`AI_TIMEOUT`); routes in force are unchanged |
| No trained model | Baseline ETA |
| Redis down | Latest positions and estimates are read from MongoDB; cached copies expire after 15 s. Reconnection is automatic |
| OSRM down | Saved route shapes and distances still serve trips. An optimisation ends as `ROADS_UNAVAILABLE` after three tries; straight lines are never used as road distances |
| MongoDB down | Requests fail clearly. Driver phones keep queuing GPS points and send them later |
| Phone offline | Points are queued on the phone and sent in order on reconnection |
| Backend restart | Outbox and trip state continue from MongoDB. A student import that was running can be continued |
| Wrong city's road map loaded | No road distance is given, instead of a wrong one |
