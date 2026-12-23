# 16 MongoDB Atlas and public services

How the platform connects to MongoDB Atlas, keeps the local MongoDB as a fallback, and uses three public services: Open-Meteo (weather), Nominatim (place search) and TomTom (traffic). Everything here was checked against the providers' own documentation on 21 December 2026.

## 1. MongoDB Atlas

### Where to put the connection string

In the project's `.env` file (never committed; Git ignores it):

```ini
MONGODB_TARGET=atlas
MONGODB_ATLAS_URI=mongodb+srv://<db_username>:<db_password>@bell.vjnyjwy.mongodb.net/?retryWrites=true&w=majority&appName=bell
```

1. Use the **existing** cluster: in Atlas open project **bell** → cluster **bell** → **Connect** → **Drivers** → Node.js, and copy the string. Do not create another cluster.
2. In Atlas → **Database Access**, create or confirm a database user with read/write access to `bell`, `bell_sim` and the scratch database `bell_connection_check` (for example the built-in `readWrite` role on those databases, or `readWriteAnyDatabase`). The checks create a scratch collection, run a transaction and a change stream, and create collections/indexes during the transfer.
3. In Atlas → **Network Access**, add this computer's current public IP address to the IP Access List (Atlas shows it as **My Current IP Address**). A changing or unknown IP will cause the connection to time out.
4. Replace `<db_username>` and `<db_password>` with that user's login. If the password contains `@ : / ? # [ ]` or `%`, write it percent-encoded (for example `@` as `%40`).
5. Leave the database name out of the string: the platform adds it from `MONGODB_DB_LIVE` (`bell`) and `MONGODB_DB_SIMULATION` (`bell_sim`). The same names are used on Atlas, so real and simulated data stay apart as before.
6. Keep `MONGODB_TARGET=local` while checking. Run `npm run check-atlas`, then the transfer dry run; after the copy is approved and done, set `MONGODB_TARGET=atlas` and run `npm restart`. The scripts never print the password or connection string.

`MONGODB_URI` stays the local database. To go back to it, set `MONGODB_TARGET=local` and run `npm restart`. Nothing else changes.

### What changes with `MONGODB_TARGET=atlas`

| Part | Behaviour |
|---|---|
| `npm start` / `npm stop` | The local MongoDB is not started or stopped; the other services are unchanged |
| Backend | Connects to Atlas with TLS (`mongodb+srv` turns it on; a string with `tls=false` is refused). It creates missing collections and indexes, as it does locally in development; it copies no data |
| Automated tests (`npm test`, `npm run test:gps-load`) | Always use the **local** test databases `bell_test` and `bell_test_sim`, whatever the target. They refuse any other database name. The local MongoDB must be running: `node scripts/services.mjs start mongo` |
| Browser tests (`npm run test:e2e`) | Write E2E records into the simulated data of the running platform, so they refuse to run on Atlas unless `E2E_ON_ATLAS=true` is set for that run |
| Logs and error messages | Never contain the connection string: settings errors name the setting only, and the check prints only the host name |

### Checks (`npm run check-atlas`)

Reads only `bell` and `bell_sim`. It writes only into the scratch database `bell_connection_check`, and removes its one collection there at the end.

- the connection, TLS, the replica set and the server version;
- a multi-document transaction that commits, and one that is rolled back (seat allocation and approvals depend on transactions);
- a change stream (live tracking depends on it);
- the size of `bell` and `bell_sim` on Atlas, and of the local data against the Free tier.

**Migrated (23 December 2026, later the same day):** `bell` and `bell_sim` were copied to Atlas with your approval, verified (counts, IDs, indexes, relations, full contents) and the app runs with `MONGODB_TARGET=atlas`; see the [final report](final-report.md#atlas-migration-record-23-december-2026-approved). If this computer's public IP changes, Atlas refuses it again until the new IP is added in Network Access. **Earlier the same day:** the connection string is now in `.env`, but the check fails: Atlas ends the TLS handshake on all three nodes (alert 80) before any credentials are sent, which is how Atlas refuses an IP address that is not on the IP Access List. Add this computer's current IP in Network Access and run the check again. Plan, inventory, backup and rehearsal: [Atlas migration plan, 23 December](test-results/atlas-migration-plan-2026-12-23.md). **Earlier status (21 December):** not run; credentials had not been put in `.env`. Transactions and change streams on the cluster are therefore unconfirmed: the Atlas limits page lists neither as unsupported, but does not state support either. On 21 December 2026 the cluster SRV record resolved to three shards and TCP port 27017 answered on all three from this computer; this checks only the network path, not the database user or IP allowlist. Local preflight analysis is recorded in [Atlas migration preflight](test-results/atlas-preflight.md). The deployment architecture and production checklist are in [18 Deployment plan](18-deployment-plan.md).

### Capacity

| | Size (data + indexes, uncompressed) |
|---|---|
| Local `bell` (real data) | 0.92 MB |
| Local `bell_sim` (simulated data) | 68.14 MB |
| Both | **69.06 MB** |
| Atlas Free tier limit | 512 MB (data plus indexes, uncompressed BSON) |

The current data fits with room to spare. Growth comes mainly from GPS history and ETA predictions. Twenty buses running two one-hour trips a day add roughly 14,400 GPS records a day. With the 90-day retention that comes to about a million records, likely several hundred MB with indexes. The Free tier would not hold a full 90 days of real operation: use a paid tier for that, or shorten `gpsRetentionDays` in Settings.

Other Free tier limits that matter here: 100 operations per second, 500 connections, no server-side JavaScript (the platform uses none), 100 databases and 500 collections. The platform uses 2 databases with 33 collections each (32 model collections plus the leftover empty `notificationOutbox`). The Phase 14 load test (20 buses, 200 parents) needs well under 100 operations per second.

### Moving the demonstration data (needs your approval)

`node scripts/transfer-to-atlas.mjs` shows the plan and changes nothing. The copy itself runs only with

```sh
node scripts/transfer-to-atlas.mjs --apply --confirm bell,bell_sim
```

and only into databases that are empty on Atlas: nothing on Atlas is overwritten or deleted, and the local data is only read.

- Collections, validators and indexes are created first. Then every record is copied with its own `_id`, in batches paced for the Free tier. Empty collections that are not models (the leftover `notificationOutbox`) are created too, so the final comparison matches.
- Login sessions and login counters are not copied, so everyone logs in again.
- Afterwards, for every collection, the count and a hash of the sorted `_id`s are compared on both sides. So is the number of broken references for 21 relations (seat → student, trip → route, GPS → trip, and others). Any difference is reported.

The local preflight (21 December 2026) recorded 33 collections and 140 indexes in each database: `bell` has 210 documents (0.92 MB) and `bell_sim` has 104,094 documents (68.14 MB). The transfer will copy 210 and 92,048 documents (skipping 11,952 sessions and 94 rate limits), with no unique-index conflicts. Existing orphan references in `bell_sim` (28 `trips.driverId`, 6 `attendance.tripId`, 6 `attendance.studentId`, 27 `notifications.userId`) are preserved and checked to match. A rehearsal of the script against a temporary empty local MongoDB copied everything and matched all counts, ID hashes and relations; the temporary server was removed. The real Atlas dry run and check have not run because `MONGODB_ATLAS_URI` is empty in `.env`. Details: [Atlas migration preflight](test-results/atlas-preflight.md).

Recommended order:

1. Approve and run the clean-up of test records ([dry run](test-results/test-records-dry-run.md)), so they are not copied.
2. Put the credentials in `.env` and run `npm run check-atlas`.
3. Run the plan, then the copy.
4. Set `MONGODB_TARGET=atlas` and `npm restart`.
5. Run the demonstration.

The local databases stay as they are, as the fallback.

## 2. Public services

From the [public-apis](https://github.com/public-apis/public-apis) list, only services that improve the platform and cost nothing were chosen.

| Service | Used for | Key | Limits | Licence and attribution | Decision |
|---|---|---|---|---|---|
| Open-Meteo | Weather on the dashboard; historical weather for ML | None (non-commercial) | Under 10,000 calls a day, 5,000 an hour, 600 a minute | CC BY 4.0; "Weather data by Open-Meteo.com" with a link wherever shown | **Built**. Commercial use needs a paid Open-Meteo plan |
| Nominatim (OpenStreetMap) | Place search and addresses for pickup and drop-off locations | None | At most 1 request a second; own User-Agent; results cached; **no search-as-you-type** | ODbL; "© OpenStreetMap contributors" | **Built** |
| TomTom Traffic Flow | Traffic on the main roads | Free key, no card | 20,000 Flow Segment requests a month (free) | TomTom terms (not readable online at the time of checking: read them before storing data or training on it) | **Built, off until a key is set** |
| OpenStreetMap | Map tiles, road data for OSRM | – | – | ODbL | Already in use |
| RandomUser | Fake profiles | None | – | Its photos are of real people (from UI Faces) | **Not used**: real faces of real people do not belong in a children's transport demo |
| FakerAPI | Fake data | None | 1,000 rows a call | – | **Not used**: the existing synthetic data (1,000 students, 1,328 parents, 160 locations, 20 buses, 24 drivers) is generated locally and reproducibly from a seed, and is enough |
| Mockaroo | Fake datasets | Key | Free: 1,000 rows a file, 200 API calls a day | – | **Not used**, for the same reason |

No service receives anything about a person: weather and traffic get fixed points in the city, and place search gets only the text a staff member types. Text that looks like an e-mail address or a phone number is refused before it leaves the server.

### Weather (Open-Meteo)

- `GET /api/v1/weather` (permission `system.read`): current temperature, rain and condition for the city centre, and the next 6 hours.
- The answer is kept for 15 minutes, Open-Meteo's own update interval, in memory and also in the Redis cache when Redis is enabled. Many screens at once make one request.
- If Open-Meteo does not answer, the last reading is shown marked as old, or "not available". It waits 2 minutes before asking again. Nothing else in the platform waits for the weather.
- On the dashboard: the "Weather in Coimbatore" card, with source, licence, observation time and update time.
- Switch off with `WEATHER_ENABLED=false`. The automated tests always switch it off and never call the internet.
- Historical weather for ML: Open-Meteo's archive API (`archive-api.open-meteo.com/v1/archive`, back to 1940, with 2 to 5 days of delay). It is not used yet, because the simulated trips have their own simulated weather (section 3).

### Place search (Nominatim)

- On "Add location" and "Edit location": "Find a public place" searches only when a person presses Search, within the city's service area (`countrycodes=in`, bounded viewbox). "Use this place" sets the position on the map and fills in the name and address if they are empty. "Address of the chosen position" looks up the address of the marker.
- `GET /api/v1/places/search?q=` and `GET /api/v1/places/reverse?latitude=&longitude=` (permission `students.manage`).
- One request at a time for the whole platform, at least 1.1 s apart. Answers are kept for a day, so the same search is never sent twice. Existing, manually placed locations are not changed.
- Switch off with `GEOCODING_ENABLED=false`.

### Traffic (TomTom)

- Coverage: TomTom's market coverage page lists India with Traffic Flow and Traffic Incidents.
- `GET /api/v1/traffic` (permission `system.read`) gives the speed against an empty road on five main roads: Avinashi, Trichy, Mettupalayam, Pollachi and Sathyamangalam Road. Their positions come from OpenStreetMap and are stored in `config/cities.json`.
- At most one request per road every 10 minutes, and only when someone looks. GPS positions never cause a request.
- Without `TOMTOM_API_KEY` the dashboard card explains how to get a free key. The key never appears in logs.
- To switch it on: create a free account at <https://developer.tomtom.com/> (no card), create or copy an API key with the Traffic API, put it in `.env` as `TOMTOM_API_KEY=…`, then `npm restart`.
- **Not done:** traffic in the arrival-time model. TomTom gives the present only, with no history for the simulated days, and the simulator's traffic level is an internal value that no live source matches. A fair evaluation needs recorded traffic alongside real observed journeys. OSRM stays the source of road geometry and distance.

## 3. Weather in the arrival-time model (experiment)

Registered in [`ai-ml/evaluation/eta-method-weather.json`](../ai-ml/evaluation/eta-method-weather.json) and committed before any training. It used the same rows, split and settings as `eta-lgbm 1.0.0`, plus one feature, `rain_level` (0 clear, 1 rain, 2 heavy rain). The test days were used once.

| On the held-out test days (111 trips) | Baseline | eta-lgbm 1.0.0 | eta-lgbm-weather 1.0.0 |
|---|---:|---:|---:|
| MAE, trips weighted equally | 81.6 s | 79.0 s | **56.9 s** |
| RMSE | 126.6 s | 133.3 s | **95.1 s** |
| Bias (estimate later than actual) | 82.8 s | 67.1 s | 34.5 s |
| MAE, over 15 minutes remaining | 122.0 s | 127.9 s | **87.6 s** |

- **Criterion (lower MAE than eta-lgbm 1.0.0): met**, 28.0% lower. Against the baseline, the 95% range of the gain over resampled test days is 13.8 to 31.3 s. That is above zero, unlike eta-lgbm 1.0.0.
- **How to read it.** The training days had 10 clear, 3 rain and 1 heavy-rain day; the validation and test days were all clear. So the test shows the model no longer expects clear days to be as slow as rainy ones (bias down from 67 to 35 s). It does **not** show how well it predicts rainy days.
- **It is a simulated effect.** The simulator itself slows buses in rain (to 0.88 of the speed, and 0.72 in heavy rain). The result shows that the model can use a weather effect when one exists. It says nothing about how much real rain slows real buses in Coimbatore. That needs real observed journeys, and there are none.
- **Not in live use.** Live use needs the current Open-Meteo reading passed to the AI service, with the mapping registered in the method file, and that is not built yet. `eta-lgbm 1.0.0` and the baseline are unchanged.
- **Files.** The result is in `ai-ml/evaluation/results/eta-weather/eta-lgbm-weather-1.0.0.json`. The model file is in `ai-ml/artifacts/eta-lgbm-weather-1.0.0/` (not in Git, like the 1.0.0 model).
