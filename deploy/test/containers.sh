#!/usr/bin/env bash
# Container integration test of the deployment images (DR-02 to DR-05). Builds the six images, starts them as Railway
# would (production mode, private service names, TLS to MongoDB, a readWrite-only database user) and checks:
#   - Railway's health checks of web and api, and that the checker's host opens nothing else (DR-01). On
#     integration/bell-final only the configured checker host (HEALTHCHECK_HOSTS) passes the host check, and readiness
#     answers it, the private network or a system.read login (DR-21; docs/27-branch-integration-plan.md, 7.3);
#   - the pages through Caddy: security headers, caching, the SPA fallback (DR-03);
#   - the API and the live updates (HTTP and WebSocket) through Caddy with Host and Origin preserved;
#   - that api reaches the database, Redis, the AI service and OSRM by their private names (DR-04);
#   - the AI liveness check without the key, and every other AI address refused without it;
#   - graceful stop (SIGTERM, exit code 0) and restart;
#   - one run of the backup job, including its restore check into a temporary mongod.
# Needs Docker with Compose, openssl, curl, Node.js and `npm ci` done (for prepare-database). Linux or macOS.
# Every secret is random and exists only while this script runs.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yml")
WORK=$(mktemp -d "${RUNNER_TEMP:-/tmp}/bell-containers.XXXXXX")
export TEST_ENV_FILE="$WORK/test.env" TEST_CERTS="$WORK/certs"
failures=0

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] || [ "$failures" -ne 0 ]; then "${COMPOSE[@]}" logs --no-color --tail 80 || true; fi
  "${COMPOSE[@]}" --profile job down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; failures=$((failures + 1)); }
expect() { # expect <description> <expected> <actual>
  if [ "$2" = "$3" ]; then pass "$1"; else fail "$1 (expected '$2', got '$3')"; fi
}
contains() { # contains <description> <needle> <haystack>
  case "$3" in *"$2"*) pass "$1" ;; *) fail "$1 (missing '$2')" ;; esac
}
status_of() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
random() { openssl rand -hex "$1"; }
wait_for() { # wait_for <description> <seconds> <command...>
  local description=$1 seconds=$2
  shift 2
  for _ in $(seq "$seconds"); do
    if "$@" >/dev/null 2>&1; then pass "$description"; return 0; fi
    sleep 1
  done
  fail "$description (not within ${seconds}s)"
  return 1
}

# --- Secrets and the database's TLS certificate (a throwaway CA) ---------------------------------------------------
mkdir -p "$TEST_CERTS"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=bell-test-ca' \
  -keyout "$TEST_CERTS/ca.key" -out "$TEST_CERTS/ca.pem" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj '/CN=mongo' -keyout "$TEST_CERTS/mongo.key" -out "$WORK/mongo.csr" 2>/dev/null
printf 'subjectAltName=DNS:mongo,DNS:localhost,IP:127.0.0.1\n' >"$WORK/san.ext"
openssl x509 -req -in "$WORK/mongo.csr" -CA "$TEST_CERTS/ca.pem" -CAkey "$TEST_CERTS/ca.key" -CAcreateserial \
  -days 1 -extfile "$WORK/san.ext" -out "$WORK/mongo.crt" 2>/dev/null
cat "$WORK/mongo.crt" "$TEST_CERTS/mongo.key" >"$TEST_CERTS/mongo.pem"
rm "$TEST_CERTS/ca.key" "$TEST_CERTS/mongo.key"
chmod 644 "$TEST_CERTS"/*.pem

ROOT_PASSWORD=$(random 24) APP_PASSWORD=$(random 24) BACKUP_PASSWORD=$(random 24) REDIS_PASSWORD=$(random 24)
AI_KEY=$(random 24)
# Values are quoted: addresses contain & and ?. Compose and node --env-file both read quoted values.
cat >"$TEST_ENV_FILE" <<ENV
NODE_ENV='production'
LOG_LEVEL='info'
CITY='coimbatore'
CORS_ORIGINS='http://localhost:8080'
HEALTHCHECK_HOSTS='healthcheck.railway.app'
CLIENT_IP_HEADER='x-real-ip'
JWT_SECRET='$(random 32)'
MFA_ENCRYPTION_KEY='$(openssl rand -base64 32)'
MONGODB_TARGET='local'
MONGODB_URI='mongodb://bell_app:$APP_PASSWORD@mongo:27017/?replicaSet=rs0&authSource=admin&tls=true&tlsCAFile=/certs/ca.pem'
MONGODB_DB_LIVE='bell'
MONGODB_DB_SIMULATION='bell_sim'
REDIS_ENABLED='true'
REDIS_PASSWORD='$REDIS_PASSWORD'
REDIS_URL='redis://default:$REDIS_PASSWORD@redis:6379'
AI_SERVICE_URL='http://ai:8000'
AI_INTERNAL_KEY='$AI_KEY'
OSRM_URL='http://osrm:5000'
WEATHER_ENABLED='false'
GEOCODING_ENABLED='false'
BACKUP_MONGODB_URI='mongodb://bell_backup:$BACKUP_PASSWORD@mongo:27017/?directConnection=true&authSource=admin&tls=true&tlsCAFile=/certs/ca.pem'
BACKUP_ENCRYPTION_KEY='$(openssl rand -base64 32)'
BACKUP_STORAGE='local'
ENV

# --- Build ----------------------------------------------------------------------------------------------------------
"${COMPOSE[@]}" --profile job build --pull
pass "all six images build"

# --- Database: replica set, users with least privilege, prepared collections ---------------------------------------
"${COMPOSE[@]}" up -d mongo
mongosh_local() { "${COMPOSE[@]}" exec -T mongo mongosh --quiet --tls --tlsCAFile /certs/ca.pem --host localhost "$@"; }
wait_for "MongoDB starts with TLS" 60 mongosh_local --eval 'db.hello().ok'
# The localhost exception allows the replica set and the first user before any login exists.
mongosh_local admin --eval "
  rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] });
  while (!db.hello().isWritablePrimary) sleep(200);
  db.createUser({ user: 'root', pwd: '$ROOT_PASSWORD', roles: ['root'] });" >/dev/null
mongosh_local -u root -p "$ROOT_PASSWORD" admin --eval "
  db.createUser({ user: 'bell_app', pwd: '$APP_PASSWORD', roles: [{ role: 'readWrite', db: 'bell' }] });
  db.createRole({ role: 'bellBackupJob', privileges: [{ resource: { db: 'bell', collection: 'backupRuns' }, actions: ['insert'] }],
                  roles: [{ role: 'read', db: 'bell' }, { role: 'read', db: 'bell_sim' }] });
  db.createUser({ user: 'bell_backup', pwd: '$BACKUP_PASSWORD', roles: ['bellBackupJob'] });" >/dev/null
pass "replica set, readWrite app user and backup user created"

# prepare-database runs from the repository with the administrator, as the runbook does against Atlas.
(
  cd "$ROOT"
  # The process environment wins over --env-file: the administrator's address replaces the app's for this run.
  MONGODB_URI="mongodb://root:$ROOT_PASSWORD@127.0.0.1:27099/?directConnection=true&authSource=admin&tls=true&tlsCAFile=$TEST_CERTS/ca.pem" \
    node --env-file="$TEST_ENV_FILE" scripts/prepare-database.mjs --apply
)
pass "prepare-database applied with the administrator"

# --- Services -------------------------------------------------------------------------------------------------------
"${COMPOSE[@]}" up -d redis osrm ai api web
probe() { curl -sf --max-time 5 -H 'Host: healthcheck.railway.app' "http://127.0.0.1:4100$1"; }
wait_for "api ready on Railway's health check (Host healthcheck.railway.app)" 120 probe /api/v1/health/ready
wait_for "web health check answered by Caddy" 30 curl -sf --max-time 5 http://127.0.0.1:8080/healthz

ready=$(probe /api/v1/health/ready)
for name in database cache routing ai; do
  contains "api reaches $name by its private name" "\"name\":\"$name\",\"required\":" "$ready"
done
services_up=$(node -e 'const r=JSON.parse(process.argv[1]);console.log(r.services.filter(s=>s.status!=="up").map(s=>s.name).join(",")||"all")' "$ready")
expect "every service in the readiness answer is up" all "$services_up"
expect "readiness status" ready "$(node -e 'console.log(JSON.parse(process.argv[1]).status)' "$ready")"

# --- DR-01: the checker's host opens the two health addresses only ---------------------------------------------------
expect "checker host, GET /api/v1/health" 200 "$(status_of -H 'Host: healthcheck.railway.app' http://127.0.0.1:4100/api/v1/health)"
expect "checker host, HEAD /api/v1/health/ready" 200 "$(status_of -I -H 'Host: healthcheck.railway.app' http://127.0.0.1:4100/api/v1/health/ready)"
expect "checker host, other address refused" 403 "$(status_of -H 'Host: healthcheck.railway.app' http://127.0.0.1:4100/api/v1/cities)"
expect "checker host with an Origin refused" 403 "$(status_of -H 'Host: healthcheck.railway.app' -H 'Origin: https://evil.example' http://127.0.0.1:4100/api/v1/health/ready)"
expect "checker host, POST refused" 403 "$(status_of -X POST -H 'Host: healthcheck.railway.app' http://127.0.0.1:4100/api/v1/auth/login)"
expect "foreign host refused (readiness)" 403 "$(status_of -H 'Host: evil.example' http://127.0.0.1:4100/api/v1/health/ready)"
expect "foreign host refused (data)" 403 "$(status_of -H 'Host: evil.example' http://127.0.0.1:4100/api/v1/cities)"

# --- DR-03: pages through Caddy --------------------------------------------------------------------------------------
headers=$(curl -s -D - -o /dev/null --max-time 10 http://localhost:8080/)
contains "page has the shared content security policy" "content-security-policy: default-src 'self'; script-src 'self';" "${headers,,}"
contains "page has HSTS" "strict-transport-security: max-age=31536000" "${headers,,}"
contains "page has nosniff" "x-content-type-options: nosniff" "${headers,,}"
contains "page is always revalidated" "cache-control: no-cache" "${headers,,}"
case "${headers,,}" in *"server: caddy"*) fail "Caddy hides its Server header" ;; *) pass "Caddy hides its Server header" ;; esac
asset=$(curl -s --max-time 10 http://localhost:8080/ | grep -oE '/assets/[^"]+\.js' | head -1)
contains "built scripts are cached for a year" "immutable" "$(curl -s -D - -o /dev/null --max-time 10 "http://localhost:8080$asset" | tr 'A-Z' 'a-z')"
expect "service worker is served" 200 "$(status_of http://localhost:8080/sw.js)"
expect "unknown page falls back to the app" 200 "$(status_of http://localhost:8080/some/page)"

# --- API and live updates through Caddy ------------------------------------------------------------------------------
expect "API through Caddy with the app's Host" 200 "$(status_of http://localhost:8080/api/v1/health)"
expect "Caddy keeps the Host: a foreign one is refused by api" 403 "$(status_of -H 'Host: evil.example' http://127.0.0.1:8080/api/v1/cities)"
api_headers=$(curl -s -D - -o /dev/null --max-time 10 http://localhost:8080/api/v1/health)
contains "API answers keep the API policy" "content-security-policy: default-src 'none'" "${api_headers,,}"
contains "Socket.IO handshake through Caddy" '"sid"' "$(curl -s --max-time 10 -H 'Origin: http://localhost:8080' 'http://localhost:8080/socket.io/?EIO=4&transport=polling')"
upgrade=$(curl -s -i -N --http1.1 --max-time 3 -H 'Origin: http://localhost:8080' -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
  'http://localhost:8080/socket.io/?EIO=4&transport=websocket' || true)
contains "WebSocket upgrade through Caddy" "101 Switching Protocols" "$upgrade"

# --- AI service: liveness without the key, the rest with it ---------------------------------------------------------
ai_get() { "${COMPOSE[@]}" exec -T api node -e "fetch('http://ai:8000'+process.argv[1],{headers:process.argv[2]?{'X-Internal-Key':process.argv[2]}:{}}).then(r=>console.log(r.status))" "$@"; }
expect "AI /livez needs no key" 200 "$(ai_get /livez)"
expect "AI /health refused without the key" 401 "$(ai_get /health)"
expect "AI /health with the key" 200 "$(ai_get /health "$AI_KEY")"

# --- Graceful stop and restart ---------------------------------------------------------------------------------------
for service in api ai web osrm redis; do
  "${COMPOSE[@]}" stop -t 20 "$service" >/dev/null
  code=$(docker inspect -f '{{.State.ExitCode}}' "$("${COMPOSE[@]}" ps -aq "$service")")
  case "$service:$code" in
    api:0 | ai:0 | web:0 | redis:0) pass "$service stops cleanly on SIGTERM" ;;
    # osrm-routed ends on SIGTERM with its signal status; what matters is that it ends before the deadline.
    osrm:*) if [ "$code" != 137 ]; then pass "osrm stops on SIGTERM (exit $code)"; else fail "osrm needed SIGKILL"; fi ;;
    *) fail "$service stops cleanly on SIGTERM (exit code $code)" ;;
  esac
done
contains "api logged its orderly stop" "backend stopping" "$("${COMPOSE[@]}" logs --no-color api)"
"${COMPOSE[@]}" start redis osrm ai api web >/dev/null
wait_for "api ready again after a restart" 120 probe /api/v1/health/ready

# --- The backup job (Railway cron runs the same image and command) --------------------------------------------------
if "${COMPOSE[@]}" --profile job run --rm backup >"$WORK/backup.log" 2>&1; then
  pass "backup job exits 0"
else
  fail "backup job exits 0"
fi
cat "$WORK/backup.log"
contains "backup made" "backup ok" "$(cat "$WORK/backup.log")"
contains "restore check passed in a temporary mongod" "restore check ok" "$(cat "$WORK/backup.log")"

echo
if [ "$failures" -ne 0 ]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "All container checks passed"
