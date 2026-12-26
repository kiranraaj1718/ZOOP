## ADDED Requirements

### Requirement: Request measurements

The backend SHALL count requests by route template and status class, with latency percentiles, rolled up per minute in memory. Route labels SHALL be templates, never raw paths, so no IDs appear.

#### Scenario: Requests with record IDs

- **WHEN** many requests reach `/api/v1/trips/<id>/positions` with different IDs
- **THEN** they are counted under the route template, with no ID in any label

### Requirement: GPS measurements

The backend SHALL count the positions API's answers by type and measure ingestion delay (time received minus time taken), through a wrapper at service composition. The tracking code SHALL NOT change for it.

#### Scenario: Positions with a delay

- **WHEN** a phone sends positions taken 90 seconds earlier
- **THEN** the minute's ingestion-delay percentiles include 90 seconds, and the tracking code is unchanged

### Requirement: Connection, process and safety-path measurements

The backend SHALL also measure WebSocket connections, the process start time, memory and event-loop delay. Each minute it SHALL read from the database the delivery states of the last 15 minutes, the open urgent incidents, the acknowledgement delays of the last hour and the backup age.

#### Scenario: Slow acknowledgement

- **WHEN** an urgent incident is acknowledged 4 minutes after it was raised
- **THEN** the hour's acknowledgement-delay figures include 4 minutes

### Requirement: No new packages or paid services

The measurements SHALL need no new package and no paid service, and `METRICS_ENABLED=false` SHALL turn them off.

#### Scenario: Metrics turned off

- **WHEN** `METRICS_ENABLED` is false
- **THEN** no measurement is kept, and every other function works as before

### Requirement: History and access

The minute's metrics snapshot SHALL be stored in the health-history record and expire with it (7 days). `GET /api/v1/system/metrics` SHALL answer only with `system.read`. The Status page SHALL show the measurements next to the service states. A change of the process start time SHALL appear as a restart in the history.

#### Scenario: Transport Admin without system.read

- **WHEN** a Transport Admin without `system.read` asks for the metrics
- **THEN** the answer is 403

### Requirement: Service alerts

Alert rules SHALL notify Super Admin through the normal notification path when a service is down for 5 minutes, when server errors exceed 5 % over 5 minutes with at least 20 requests, after a restart, and when memory exceeds 80 % of the configured limit. The thresholds SHALL be settings.

#### Scenario: Restart

- **WHEN** the API process starts again after a crash
- **THEN** Super Admin gets one alert with the time of the restart

### Requirement: Safety-path alerts

Alert rules SHALL notify Super Admin when the GPS ingestion P95 delay exceeds 60 seconds for 5 minutes while trips run, when 3 phone alerts fail within 15 minutes, and when phone-alert credentials are refused. Urgent-incident escalation SHALL NOT be duplicated by these rules.

#### Scenario: Phone alerts failing

- **WHEN** three phone alerts fail within 15 minutes
- **THEN** Super Admin gets one alert with the failure codes, and the incidents' own escalation continues unchanged

### Requirement: Alert behaviour

Each rule SHALL notify once, wait 30 minutes before repeating, and send "resolved" when the condition ends. `ALERT_RULES_ENABLED=false` SHALL turn the rules off.

#### Scenario: AI service down for 6 minutes

- **WHEN** the AI service is down for 6 minutes
- **THEN** Super Admin gets one alert naming the AI service, and one "resolved" when it is back

### Requirement: Logs free of personal data and secrets

Logs SHALL contain no:

- password, token, cookie or key;
- database address with a password;
- e-mail address or phone number;
- child's name;
- precise coordinates.

A log-privacy check SHALL scan JSON log lines for these, and CI SHALL run it over the container test's logs. Unit tests SHALL cover the logger's redaction at depths 1 to 3.

#### Scenario: A new log line includes a parent's e-mail

- **WHEN** a change logs an object holding an e-mail address deeper than the redaction reaches
- **THEN** the log-privacy check fails in CI and names the log message

### Requirement: Outside check and retention

An hourly outside check SHALL run the read-only deployed-site check once `main` holds the workflow. Until then the documentation SHALL describe a free uptime service as the option. Retention SHALL be documented: Railway logs 30 days on Pro, metrics 7 days, audit 365 days. Access SHALL be documented: Railway project members, and `system.read` for the metrics.

#### Scenario: Whole site down

- **WHEN** the site does not answer
- **THEN** the outside check fails and GitHub (or the uptime service) notifies the owner, independently of the app
