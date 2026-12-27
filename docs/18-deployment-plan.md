# 18 Deployment plan (prepared 21 December 2026, updated 23 December 2026)

This is a plan only. Nothing has been deployed, no cloud resources have been created, and no credentials are stored in this document. The demonstration city is **Coimbatore only**. MongoDB Atlas remains the database target; the local MongoDB stays as the rollback copy.

## 1. Current state

| Part | State |
|---|---|
| Frontend | Svelte 5 single-page app built by Vite (`npm run build -w frontend`), hash routing, calls `/api/v1` and `/socket.io` on the same origin |
| Backend | Node.js 24.2+ (CI uses Node 26), Express, Socket.IO, background workers; one process is enough for this scale |
| AI service | Python 3.13, FastAPI/uvicorn, OR-Tools + LightGBM; internal key only; no database access |
| OSRM | Self-hosted `osrm-routed` MLD map for Coimbatore (about 74 MB of built map files; built from a pinned OpenStreetMap extract). Since 23 December the backend can also route a second city through `OSRM_CITY_URLS` (locally Chennai on port 5002). For a Coimbatore-only deployment, run only the Coimbatore OSRM and leave `OSRM_CITY_URLS` unset |
| Redis | Optional 15 s cache. Local Windows uses Memurai Developer Edition 8.2.3, which is **not licensed for production** and stops after 10 days |
| MongoDB | Existing Atlas cluster is the intended target. On 23 December the connection string is in `.env` (`MONGODB_TARGET=local` still), but Atlas refuses this computer at the TLS handshake on all three nodes, which means its current public IP is not on the Atlas IP Access List. Local MongoDB is the rollback |
| Deployment files | No Dockerfiles or Compose file exist yet; the Windows `npm start` scripts are for local development only |
| Untracked runtime data | `ai-ml/artifacts/` (ETA model files) and `ai-ml/datasets/` are ignored by Git and must be copied to a server separately; `ai-ml/artifacts/eta-lgbm-1.0.0` is needed for the registered model and the registered dataset is needed for ETA-5 retraining |

## 2. Hosting options reviewed

| Option | Fit | Cost and trade-offs |
|---|---|---|
| **Single Linux VPS (recommended)** with Caddy, Node, Python AI, OSRM, official Redis 8, and the existing Atlas cluster | Best fit: same-origin frontend/API/WebSockets, long-running backend workers, local OSRM map, AI memory available, simple private networking | Roughly USD 6-15 per month for 2 vCPU / 4 GB RAM (verify current provider pricing); one machine to secure, patch and back up. 2 GB may work for a small demo but is tight during OR-Tools runs |
| Separate PaaS services (Render, Railway, Fly.io and similar) plus managed Redis and a static host | Workable for the Node backend, but multiple services, cross-service networking and limits on long-running workers/WebSockets/OSRM map storage make it more complex | Usually higher total cost; frontend on a separate domain needs proxy rewrites because the app uses relative `/api` and `/socket.io` paths |
| Static host/CDN only (Cloudflare Pages, Netlify, Vercel) for the frontend | Good for static delivery, not sufficient alone | Needs a reverse proxy/rewrite to the backend; adds CORS/cookie/WebSocket configuration for little benefit at this scale |
| Managed container/serverless platforms (ECS, App Runner, Azure Container Apps, Cloud Run) | Capable, but overkill for one school demo | More setup and cost; request-scoped runtimes are awkward for Socket.IO and background workers |
| Public OSRM demo server | **Not acceptable** | It would receive children's home/stop locations and has usage limits; OSRM must remain self-hosted |
| Managed Redis (Upstash/Redis Cloud) | Possible alternative to a local Redis container | Adds another account/network dependency; the platform works without Redis, so not required |

### Recommended architecture

```mermaid
flowchart TB
  U[Users' browsers / driver phones] -->|HTTPS 443| C[Caddy: TLS + static frontend + reverse proxy]
  C -->|/api/v1 and /socket.io| B[Node.js backend :4100]
  B -->|TLS mongodb+srv| A[(Existing MongoDB Atlas: bell and bell_sim)]
  B -.->|optional cache| R[(Official Redis 8 :6379)]
  B -->|internal key| P[Python FastAPI AI :8000]
  B -->|internal| O[OSRM Coimbatore :5001]
  B -.->|HTTPS, optional| X[Open-Meteo / Nominatim / TomTom]
```

- **One small Linux VPS** (2 vCPU / 4 GB RAM recommended; Ubuntu LTS or Debian) in a region reasonably close to India and the existing Atlas cluster.
- **Caddy** on ports 80/443 provides automatic HTTPS, serves the built `frontend/dist` files, and proxies `/api` and `/socket.io` (including WebSocket upgrade) to the backend. Keeping the frontend and API on one HTTPS origin avoids CORS/cookie changes and matches the app's relative URLs.
- **Node backend** as a single systemd service (or one container), bound to loopback/private network, never exposed directly to the internet.
- **Python AI service** as a separate internal uvicorn process, one worker, with `AI_INTERNAL_KEY` shared only with the backend.
- **OSRM** as a separate internal process with the built Coimbatore MLD map on persistent disk. Rebuild the map on Linux with OSRM 26.10.0 (or verify compatibility) using the pinned extract; do not commit generated map files to Git.
- **Official Redis 8 on Linux** (container or package) bound to loopback/private network with a password, `maxmemory 128mb`, `allkeys-lru`, persistence disabled. Do **not** use the local Memurai Developer Edition in production. Redis is optional; `REDIS_ENABLED=false` is a valid fallback.
- **Existing MongoDB Atlas cluster**, same database names `bell` and `bell_sim`. Keep the local MongoDB untouched as the rollback.

Approximate running cost: one VPS around USD 6-15 per month plus a domain (about USD 10-15 per year); Atlas Free tier USD 0; Let's Encrypt TLS USD 0. An always-free cloud VM may be possible depending on provider eligibility, but availability and terms are not guaranteed.

## 3. Required environment variables

Production values differ from local development. Never commit `.env` or print secret values.

| Variable | Production/demo value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enables secure cookies and production database preparation rules |
| `LOG_LEVEL` | `info` | Structured logs; avoid `debug` in production |
| `CITY` | `coimbatore` | Only supported demonstration city |
| `BACKEND_HOST` | `127.0.0.1` (Caddy on same host) or container network address | Never publish the backend port publicly |
| `BACKEND_PORT` | `4100` | Internal port |
| `CORS_ORIGINS` | `https://<public-domain>` | Exact HTTPS origin(s), comma-separated; must match the Host/Origin checks |
| `JWT_SECRET` | Random, at least 32 characters | Changing it ends all sessions |
| `ACCESS_TOKEN_MINUTES` | `15` (default) | Optional tuning |
| `SESSION_IDLE_HOURS`, `SESSION_MAX_HOURS` | `12`, `168` (defaults) | Optional tuning |
| `BCRYPT_COST` | `12` or higher | Production refuses values below 12 |
| `RATE_LIMIT_PER_MINUTE` | `600` (default) | Tune for expected users |
| `MONGODB_URI` | Local MongoDB URI (for rollback/tests) | Still required by settings validation; backend uses it only when `MONGODB_TARGET=local` |
| `MONGODB_TARGET` | `atlas` | Keep `local` until checks, dry run, migration and approval are complete |
| `MONGODB_ATLAS_URI` | Atlas connection string with password | Secret; never commit or paste into logs/chat |
| `MONGODB_DB_LIVE` | `bell` | Real data |
| `MONGODB_DB_SIMULATION` | `bell_sim` | Simulated/demo data; must differ from live |
| `SIMULATION_ENABLED` | `false` for real production; `true` for a demo environment | Production defaults to off; simulated login needs `true` |
| `REDIS_ENABLED` | `true` (or `false` to disable cache) | Optional cache |
| `REDIS_URL` | `redis://:<password>@<internal-host>:6379/0` | Required when Redis is enabled; use `rediss://` if TLS is used |
| `AI_SERVICE_URL` | `http://127.0.0.1:8000` or internal container URL | Backend-to-AI only |
| `AI_INTERNAL_KEY` | Random, at least 32 characters | Same value in backend and AI service; secret |
| `OSRM_URL` | `http://127.0.0.1:5001` or internal container URL | Backend-to-OSRM only (the configured `CITY`) |
| `OSRM_CITY_URLS` | Unset for Coimbatore only; otherwise JSON such as `{"chennai":"http://127.0.0.1:5002"}` | Optional extra city routers; a city with no router returns `409 OSRM_CITY_MISMATCH` |
| `WEATHER_ENABLED` | `true` | Optional public service; no key needed |
| `GEOCODING_ENABLED` | `true` | Optional public service; no key needed |
| `TOMTOM_API_KEY` | Optional | Leave unset to keep traffic off |

The AI service itself needs `AI_INTERNAL_KEY` and `LOG_LEVEL`. The frontend is a static build and needs no runtime environment variables when served on the same origin through Caddy.

## 4. Infrastructure and configuration requirements

- **DNS and TLS:** a domain/subdomain pointing to the VPS; ports 80 and 443 open; Caddy obtains and renews certificates. HTTPS is required for the `Secure` refresh cookie, PWA service worker and phone GPS.
- **Reverse proxy details:** preserve the original `Host` header and forward `X-Forwarded-For`/`X-Forwarded-Proto`; enable WebSocket proxying for `/socket.io`. The backend's `ownClientsOnly` check rejects unknown Host/Origin values, so `CORS_ORIGINS` and DNS must match exactly. The backend currently trusts forwarded addresses only from loopback (`trust proxy: loopback`); if a container proxy on a bridge network is used, either keep Caddy/backend on loopback or make trusted proxy addresses configurable before relying on per-client rate limits.
- **Firewall:** only SSH (restricted to admin IPs), HTTP and HTTPS exposed. MongoDB Atlas is reached outbound over TLS; Redis, AI, OSRM and backend ports stay internal.
- **Node.js:** Node 24.2+ (CI uses 26), `npm ci`, build frontend with `npm run build -w frontend`. Keep production dependencies only after the build.
- **Python:** Python 3.13 and `uv`; install from `ai-ml/uv.lock` with `uv sync --frozen --no-group maps` for runtime. Provide the model artifacts under `ai-ml/artifacts/` and, if ETA-5 retraining is wanted, the registered dataset under `ai-ml/datasets/` (both are gitignored and must be deployed as release assets or a persistent volume). Run one uvicorn worker with `--host 127.0.0.1 --port 8000 --no-access-log --no-server-header`.
- **OSRM:** build the Coimbatore map from the pinned extract (`config/cities.json`) on the deployment host, or copy a verified map built with the same OSRM version; run `osrm-routed --algorithm mld --ip 127.0.0.1 --port 5001 --max-table-size 400 map.osrm`. Keep the map directory persistent.
- **Redis:** official Redis 8.x, password-protected, no persistence, 128 MB LRU limit. Not the local Memurai Developer Edition.
- **Atlas:**
  - Use the existing cluster; do not create another one.
  - Database user needs read/write on `bell` and `bell_sim` (plus `bell_connection_check` only while running the preflight check); least privilege is preferred for production.
  - Network Access must allow the VPS public IP (and the admin IP only during setup). The developer machine IP can be removed after migration if no longer needed.
  - Check capacity: current data is about 84 MB (data plus indexes, 23 December) of the 512 MB Free tier. Since the pilot readiness changes, new GPS history is kept 30 days and new audit entries 90 days; `npm run storage-report` shows the projection against the Free tier.
- **Database preparation:** in `NODE_ENV=production`, the backend refuses to start if collections, validators, indexes or standard roles are missing. Run `npm run prepare-database` (dry check) and then `npm run prepare-database -- --apply` against the intended target after a backup. The Atlas transfer script already creates collections/indexes/roles during migration; re-check after code upgrades.
- **Backups and rollback:** `npm run backup` is local-only. With Atlas, use Atlas backup/export or `mongodump` with the Atlas connection string, store backups off the VPS, and test restore. Keep the local `bell` and `bell_sim` databases untouched; rollback is `MONGODB_TARGET=local` and `npm restart` on the local machine (or a local MongoDB accessible from the server).
- **Secrets and logs:** keep `.env` at mode `600` owned by the service user; do not commit it; keep credentials out of process arguments and logs. The application logs redact cookies/authorization and scripts print only the Atlas hostname.

## 5. Deployment sequence (plan only, no action taken)

1. **Atlas preflight (developer machine):** put `MONGODB_ATLAS_URI` in `.env` while keeping `MONGODB_TARGET=local`; run `npm run check-atlas`; run `node scripts/transfer-to-atlas.mjs` dry run. Verify TLS, transactions, change streams, existing Atlas contents, conflicts, indexes and available storage.
2. **Migration approval and copy:** after explicit approval, run `node scripts/transfer-to-atlas.mjs --apply --confirm bell,bell_sim`; verify counts, `_id` hashes, indexes and 21 relations. Keep local data unchanged.
3. **Cloud database verification (local app first):** set `MONGODB_TARGET=atlas`, restart, and verify admin, driver and parent workflows, GPS tracking, route optimisation, ETA, Redis cache and database fallback using Coimbatore simulation data. Confirm local rollback works by switching back to `local`.
4. **Provision server (requires separate approval and credentials):** create the VPS, non-root user, SSH key login, firewall, domain DNS and TLS; install Node 24+, Python 3.13/uv, OSRM 26.10, official Redis 8 and Caddy; create service accounts and directories.
5. **Build and configure:** build the frontend; install backend production dependencies; copy AI artifacts/dataset; build the Coimbatore OSRM map; write production `.env` (secrets generated on the server, not committed); configure systemd/containers and Caddy.
6. **Database and network cutover:** allow the VPS IP in Atlas, run `npm run prepare-database` against Atlas, start services, check `/api/v1/health/ready` and AI `/health`, and repeat the admin/driver/parent, GPS, optimisation, ETA, Redis and fallback checks against the deployed URL.
7. **Operate:** enable monitoring/log rotation, scheduled Atlas backups and restore test; document incident and rollback steps; only then open access to real users.

## 6. Remaining blockers and decisions

- Migration to Atlas is done and verified (23 December, approved). Atlas accepts only allowed IPs: this computer's mobile-network IP changes, so it must be re-added after every change; the server will have a fixed IP.
- Deployment requires approval, a server/domain (or other hosting choice), production secrets, and a decision on real vs demo mode (`SIMULATION_ENABLED`).
- Containerisation files are not present; Docker is not installed locally. Either add/test them in CI or use systemd services on the VPS.
- The local Memurai Developer Edition must be replaced by official Redis 8 on Linux (or Redis disabled) in production.
- ETA-4 remains statistically uncertain on real roads; the registered model is used with baseline fallback. Optional features (TomTom key, email/phone delivery, real-device tests, browser push) stay deferred.

## 7. Mumbai deployment: concrete plan (added 23 December 2026, evening; not provisioned)

**Why Mumbai:** the Atlas cluster is in AWS `ap-south-1` (Mumbai). From this computer each database round trip takes 80–150 ms, and some pages make about 20 sequential calls, which is the cause of the slow Atlas browser runs. A server in or near Mumbai should bring that to a few milliseconds. This is expected, not measured: rerun the browser tests with `E2E_ON_ATLAS=true` on the server before go-live.

### Server options (prices approximate, check before buying)

| Option | Region | Size | Approximate cost |
|---|---|---|---|
| AWS Lightsail | Mumbai (`ap-south-1`, same as Atlas) | 2 vCPU / 4 GB / 80 GB | about USD 24 a month |
| DigitalOcean Droplet | Bangalore (`BLR1`) | 2 vCPU / 4 GB | about USD 24 a month |
| Vultr | Mumbai or Bangalore | 2 vCPU / 4 GB | about USD 20–24 a month |
| Oracle Cloud Always Free (Ampere) | Mumbai | up to 4 OCPU / 24 GB | USD 0, but capacity and eligibility are not guaranteed |

A 2 GB server (about USD 10–12) runs the demo but is tight during route optimisation (OR-Tools) and OSRM together. **Recommendation:** AWS Lightsail Mumbai, 4 GB, because it sits in the same AWS region as Atlas. Total: about USD 24 a month, plus a domain (about USD 10–15 a year). Atlas Free tier and Let's Encrypt certificates cost nothing.

### Additional environment variables since 21 December

| Variable | Value | Notes |
|---|---|---|
| `MONGODB_TARGET` | `atlas` | Uses `MONGODB_ATLAS_URI` (secret, server only) |
| `AUDIT_RETENTION_DAYS` | `365` | 30 to 3,650; MongoDB deletes older audit entries itself |
| `CORS_ORIGINS` | `https://<domain>` | Must be the public HTTPS origin; the API refuses requests from other origins |
| `TRUST_PROXY` | `loopback` (Caddy on the server) | Production needs this or `CLIENT_IP_HEADER`, not both; `true` is refused |
| `CLIENT_IP_HEADER` | `x-real-ip` on Railway | The client address comes only from this header; `X-Forwarded-For` is ignored. Check with `npm run check-client-address` after deploying |
| `MFA_ENCRYPTION_KEY` | 32 random bytes, base64 (secret) | Required in production; encrypts second-factor secrets. Losing it means every second factor must be reset |
| `MFA_REQUIRED_ROLES` | e.g. `transport_admin` | Optional; Super Admin always needs a second factor in production |
| `SESSION_IDLE_HOURS_OFFICE`, `SESSION_MAX_HOURS_OFFICE` | `2`, `12` (defaults) | Shorter sessions for office accounts |
| `SESSION_LIMIT` | `5` (production default) | Oldest session ends when a person opens more |
| `STORAGE_LIMIT_MB` | `512` (Atlas Free tier) | For the 70 % / 85 % storage alerts |
| `BACKUP_ENCRYPTION_KEY` | 32 random bytes, base64 (secret) | On the computer that makes and checks backups only; keep a copy apart from the backups |
| `BACKUP_DIR` | a folder outside the server, or one a cloud drive syncs | Where `npm run backup` writes |

### Services and automatic recovery (systemd)

Each process gets one unit with `Restart=always`, `RestartSec=5`, its own system user, and logs to journald (`journalctl -u bell-backend -f`). Sketch of the backend unit:

```ini
[Unit]
Description=Bell backend
After=network-online.target redis-server.service bell-ai.service bell-osrm.service

[Service]
User=bell
WorkingDirectory=/opt/bell/backend
EnvironmentFile=/opt/bell/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

- `bell-ai`: `uv run python -m uvicorn api.main:app --host 127.0.0.1 --port 8000 --no-access-log` in `/opt/bell/ai-ml`.
- `bell-osrm`: `osrm-routed --algorithm mld --ip 127.0.0.1 --port 5001 --max-table-size 400 /opt/bell/osrm/coimbatore/map.osrm`.
- Redis: the distribution's official `redis-server` (Redis 8), `bind 127.0.0.1`, `requirepass`, `maxmemory 128mb`, `maxmemory-policy allkeys-lru`, `save ""`.
- Caddy (`/etc/caddy/Caddyfile`):

```
<domain> {
  encode zstd gzip
  root * /opt/bell/frontend/dist
  # Same policy as shared/csp.js (a test keeps the two equal). The backend sets its own, stricter one on /api.
  header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org; font-src 'self'; connect-src 'self' https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  header Strict-Transport-Security "max-age=31536000"
  header X-Content-Type-Options "nosniff"
  header Referrer-Policy "no-referrer"
  handle /api/* { reverse_proxy 127.0.0.1:4100 }
  handle /socket.io/* { reverse_proxy 127.0.0.1:4100 }
  handle { try_files {path} /index.html
           file_server }
}
```

### Commands (after approval; run on the server as the admin user)

```bash
# 1. Base system (Ubuntu 24.04 LTS)
sudo apt update && sudo apt -y upgrade
sudo apt -y install git caddy redis-server ufw
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
# Node 24 LTS and uv from their official installers; OSRM 26.10 from its release or build

# 2. Code (from the approved commit; the repository has no remote yet, so copy a git bundle)
sudo useradd --system --create-home --home-dir /opt/bell bell
sudo -u bell git clone /tmp/bell.bundle /opt/bell && cd /opt/bell && sudo -u bell git checkout <approved-commit>
sudo -u bell npm ci && sudo -u bell npm run build -w frontend
cd ai-ml && sudo -u bell uv sync --frozen && cd ..

# 3. Secrets: write /opt/bell/.env on the server (chmod 600, owner bell). Never copy it through Git.

# 4. Atlas: add the server's fixed public IP in Atlas → Network Access, then
sudo -u bell npm run check-atlas
sudo -u bell npm run prepare-database

# 5. Map, services, HTTPS
# scripts/setup-map.mjs calls Windows .exe tools; on Linux run the same three steps by hand:
sudo -u bell osrm-extract -p /usr/share/osrm/profiles/car.lua coimbatore.osm.pbf   # the pinned, clipped extract
sudo -u bell osrm-partition coimbatore.osrm && sudo -u bell osrm-customize coimbatore.osrm
sudo systemctl enable --now redis-server bell-osrm bell-ai bell-backend caddy

# 6. Checks
curl -fsS https://<domain>/api/v1/health/ready
E2E_ON_ATLAS=true npx playwright test --project=desktop   # from a test machine, demo data only
```

### Backups

The Atlas Free tier has no automatic backups. Run `npm run backup` nightly from the server with a systemd timer (or cron), keep 14 days on the server and copy them off the server weekly. Run `npm run restore-check` monthly.

### Rollback

- **Application:** `git checkout <previous-commit>`, `npm ci`, rebuild the frontend, `sudo systemctl restart bell-backend bell-ai`. Keep the previous `frontend/dist` folder for an instant switch.
- **Database:** restore the latest backup into new databases and check it, then switch `MONGODB_DB_LIVE`/`MONGODB_DB_SIMULATION` to them. Never restore over the running databases without approval.
- **Whole server:** DNS back to the demo computer (`MONGODB_TARGET=local` keeps the 23 December local copy available).

### Still to verify on the server

Official Redis 8 on Linux (only Memurai on Windows was tested); OSRM map build on Linux; real Atlas latency from Mumbai; full browser suite against Atlas; HTTPS cookie and WebSocket behaviour behind Caddy.

## 8. Final deployment checklist (23 December 2026)

Each step needs the owner's approval where marked. Nothing here has been bought or deployed.

### Before buying anything

- [x] Atlas reachable from this computer (verified 23 December night; the temporary `0.0.0.0/0` entry must be removed afterwards).
- [x] Super Admin removed "View the audit log" from Transport Admin in the simulated data on Atlas (audited). Live data: do the same after creating the first real Super Admin.
- [x] The ten earlier Atlas browser failures rerun from this computer after the final corrections: **10 of 10 passed**. Rerun the full suite on the Mumbai server.
- [ ] Live data: after the first real Super Admin exists, remove "View the audit log" from Transport Admin on the Roles page (proposal in the final report).
- [ ] Remove the temporary `0.0.0.0/0` entry from Atlas Network Access.
- [ ] Owner approves: hosting provider, server size, domain name, demo or real mode (`SIMULATION_ENABLED`).

### Server (approval: purchase)

- [ ] Ubuntu 24.04 LTS, **2 vCPU / 4 GB RAM / 80 GB SSD**, Mumbai region (AWS Lightsail `ap-south-1` recommended, same region as Atlas). About **USD 24 a month**; 2 GB (about USD 10–12) only for a short demo.
- [ ] Fixed public IP; SSH key login only, no password login; firewall allows 22 (admin IPs), 80 and 443 only.
- [ ] Automatic security updates (`unattended-upgrades`).

### Domain and HTTPS

- [ ] Domain bought (about USD 10–15 a year) or a subdomain of an existing one.
- [ ] DNS `A` record → server IP (and `AAAA` if IPv6 is used); wait until it resolves.
- [ ] Caddy obtains the Let's Encrypt certificate automatically; HTTP redirects to HTTPS.
- [ ] `CORS_ORIGINS=https://<domain>`; `NODE_ENV=production` (secure cookies).

### Database (MongoDB Atlas, existing cluster)

- [ ] Server IP added in Atlas → Network Access; this computer's IP removed when no longer needed.
- [ ] Atlas user limited to `bell`, `bell_sim` (and test databases only if tests run from the server).
- [ ] `MONGODB_TARGET=atlas`, `MONGODB_ATLAS_URI` only in the server's `.env` (mode 600).
- [ ] Free tier 512 MB: today about 84 MB; watch storage; plan a paid tier (M10, about USD 57 a month) before real GPS history accumulates.

### Services

- [ ] Node 24 LTS backend, systemd unit with `Restart=always`.
- [ ] Python AI service (uv, Python 3.13), internal only, `AI_INTERNAL_KEY` shared with the backend only.
- [ ] OSRM 26.10: Coimbatore map built on Linux (`osrm-extract`, `osrm-partition`, `osrm-customize`), internal port 5001.
- [ ] Redis 8 from the distribution (not Memurai): `bind 127.0.0.1`, password, `maxmemory 128mb`, `allkeys-lru`, no persistence. If it fails, `REDIS_ENABLED=false` keeps the app working (verified by tests).
- [ ] Frontend built (`npm run build -w frontend`) and served by Caddy with `/api` and `/socket.io` proxied.

### Backups and recovery

- [ ] Nightly `npm run backup` (systemd timer), 14 days kept on the server, weekly copy off the server.
- [ ] Monthly `npm run restore-check`.
- [ ] Rollback steps (section 7) tested once: previous commit and previous `frontend/dist`.

### Go-live checks

- [ ] `https://<domain>/api/v1/health/ready` shows database, cache, routing and AI `up`.
- [ ] Log in as each demo role; Super Admin sees Audit Logs and User Sessions, Transport Admin does not.
- [ ] Full browser suite from a test machine against the server with `E2E_ON_ATLAS=true` (demo data only), and measured page times recorded.
- [ ] Logs: `journalctl -u bell-backend` shows no errors; log rotation enabled.

**Estimated time once approved and the server exists:** 3–4 hours (setup 1.5 h, map build and services 1 h, checks 1 h).

## 9. Railway with the existing Atlas cluster (owner decision, 23 December 2026; not provisioned)

The owner chose Railway for the application services and the existing MongoDB Atlas cluster, without a purchased domain and without Vercel. This section replaces the server choice of sections 7 and 8; their checks (secrets, Atlas preparation, backups, go-live) still apply. Railway facts below were checked on 23 December 2026 in Railway's documentation; check them again before buying.

### Services

**Updated 25 December 2026 (`enhance/deployment-readiness`):** the services are built from the Dockerfiles in `deploy/` and defined in `.railway/railway.ts`; [deploy/README.md](../deploy/README.md) is the reference and replaces the table that was here. In short:

| Railway service | Built from | Exposed | Notes |
|---|---|---|---|
| `web` | `deploy/web/Dockerfile`: Caddy 2.11.9 with `frontend/dist` | Public HTTPS on the free `*.up.railway.app` address (or a custom domain) | Serves the pages with the shared security headers (`shared/csp.js`) and forwards `/api/*` and `/socket.io/*` to `api` with Host and Origin unchanged; health check `/healthz` |
| `api` | `deploy/api/Dockerfile`: Node.js 26 backend | Private network only; static outbound IPs | One replica; health check `/api/v1/health/ready` with `HEALTHCHECK_HOSTS=healthcheck.railway.app` |
| `ai` | `deploy/ai/Dockerfile`: Python 3.13, uv, one uvicorn worker | Private network only | Model `eta-lgbm-1.0.0` in the image; health check `/livez` (no key) |
| `osrm` | `deploy/osrm/Dockerfile`: official OSRM 26.10.0 image | Private network only | The Coimbatore map is built into the image from `deploy/osrm/coimbatore.osm.pbf` (the 2 MB extract development uses); no volume |
| `redis` | `deploy/redis/Dockerfile`: official Redis 8.12.2 | Private network only | Password, `maxmemory 128mb`, `allkeys-lru`, no persistence, only the backend's commands. Optional: `REDIS_ENABLED=false` works |
| `backup` | `deploy/backup/Dockerfile`: official MongoDB 9.0.8 image plus Node.js | Cron `0 5,17 * * *` (DR-47: twice a day); static outbound IPs | See "Off-site encrypted backups" below |
| MongoDB | Existing Atlas cluster (`bell`, `bell_sim`) | Outside Railway | Not moved; the local copy stays the rollback |

### Decisions and limits to settle before deploying

- **Region:** Railway's only Asia region is Singapore. There is no Mumbai region. Pages make several database requests in a row, so the distance between Singapore and the Atlas cluster's region matters: measure page times after deployment (the browser suite and `npm run storage-report` both run against the deployed setup) rather than assuming.
- **Atlas network access:** static outbound IPs are a Pro plan feature (a stable set of shared IPv4 addresses per service; all must be allowed in Atlas). On the Hobby plan there is no fixed address, and Atlas would have to allow `0.0.0.0/0`, protected only by the database password and TLS. Recommended: Pro plan with the static addresses allowed as `/32` entries, and the temporary `0.0.0.0/0` entry removed.
- **Proxy addresses:** Railway's documentation (checked 24 December 2026) names only `X-Real-IP` for the client address and says nothing about how its edge treats `X-Forwarded-For`, so `TRUST_PROXY=1` would rely on undocumented behaviour. Set `CLIENT_IP_HEADER=x-real-ip` instead: the address then comes only from that header, and a forged `X-Forwarded-For` counts for nothing (tested). Whether the edge overwrites a visitor's own `X-Real-IP` can only be seen on the deployed site: run `npm run check-client-address -- --url https://<name>.up.railway.app` after deploying. It must print PASS (the 6th of 6 failed logins for a made-up account, each with forged addresses, is refused). Run against a local backend with the default setting it prints FAIL, as it should.
- **Production mode and data:** `NODE_ENV=production` refuses to start until the database is prepared. Run `npm run prepare-database` against Atlas from the developer machine first, after a backup. Decide demo mode (`SIMULATION_ENABLED=true`) or real mode.
- **Not verified yet:** the six images built and run on Linux (Docker was not available on the developer computer; the Containers workflow does it on GitHub), Railway itself, background GPS on locked phones, and real vehicles.

### Estimated monthly cost (USD, usage-based; verify before buying)

Railway charges a plan fee that includes the same amount of usage, then about 10 per GB of RAM, 20 per vCPU, 0.15 per GB of volume and 0.05 per GB of egress each month.

| Plan | Expected memory | Estimate |
|---|---|---|
| Hobby (5, includes 5 of usage) | web about 0.5 GB, ai about 0.5 GB, osrm about 0.3 GB, redis 0.1 GB, light CPU | about 15 to 30 a month; no static outbound IPs |
| Pro (20, includes 20 of usage) | the same | about 20 to 40 a month; static outbound IPs for Atlas |

Atlas stays on the Free tier (0). With the new retention (audit 90 days, GPS 30 days, ended sessions 90 days), `npm run storage-report` gives the projection against its 512 MB; GPS from a full fleet may still need a paid tier later.

### Sequence (after approval)

1. `npm run backup` and an Atlas export; `npm run storage-report -- --target atlas`.
2. Create the Railway project with `.railway/railway.ts` (six services in Singapore, deploying only the branch `production`); set the variables of `deploy/production.env.example` in Railway (never in Git).
3. Allow the static outbound addresses in Atlas (Pro), then `npm run prepare-database` against Atlas.
4. Deploy; run `npm run check-client-address -- --url <address>` (must PASS); check `/api/v1/health/ready`, the role logins, a trip with GPS, an optimisation and the ETA; run the browser suite against the address and record the page times.
5. Remove the temporary `0.0.0.0/0` Atlas entry.

**Rollback:** redeploy the previous Railway deployment (Railway keeps earlier deployments), or run the previous release locally (`9144e16` on `ci/zoop-freeze-20261226`, until a later release is green) with `MONGODB_TARGET=local`; the Git side is in `docs/review/deployment-runbook.md` section 6. Atlas data is not changed by a rollback; the new `absenceNotices` collection and indexes are ignored by the older code.

### Off-site encrypted backups (owner decision, 24 December 2026; not provisioned)

The owner approved S3-compatible object storage for off-site backups, with Cloudflare R2 preferred. The code does not depend on one provider: any service with the S3 API works (R2, AWS S3, Backblaze B2, a MinIO server). Nothing has been created at any provider yet. Cloudflare facts below were checked on 24 December 2026 in Cloudflare's documentation; a Cloudflare changelog of 7 December 2026 announces pricing updates in 2027, so check the prices again before creating the bucket.

**What the job does** (`npm run backup-job`, tested on the isolated database and against a fake S3 server, not yet against a real bucket):

1. `mongodump` of `bell` and `bell_sim` as gzip archives, encrypted with AES-256-GCM before they leave the machine. The manifest lists the counts, ID checksums and index names per collection and is signed.
2. Upload of each file with its SHA-256, which the storage checks. Each file is then read back and compared. The manifest goes last, so a backup without a manifest is incomplete and never used. Daily backups go under `bell/daily/<time>/`, and the first one of each ISO week is also kept under `bell/weekly/<time>/`.
3. Every run, good or failed, is written to `bell.backupRuns` (kept 400 days). The Status page shows the last run, and Super Admins get an alert when a run failed or none succeeded within 26 hours. A failed run never deletes or replaces anything, so the last good backup stays.
4. On the restore-check day (`BACKUP_RESTORE_CHECK_DAY`, Sunday by default, or as soon as a week has passed without a successful check), it downloads the newest backup, starts a temporary `mongod` in a temporary folder, restores into it and compares every count, ID checksum and index with the manifest. The temporary server is then removed. The application databases are never the target.

**Railway cron service** `backup` (same repository, `deploy/backup/Dockerfile`: the official MongoDB image, which has the tools and `mongod`, plus Node.js):

| Setting | Value |
|---|---|
| Start command | `node scripts/backup-job.mjs` (the image's command; exits when done, as Railway cron requires) |
| Schedule | `0 5,17 * * *` (Railway cron runs in UTC: 10:30 and 22:30 in India); must match `BACKUP_TIMES_UTC` (DR-47) |
| Image needs | `mongodump`, `mongorestore` (MongoDB Database Tools) and `mongod` (for the temporary restore); set `MONGO_TOOLS_PATH` and `MONGOD_PATH` if they are not on the PATH |
| Memory | about 0.5 GB while it runs; the temporary `mongod` uses a 0.25 GB cache |

Variables (in Railway only, never in Git): `BACKUP_ENCRYPTION_KEY`, `BACKUP_MONGODB_URI`, `BACKUP_STORAGE=s3`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION=auto`, `BACKUP_S3_BUCKET`, `BACKUP_S3_PREFIX=bell/`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_KEEP_DAILY=14`, `BACKUP_KEEP_WEEKLY=8`, `BACKUP_RESTORE_CHECK_DAY=sunday`, `BACKUP_RESTORE_SCRATCH=temporary`, `MONGODB_DB_LIVE`, `MONGODB_DB_SIMULATION`. Setting `BACKUP_STORAGE=s3` without the four `BACKUP_S3_*` values is refused at start.

**Keys kept apart from the backups.** `BACKUP_ENCRYPTION_KEY` (32 random bytes, base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) is stored only in the Railway variables of the `backup` service and in the owner's password manager. It is never uploaded to the bucket. Without it no backup can be read; if it is lost, every backup made with it is lost too. Changing it later is safe: the manifest records which key a backup used.

**Least privilege in Atlas.** Create a custom role in Atlas → Database Access → Custom Roles named `bellBackupJob`. Give it the built-in `read` role on `bell` and on `bell_sim`, and the `insert` action on the collection `bell.backupRuns` only. Create a database user with only this role and put its connection string in `BACKUP_MONGODB_URI`. Proven on the isolated MongoDB on 24 December 2026 with the same role: the dump and the run record work, while changing or deleting users, changing or deleting run records, writing to the simulation data and dropping a collection are all refused (code 13).

**Cloudflare R2 set-up** (dashboard, after approval):

1. Create the bucket, for example `bell-backups`, with the location hint Asia-Pacific. Keep it private (no public access, no custom domain).
2. Create an API token of type *Object Read & Write*, limited to that one bucket. Its access key ID, secret and the account's S3 endpoint `https://<account id>.r2.cloudflarestorage.com` go into the variables above. Cloudflare does not document whether this token type may delete objects, so the job is written never to need deleting: retention is left to the bucket's own rules.
3. Lifecycle rules (they can delete per prefix after a number of days): `bell/daily/` after 15 days and `bell/weekly/` after 57 days. Incomplete multipart uploads after 1 day.
4. Bucket lock rule on `bell/` for 7 days. Locked objects cannot be deleted or overwritten by anyone, including a stolen token, and also not by the lifecycle rules, until they are 7 days old. The lock is set in the dashboard, with wrangler or through the Cloudflare API, not through the S3 API.
5. `npm run backup-job -- --prune-remote` is for providers without lifecycle rules. It needs a key that may delete, and it never removes the newest complete backup.

**Costs.** R2's free tier includes 10 GB-month of storage, 1 million Class A and 10 million Class B operations a month, and no egress fees. A local backup of 42,326 documents takes 2.9 MB encrypted; the Atlas data (108,248 documents) is expected at about 8 MB per backup, so 14 daily and 8 weekly backups come to roughly 200 MB. That is well within the free tier (measure the real size after the first upload). A Cloudflare account and, for R2, a payment method on file may be required even within the free tier: that is the owner's decision.

**Restore after a disaster** (from any computer with the key and the MongoDB tools):

- `npm run restore-check -- --from s3` proves the newest backup in the bucket restores completely, in a temporary server that is removed afterwards.
- `npm run restore -- --suffix restored_<date> --from s3` (or `--backup <folder>` for a local copy) is the real restore. It checks the signature and hashes, decrypts on the way into `mongorestore` (no plain copy on disk), restores into NEW databases `bell_restored_<date>` and `bell_sim_restored_<date>` and compares them with the manifest. The target is `RESTORE_MONGODB_URI` when set (only in the environment), otherwise the local MongoDB. A name already in use stops it; existing databases are never overwritten or dropped, and after a failure only what this run created is removed.
- The application uses the restored copy after `MONGODB_DB_LIVE` and `MONGODB_DB_SIMULATION` are set to the new names and it is restarted. That switch, and removing the old databases later, are the owner's decisions. On the Atlas free tier a restored copy next to the old one needs about twice the space: check `npm run storage-report` first.

Drilled on the isolated MongoDB on 24 December 2026 (`scripts/tests/backup-drill.test.mjs`): the copy matched; a second restore with the same names was refused and left the first copy as it was; a damaged backup restored nothing.

**Not verified yet:** a real R2 bucket, the lifecycle and lock rules in practice, the Railway cron start with the MongoDB tools in its image, and the time a full Atlas backup takes from Singapore.
