# 20 External public APIs for demonstration data

How Bell replaces hardcoded synthetic names, vehicle brands and coordinates in demonstration datasets with
data imported from vetted `public-apis` sources, cached in MongoDB (`bell_sim.externalDataCache`) and
previewed before any existing demonstration data is replaced.

## 1. Audit of locally generated dummy data

| Entity / Module | Current local source | What is synthetic / hardcoded today | Can use external API? |
| --- | --- | --- | --- |
| **Schools** (`School`) | `config/cities.json`, `scripts/seed-demo.mjs` | Fictional `Neem Grove Demo School` / `Coral Bay Demo School`, `1 School Road`, `+91 00000 00000`, `office@<city>.example.com` | **Partial (Hybrid)**: real Coimbatore school name, location & address from **OpenStreetMap**; bell timings, holidays, classes, sections & synthetic contacts remain local |
| **Bus Stops** (`Stop`) | `scripts/generate-demo-data.mjs` | 160 points offset from `.data/maps/<city>/places.json` + OSRM snapping; empty `address` field | **Yes (Hybrid)**: real Coimbatore bus stops & addresses from **OpenStreetMap (Overpass / Nominatim)** snapped to roads via local **OSRM** |
| **Students** (`Student`) | `scripts/generate-demo-data.mjs` | 1,000 names from 64 hardcoded first names + single-letter initials; random class, section, stop & assistance | **Partial (Hybrid)**: synthetic Indian names from **FakerAPI v2** (`_locale=en_IN`) / **DummyJSON**; admission codes, class/section, stop links & assistance remain local |
| **Parents** (`Parent`, `User`) | `scripts/generate-demo-data.mjs`, `scripts/seed-demo.mjs` | ~1,328 names from same 64-name list + initials, `+91 00000 xxxxx`, `parent<N>@<city>.example.com` | **Partial (Hybrid)**: synthetic names from **FakerAPI v2** / **DummyJSON**; `@<city>.example.com` emails, invalid `+91 00000` phones, child links & notification preferences remain local |
| **Drivers** (`Driver`, `User`) | `scripts/generate-demo-data.mjs`, `scripts/seed-demo.mjs` | 24 + 4 drivers from same 64-name list, `DEMO-LICENCE-xx`, random expiries | **Partial (Hybrid)**: adult profiles (`age >= 23`) from **DummyJSON** / **FakerAPI v2**; synthetic emails/phones, licence numbers, expiry test cases & availability remain local |
| **Buses** (`Bus`) | `scripts/generate-demo-data.mjs`, `scripts/seed-demo.mjs` | 20 buses with `Demo Motors`, `City 50` / `Metro 60` / `School 40`, `TN-00-DEMO-xx` | **Partial (Hybrid)**: real bus manufacturers & models from **NHTSA vPIC API**; synthetic `TN-00` plates, capacities, `kmPerUnit`, driver assignment & compliance expiry dates remain local |
| **Staff & RBAC** (`Role`, `Staff`, `User`) | `backend/src/config/permissions.js`, `scripts/seed-demo.mjs` | Fixed 8 staff names (`Asha N`, `Bhuvan R`, ...), `superadmin1@example.com`, `admin1@example.com`, `staff1..6@example.com` | **No (Must stay local)**: roles, permission grants and demo login credentials belong strictly to security & test fixtures |
| **Routes & Versions** (`Route`, `RouteVersion`) | `scripts/lib/demo-routes.mjs`, `demo-seats.mjs` | Computed from stops + buses via OSRM | **No (Must stay local)**: road legs, geometry, durations and conflict-free periods depend on local OSRM & bus capacities |
| **Seats & Waiting List** (`SeatAllocation`, `Waiting`) | `scripts/lib/demo-seats.mjs` | Allocated up to bus capacity with intentional overfull/break/ending test cases | **No (Must stay local)**: enforces seat-capacity invariants and waiting-list order |
| **Maintenance** (`Maintenance`) | `scripts/seed-demo.mjs` | 7 workshop records relative to today | **No (Must stay local)**: tied to relative dates and unique `in_progress` workshop lock |
| **Trips, GPS, Attendance, Concerns, Notifications, Audit, Simulator, AI/ML** | `scripts/lib/demo-trips.mjs`, `backend/src/simulation/`, `ai-ml/` | Operational telemetry, historical trips, parent concerns, ETA models | **No (Must stay local)**: live/temporal operational records and deterministic ML evaluation |

## 2. Selected `public-apis` sources

All selected APIs are free, require no paid keys, and do not transmit any real user PII:

| Source | `public-apis` Category | Endpoint(s) | Purpose |
| --- | --- | --- | --- |
| **FakerAPI v2** | Test Data | `GET https://fakerapi.it/api/v2/persons?_quantity=1000&_seed=20261216&_locale=en_IN` | Synthetic Indian-locale person profiles (students & parents), reproducible via `_seed` |
| **DummyJSON** | Test Data | `GET https://dummyjson.com/users?limit=0` | Structured synthetic user profiles with `age` for adult driver filtering |
| **NHTSA vPIC** | Vehicle / Transportation | `GET https://vpic.nhtsa.dot.gov/api/vehicles/GetMakesForVehicleType/bus?format=json` and `GetModelsForMakeIdYear/makeId/{id}/vehicleType/bus?format=json` | Real bus manufacturers (`MERCEDES-BENZ`, `VOLVO`, `BLUE BIRD`, `IC BUS`, `THOMAS BUILT`, `NEW FLYER`, `GILLIG`, `BYD`) & bus models |
| **OpenStreetMap (Overpass / Nominatim)** | Geocoding / Maps | `POST https://overpass-api.de/api/interpreter` (with `GET https://nominatim.openstreetmap.org/search` fallback) + local OSRM | Real Coimbatore schools (`amenity=school`) & bus stops (`highway=bus_stop`), street addresses and coordinates |

Existing live integrations in the backend — Open-Meteo (`weatherService.js`), Nominatim (`geocodingService.js`) and TomTom (`trafficService.js`) — remain unchanged.

## 3. Caching in MongoDB & Preview-First Workflow

- External API payloads are fetched only by `scripts/import-external-demo.mjs` and cached in **`bell_sim.externalDataCache`** (simulation database only, 30-day TTL index, `synthetic: true`), never on application page loads and never in the `live` database.
- Running `npm run preview-external-demo` performs a **dry-run preview**:
  1. Reads cached external API data from `bell_sim.externalDataCache` (or fetches & caches on first run / `--refresh`).
  2. Adapts records via `scripts/lib/external-adapters.mjs`, preserving `example.com` emails, `+91 00000 ...` synthetic phones, `TN-00-...` synthetic plates, `synthetic: true` flags, and synthetic provenance `notes`.
  3. Validates every document against Bell's Mongoose schemas and relational invariants (`Student ↔ Parent`, `Student → Stop`, `Bus → Driver`, `School` references).
  4. Writes staged JSON to `data/demo/<city>/preview/` (gitignored) and a comparison report to `docs/test-results/external-demo-preview.md`.
- Existing demonstration records are replaced **only** when explicitly confirmed with `node scripts/import-external-demo.mjs --apply --confirm <city>`.
