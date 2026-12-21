# Installation guide

## 1. What you need

| Requirement | Notes |
|---|---|
| Windows 10 or 11, 64-bit | The downloaded programs are Windows versions |
| Node.js 24.2 or later | Built and tested with 26.13.1 |
| MongoDB 8 or later, installed | Only its program file is used. Built and tested with 9.0.8 |
| Google Chrome | For the browser tests only |
| 4 GB of free disk space and an internet connection | For setup |

You do not need to install Python, Redis, OSRM or k6. Setup downloads them into the project folder; Redis is the signed Memurai Developer Edition MSI, unpacked into `.tools/redis/` without a system install.

## 2. First-time setup

In the project folder, run:

```sh
npm run setup
```

| Step | What it does |
|---|---|
| 1 Programs | Downloads the tools into `.tools/` and checks each one |
| 2 JavaScript packages | Installs the exact versions in `package-lock.json` |
| 3 Python packages | Installs the exact versions in `ai-ml/uv.lock` |
| 4 Settings | Creates `.env` and `.env.admin` with new random passwords |
| 5 Maps | Downloads the regional map (562 MB) and builds the road network for each city |
| 6 Database | Prepares the project's own MongoDB and its logins |
| 7 Demonstration data | Creates the synthetic school, students, parents, drivers and buses |

The map download takes most of the time. Setup can be run again at any point: it skips what is already done and never changes existing settings or data. Settings that a newer version needs are added to `.env`.

## 3. Start and stop

```sh
npm start
npm run status
npm stop
```

`start.cmd` and `stop.cmd` do the same with a double-click. Services keep running after the window is closed, until you stop them.

| Service | Address |
|---|---|
| Web application | <http://127.0.0.1:5273> |
| API documentation | <http://127.0.0.1:4100/api/v1/docs/> |
| Python AI service | 127.0.0.1:8000 (internal) |
| Road routing | 127.0.0.1:5001 (internal) |
| MongoDB | 127.0.0.1:27018 (internal) |
| Redis | 127.0.0.1:6379 (internal). Local/demo cache using signed Memurai Developer Edition 8.2.3, enabled with `REDIS_ENABLED=true`; its licence stops it after 10 days and forbids production use, see the [tool review](07-tool-review.md#redis-review) |

To start or stop one service, name it: `node scripts/services.mjs restart backend`. The names are `mongo`, `redis`, `osrm`, `ai`, `backend` and `frontend`.

### First login

- **To try it out:** run `npm run seed`, choose "Use simulated data" on the login page and log in as `admin1@example.com` with the password from `.env.demo`.
- **For real data:** run `npm run create-admin -- --email you@school.example --name "Your Name"` and open the link it prints.

More accounts are listed in [09, section 8](09-authentication.md#8-accounts-for-trying-it-out).

## 4. Changing the city

1. Set `CITY` in `.env` to a name from `config/cities.json`, for example `CITY=chennai`.
2. Run `npm run demo-data` if this city has no demonstration data yet (road routing must run for the chosen city).
3. Run `npm restart` and `npm run seed`.

To add a city, add an entry to `config/cities.json` with its centre, service area, time zone and map source. Then run `npm run setup`, select the city, restart, and run `npm run demo-data` and `npm run seed`.

### Demonstration routes in an older installation

After updating from Phase 3, run `npm run demo-data` and `npm run seed` once for each city. This adds routes and seats to a school that has no routes. Existing records stay as they are.

After updating from Phase 4, run `npm run seed` once for each city. It adds the trips of the last two school days, with recorded GPS, and one trip of today whose driver never completed it. A school that already has trips of earlier days gets nothing. To see buses move, run `npm run gps-sender -- --buses 3 --minutes 15` while the office opens Live Tracking.

After updating from Phase 5, run `npm run seed` once for each city. It adds the account `family1@<city>.example.com`, which shows every situation of the parent portal.

After updating from Phase 6, nothing needs to be run. `npm run dataset` writes the default training dataset when it is needed.

## 5. Your other programs

- Nothing is installed outside the project folder. No services, registry entries or environment variables are added.
- The MongoDB service on port 27017 is never contacted. The project refuses to start if its settings point to that port.
- If another program uses one of the ports, nothing starts and a message names the program.
- If another program uses one of the ports, the start stops with a message. The other program is left alone.
- Before stopping anything, the scripts check that it is the same process they started.

To remove everything, run `npm stop` and delete the project folder. npm and Node.js may keep small log files of their own in your user folder.

## 6. Problems

| Message | What to do |
|---|---|
| "Port … is in use by …" | Close that program, or change the port in `.env`. If you change the port of a service, also change its address there |
| "… map is not built" | Run `npm run setup` |
| "Checksum mismatch" | Run setup again. If it repeats, do not bypass the check: the file at the source has changed |
| "Download failed (404)" for the map | Geofabrik removes dated files after a while. Choose a newer date on their site and update `url` and `checksum` in `config/cities.json` |
| "mongod.exe was not found" | Set the `MONGOD_PATH` environment variable for that window to the full path of the program |
| "the live database is not prepared" (production only) | Make a backup, run `npm run prepare-database` to see what is missing, then add `-- --apply` |
| "This request belongs to another application" | The backend was called from a web page that is not in `CORS_ORIGINS`, or under an unknown host name |
| A service "was not ready" | Read its log in `.data/logs/` |

## 7. Other systems

The application code also runs on Linux, where the automated checks in `.github/workflows/ci.yml` are meant to run. The setup and start scripts are for Windows only. Deployment is covered in Phase 15.
