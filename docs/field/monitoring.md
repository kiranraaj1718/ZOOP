# Monitoring, alerts and error reporting

ZOOP's own monitoring needs no paid service. A Super Admin reads it on the **Status** page; an outside check runs
from GitHub Actions. Design: D9 of the OpenSpec change. PostHog is evaluated separately and is not active
([docs/31](../31-posthog-evaluation.md)).

## 1. Who sees what

- **Monitoring panel and system alerts:** the permission `system.monitor`. By default only Super Admin has it; it
  can be granted to a named person.
- **Service history, storage and backups:** unchanged (`system.read`, `system.recovery`).
- Everything shown is counts, durations and states. No names, no children, no positions, no tokens and no addresses.
  A test checks the answer for a user's e-mail address and ID (`backend/tests/integration/monitoring.test.js`).

## 2. What the panel shows

Every minute the API rolls up what it measured into one sample. The sample is stored with the service check
(`healthChecks.metrics`, kept 7 days), so the panel has trends from 1 hour to 7 days. It refreshes every 30 seconds
while the page is visible.

| Tile | Source | Notes |
| --- | --- | --- |
| Front end, database, cache, routing, AI service, notification sender | The existing service checks | The front end needs `WEB_HEALTH_URL` on the api service |
| Requests, latency P50/P95/P99, error rate | Every API request, by route template (never the address with IDs) | The slowest and most failing routes are listed |
| Active trips and buses | The running trips | Simulated trips are counted apart |
| Positions received, accepted, late, duplicate, rejected | The tracking service | Live and simulated apart |
| Delay of positions (P50/P95), queued points | Time between when the phone took a position and when the API received it | Points older than 60 s count as delivered from a queue |
| Phone alerts sent, failed, expired | The deliveries of the last 15 minutes | Includes a provider credential problem |
| Emergencies | Open urgent incidents, unacknowledged ones, the longest wait, acknowledgement time (median, maximum) of the last hour | |
| Sessions and logins | Open sessions; logins of the last hour from the audit log (successful and failed) | |
| Live connections | WebSocket clients | |
| Memory, CPU, event-loop delay | The API process | Railway's Metrics tab shows the container's own CPU and memory |
| Storage, backup | The existing storage and backup watch | |
| Uptime and restarts | The process start time; restarts are seen as new start times in the history | |
| Page errors | Counts of browser errors by kind and page, from `POST /client-errors` | Only `{kind, page}` is accepted: no message, no stack, no user |

A value that is not measured is shown as "Not measured", never as zero.

## 3. Alerts

The API evaluates the rules each minute. An alert notifies everyone with `system.monitor` as a notification of kind
`system_alert`: in the app, and by phone alert when that is configured.

| Rule | Default | Setting |
| --- | --- | --- |
| A service down for this long | 5 min | `ALERT_SERVICE_DOWN_MINUTES` |
| API error rate (5xx) over the last 5 minutes, with at least 20 requests | 5 % | `ALERT_API_ERROR_PERCENT`, `ALERT_API_MIN_REQUESTS` |
| Position delay P95 of live trips, for 3 minutes | 60 s | `ALERT_GPS_DELAY_SECONDS` |
| Failed phone alerts in 15 minutes, or a provider credential problem | 3 | `ALERT_PUSH_FAILURES` |
| Memory of the API against its limit | 80 % | `ALERT_MEMORY_PERCENT`, `MEMORY_LIMIT_MB` |

- **No duplicate alerts:** while a condition holds, a reminder comes at most once per `ALERT_COOLDOWN_MINUTES`
  (30).
- **Recovery:** when the condition ends, one message follows: "Resolved: … Back to normal after N minutes."
- Backup failures keep their own existing alert, so they are not alerted twice.
- `ALERT_RULES_ENABLED=false` switches alerts off; `METRICS_ENABLED=false` switches the measurements off.

## 4. The outside check (uptime)

An app cannot report that it is down. `.github/workflows/uptime.yml` checks the public site every hour from GitHub:
the page, the service worker, `GET /api/v1/health` (200) and `GET /api/v1/health/ready` (401 from outside, which
proves the API answers and the private details stay private). A failure shows as a failed run, and GitHub e-mails
the repository owner.

To switch it on, after the deployment: Repository → Settings → Secrets and variables → Actions → Variables →
`ZOOP_SITE_URL` = `https://<the public address>`. Without that variable the workflow does nothing. On a private
repository, each run uses about 1 minute of the free Actions allowance (about 750 minutes a month). Reduce the cron
in `uptime.yml` if that is too much. No paid uptime service is set up.

## 5. Logs

- **Structured logs** (pino, JSON) with a request ID on every line of a request, also returned as `X-Request-Id`.
- **Redaction:** passwords, tokens, cookies, authorisation headers, secrets, phone numbers and e-mail addresses are
  redacted at depths 1 to 3 (`backend/src/utils/logger.js`).
- **Check:** `node scripts/check-log-privacy.mjs <log files>` reports, by line and kind only, any e-mail address,
  phone number, JWT, bearer token, database password, private key, service key or precise coordinates. CI's
  container test runs it on the api, ai and web logs and the backup log.
- **Retention:** Railway keeps logs for the plan's period (check the current Railway plan page). Nothing is copied
  elsewhere. Only the owner has access to the Railway project.

## 6. Status

| Item | Status |
| --- | --- |
| Measurements, trends, thresholds, alerts, recovery messages, duplicate prevention | Implemented and tested locally |
| Page error reports (privacy-safe) | Implemented and tested |
| Log privacy check | Implemented and tested; runs in CI's container test (requires Docker CI) |
| Uptime check | Prepared; inactive until `ZOOP_SITE_URL` is set after the deployment |
| Behaviour on Railway (container CPU and memory, restarts) | **Pending:** requires the deployment |
