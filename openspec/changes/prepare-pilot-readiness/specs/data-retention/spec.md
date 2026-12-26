## ADDED Requirements

### Requirement: Audit retention without rewriting existing entries

New audit entries SHALL expire after `AUDIT_RETENTION_DAYS`, set to 90 for deployment. Entries written before the change SHALL keep their stored `expireAt`. No update, deletion or re-expiry SHALL be run on existing audit entries as part of this change.

#### Scenario: Existing entries untouched

- **WHEN** the backend starts with `AUDIT_RETENTION_DAYS=90`
- **THEN** a new entry expires 90 days after it was written, the count and `expireAt` values of entries written before the change are unchanged, and no write is made to them

### Requirement: GPS retention for new history

New GPS points and ETA estimates SHALL expire after `gpsRetentionDays`, whose default SHALL be 30. A value stored by an administrator in the settings SHALL still take precedence. Existing GPS points SHALL keep their stored expiry.

#### Scenario: Default retention

- **WHEN** a trip records a GPS point and no retention is stored in the settings
- **THEN** the point expires 30 days after it was received, and earlier points' `expireAt` is unchanged

### Requirement: Demo data not cleared automatically

No start-up step, script or test of this change SHALL delete or clear demo audit entries, sessions or GPS history in the application databases.

#### Scenario: Start-up

- **WHEN** the backend starts against `bell_sim`
- **THEN** the counts of `auditLogs`, `sessions` and `gpsHistory` do not fall, apart from TTL expiry of documents whose stored time has passed

### Requirement: Storage report

A read-only command (`npm run storage-report`) SHALL report, for each database, the documents, data and index size per collection, the daily volume of audit entries and GPS points over the last 14 days, and the projected steady-state size at the current `AUDIT_RETENTION_DAYS` and `gpsRetentionDays`, compared with a configurable cluster limit (default 512 MB). It SHALL never write to any database and SHALL never print the connection string.

#### Scenario: Projection over the limit

- **WHEN** the projected size exceeds the limit
- **THEN** the report says so and names the collections that cause it

#### Scenario: Read-only

- **WHEN** the report runs against Atlas
- **THEN** no collection's document count or content changes, and the output contains no credentials
