# Installation guide

## 1. Prerequisites

| Requirement | Notes |
| --- | --- |
| Windows 10 or 11 (64-bit) | Setup downloads Windows-compatible binaries into `.tools/` |
| Node.js 24.2 or later | Tested with `26.13.1` |
| MongoDB 8 or later, installed | Only `mongod.exe` / tools are used; tested with `9.0.8`. Port `27017` is never touched |
| Google Chrome | Needed for Playwright browser tests (`npm run test:e2e`) and camera QR tests |
| ~4 GB free disk + internet | For initial tool and regional OpenStreetMap download |

Python, Memurai (Redis-compatible cache), OSRM, and k6 do not need to be installed globally; `npm run setup` keeps all downloaded tools inside `.tools/`.

## 2. First-time setup

```sh
npm run setup
```

| Step | What it does |
| --- | --- |
| 1. Programs | Downloads and checksum-verifies tools into `.tools/` (incl. signed Memurai Developer Edition MSI extracted locally) |
| 2. JS packages | Installs exact versions from `package-lock.json` |
| 3. Python packages | Installs exact versions from `ai-ml/uv.lock` |
| 4. Settings | Generates `.env` and `.env.admin` with random local passwords (adds missing keys on upgrade without overwriting values) |
| 5. Maps | Builds the OSRM road network under `.data/maps/coimbatore` from the Coimbatore map kept in the project (`deploy/osrm/coimbatore.osm.pbf`, checksum-verified; DR-32). A city without a kept map needs its regional OSM extract; if that can no longer be downloaded (Geofabrik removes old extracts), a city other than `CITY` is skipped with a message, and the selected city stops the setup |
| 6. Database | Prepares the single-node MongoDB replica set on port `27018` (`bell` and `bell_sim`) |
| 7. Demo data | Generates synthetic demonstration records under `data/demo/` |

Re-running `npm run setup` is safe: completed steps are skipped and existing settings/data are preserved.

## 3. Starting, checking, and stopping all 7 services

```sh
npm start
npm run status
npm stop
```

`start.cmd` and `stop.cmd` perform the same start/stop actions on double-click.

| Service name | Label | Default Port | Address / Role |
| --- | --- | --- | --- |
| `mongo` | MongoDB | `27018` | Internal replica set (`bell` live, `bell_sim` simulation) |
| `redis` | Redis (Memurai) | `6379` | Optional local/demo 15 s cache (Developer Edition: 10-day limit, no production use) |
| `osrm` | OSRM (Coimbatore) | `5001` | Internal routing for `.data/maps/coimbatore` (`CITY=coimbatore` default) |
| `osrm-chennai` | OSRM (Chennai) | `5002` | Automatically started when `.data/maps/chennai/build.json` exists |
| `ai` | AI service | `8000` | Internal FastAPI service (OR-Tools optimiser + ETA endpoint) |
| `backend` | Backend | `4100` | `http://127.0.0.1:4100/api/v1/docs/` (Swagger gated to `settings.manage`) |
| `frontend` | Frontend | `5273` | `http://127.0.0.1:5273` (proxies `/api` and `/socket.io` to backend) |

`scripts/lib/service-list.mjs` automatically builds and injects `OSRM_CITY_URLS` (mapping `coimbatore` → `:5001`, `chennai` → `:5002`) into the backend process — no manual `.env` change is required for dual-OSRM routing.

To manage a single service:

```sh
node scripts/services.mjs restart backend
node scripts/services.mjs status
```

Valid service names: `mongo`, `redis`, `osrm`, `osrm-chennai`, `ai`, `backend`, `frontend`.

### Keeping the services running during a demo (development computer)

```sh
npm run watch                              # all started services; Ctrl+C ends the watch, not the services
node scripts/services.mjs watch backend frontend
```

The watch checks every 30 seconds. A service that has stopped, or that has not answered for 2 minutes, is
restarted, at most 3 times an hour each; after that it is left stopped and the journal says why. Every change is
written to the services journal (`services.log` in the logs folder) with the last lines of that service's log. It runs only while its
window is open: it is not a Windows service and changes no system setting.

When `npm start` finds services that ended without `npm stop`, it notes this in the journal, with the Windows
shutdown, sleep and unexpected-restart events of that period (read only), and starts them again. This is how the stop
of 25 December 2026 was explained (F-46): Windows logged a power off started from the desktop at 01:21, then sleep;
it was not a Bell fault.

The local MongoDB no longer writes a line for every connection opened and closed (`systemLog.quiet`), which made its
log grow by about 60 MB an hour under load.

## 4. Seeding and logging in

```sh
npm run seed
```

- **Simulated data (demo):** open <http://127.0.0.1:5273>, check **Use simulated data (for demonstrations)**, and sign in using the accounts in the local gitignored `docs/demo-credentials.md` (shared password in `.env.demo`).
- **Real data (live):** run `npm run create-admin -- --email you@school.example --name "Your Name"` and open the one-time activation link printed by the script.

## 5. Multi-city operation (Coimbatore & Chennai)

- **Default city:** `CITY=coimbatore` in `.env`.
- **Admin switching:** Super Admin, Transport Admin, and Transport Staff switch between **Coimbatore** and **Chennai** directly from the **City** selector in the top header (`X-Bell-City` header). Backend services automatically filter records, Socket.IO fleet rooms, weather, traffic, and OSRM routing by the selected city.
- **Non-admin isolation:** Drivers, Parents, and Students ignore `X-Bell-City` and stay locked to their own assigned records.
- **Adding another city:** add its bounds, centre, `timeZone`, map source, and verified `trafficPoints` to `config/cities.json`, run `npm run setup`, `npm run demo-data`, `npm restart`, and `npm run seed`.

## 6. Optional environment settings (`.env`)

| Key | Purpose |
| --- | --- |
| `CITY` | Default city key (`coimbatore`) |
| `REDIS_ENABLED` | `true` to use Memurai/Redis cache; `false` reads directly from MongoDB |
| `WEATHER_ENABLED` | `true` to fetch Open-Meteo weather (no key needed) |
| `GEOCODING_ENABLED` | `true` to enable Nominatim place search (1 req/s, cached 24 h) |
| `TOMTOM_API_KEY` | Optional free TomTom API key for live traffic cards (Coimbatore & Chennai; display-only) |
| `OSRM_CITY_URLS` | Optional JSON override (synthesised automatically by `npm start`) |
| `MONGODB_TARGET` | `local` (default) or `atlas` (requires `MONGODB_ATLAS_URI`; see [16](16-atlas-and-public-apis.md)) |

## 7. Production PWA build & offline test

```sh
npm run build -w frontend
npx --workspace frontend vite preview --port 4180
```

Open <http://localhost:4180> in Chrome/Edge to install the PWA and test offline reload (see [17 PWA and offline](17-pwa-and-offline.md)).

## 8. Backup & restore verification

```sh
npm run backup           # creates .data/backups/<timestamp>/{bell,bell_sim}.archive.gz
npm run restore-check    # restores into scratch DBs, verifies counts, ID hashes, indexes, then drops scratch DBs
```

## 9. Troubleshooting

| Message | Resolution |
| --- | --- |
| `Port … is in use by …` | Stop the other program using that port, or change the port in `.env` (Bell never kills unrelated processes) |
| `… map is not built` | Run `npm run setup` |
| `Checksum mismatch` | Re-run setup; never bypass checksum verification |
| `mongod.exe was not found` | Set `MONGOD_PATH` in the current shell to the full path of `mongod.exe` |
| `This request belongs to another application` | Ensure the frontend origin is in `CORS_ORIGINS` |
| Service `was not ready` | Inspect `.data/logs/<service>.log` |
| Memurai stopped after 10 days | Developer Edition licence limit; restart locally for demos, use official Redis on Linux in production |

## 10. Other platforms

Application code (Node.js, Svelte, Python, pytest, Vitest) runs on Linux as well (see `.github/workflows/ci.yml`). The Windows setup/service scripts target Windows 10/11 only; Linux production deployment guidance is in [18 Deployment plan](18-deployment-plan.md).
