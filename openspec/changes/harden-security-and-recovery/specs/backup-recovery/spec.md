## ADDED Requirements

### Requirement: Scheduled encrypted backups

The system SHALL back up every application database daily, encrypted with a key that is not stored with the backup. It SHALL keep 14 daily and 8 weekly backups and record each run (start, end, size, result) in `backupRuns`. A failed run, or no successful run in 26 hours, SHALL alert Super Admin users.

#### Scenario: Backup fails

- **WHEN** the backup upload fails
- **THEN** the run is recorded as failed and Super Admin users are notified once

### Requirement: Weekly restore verification

The system SHALL restore the newest backup weekly into a scratch database and compare document counts and `_id` hashes per collection with the backup's manifest. The result SHALL be recorded and shown on the status page. The scratch database SHALL be dropped afterwards.

#### Scenario: Restore check passes

- **WHEN** the weekly check restores a complete backup
- **THEN** it records "verified" with the counts, and no application database is changed

### Requirement: Storage capacity alerts

A daily check SHALL alert Super Admin users when total storage passes 70 % and again at 85 % of `STORAGE_QUOTA_MB`. The check SHALL be read-only.

#### Scenario: Passing 70 percent

- **WHEN** storage grows from 69 % to 71 %
- **THEN** one alert is sent, and none again until 85 %
