## ADDED Requirements

### Requirement: Audit entries record role and city

Each new audit entry SHALL store the role key of the acting user (`actorRole`) and the city key the request worked in (`city`) when they are known, in addition to the existing actor, target, action, outcome, time, truncated network and request ID.

#### Scenario: Administrator action

- **WHEN** a Transport Admin working in Coimbatore updates a bus
- **THEN** the `bus.updated` entry has `actorRole` `transport_admin` and `city` `coimbatore`

#### Scenario: Successful login

- **WHEN** a parent logs in
- **THEN** the `auth.login` entry has outcome `success` and `actorRole` `parent`

#### Scenario: Failed login

- **WHEN** a login attempt uses a wrong password
- **THEN** an `auth.login` entry with outcome `failure` and a reason is written, and it contains no password or token

### Requirement: Audit search, filters and export

The audit log SHALL be searchable by user (entries by or about that user) and filterable by event, result, role, record type and date range, with pagination. Users with `audit.read` SHALL be able to download the filtered log as CSV, limited to the newest 10,000 entries, and each download SHALL itself be recorded as `list.exported`.

#### Scenario: Search by user

- **WHEN** an administrator filters by one user
- **THEN** only entries where that user is the actor or the target are returned, newest first

#### Scenario: Export

- **WHEN** an administrator downloads the log filtered to failed logins
- **THEN** the CSV contains only failed logins with time, action, result, person, role, record and network columns, and a `list.exported` entry is written

#### Scenario: Not permitted

- **WHEN** a driver, parent, student or staff member without `audit.read` requests the log or its export
- **THEN** the request is refused with 403 and an `access.denied` entry is written

### Requirement: Configurable audit retention

New audit entries SHALL expire after `AUDIT_RETENTION_DAYS` days (default 365, allowed 30 to 3650), and audit entries SHALL NOT be changeable or deletable through the API.

#### Scenario: Retention setting

- **WHEN** `AUDIT_RETENTION_DAYS` is 90
- **THEN** a new entry's `expireAt` is 90 days after its time
