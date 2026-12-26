## ADDED Requirements

### Requirement: Scheduled encrypted backups

The system SHALL back up every application database daily, encrypted with a key that is not stored with the backup. It SHALL keep 14 daily and 8 weekly backups by default (`BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`) and record each run (start, end, size, result, whether the off-site copy was verified) in `backupRuns`. A failed run, or no successful run in 26 hours, SHALL alert Super Admin users.

#### Scenario: Backup fails

- **WHEN** the backup upload fails
- **THEN** the run is recorded as failed and Super Admin users are notified once

### Requirement: Weekly restore verification

The system SHALL restore the newest complete backup weekly into an isolated database (a temporary database server started for the check, or scratch databases on a development server, never an application database) and compare document counts and `_id` hashes per collection with the backup's manifest. The result SHALL be recorded and shown on the status page. The scratch database SHALL be dropped afterwards.

#### Scenario: Restore check passes

- **WHEN** the weekly check restores a complete backup
- **THEN** it records "verified" with the counts, and no application database is changed

### Requirement: Storage capacity alerts

A daily check SHALL alert Super Admin users when total storage passes 70 % and again at 85 % of `STORAGE_QUOTA_MB`. The check SHALL be read-only.

#### Scenario: Passing 70 percent

- **WHEN** storage grows from 69 % to 71 %
- **THEN** one alert is sent, and none again until 85 %

### Requirement: Off-site copy in S3-compatible storage

When `BACKUP_STORAGE=s3`, the backup job SHALL upload each encrypted backup to the configured S3-compatible bucket (endpoint, region, bucket, prefix and access key from the environment; no provider-specific code). Files SHALL be encrypted before upload; the encryption key SHALL never be uploaded and SHALL be a separate setting from the storage access key.

#### Scenario: Off-site settings missing

- **WHEN** `BACKUP_STORAGE=s3` is set without a bucket or an access key
- **THEN** the job stops before taking a backup and names the missing setting, without printing any secret

### Requirement: Verified upload

Every uploaded file SHALL be verified: the storage checks the SHA-256 sent with the upload, and the job reads the file back and compares its SHA-256 with the manifest. The signed manifest SHALL be uploaded last, and a backup without a manifest SHALL NOT count as a backup.

#### Scenario: Upload verified

- **WHEN** the nightly backup uploads its files
- **THEN** each file read back has the SHA-256 recorded in the signed manifest, the manifest is uploaded last, and the run is recorded with the off-site copy verified

#### Scenario: Storage unreachable

- **WHEN** the upload fails
- **THEN** no manifest is uploaded, the local encrypted copy is kept, the run is recorded as failed, and Super Admin users are alerted

### Requirement: The last good backup is never replaced

Each backup SHALL be written under its own time-stamped name, and no run SHALL overwrite, change or delete an earlier backup. Removing old backups SHALL never remove the newest backup whose restore check passed. The daily job SHALL NOT need permission to delete stored backups: retention off-site SHALL be done by the storage's lifecycle rules (daily copies under `daily/`, the first backup of each week also under `weekly/`), or by an explicit prune run with its own permission.

#### Scenario: A failed run after a good one

- **WHEN** a run fails half-way through its upload
- **THEN** the previous complete backup is unchanged and is still the one the restore check uses

### Requirement: Least-privilege backup credentials

The database user of the backup job SHALL be able only to read the application databases and to add records to `backupRuns`. It SHALL NOT be able to change or delete any application record.

#### Scenario: Backup user tries to change data

- **WHEN** the backup job's database user tries to update a user record or delete a run record
- **THEN** the database refuses it

### Requirement: Real restore into new databases

The system SHALL offer a restore command that checks a backup's signature and hashes, restores it into new databases whose names the operator chooses, and compares them with the manifest. It SHALL never overwrite or drop an existing database, and after a failure it SHALL remove only the databases it created.

#### Scenario: Restore after a disaster

- **WHEN** the operator runs the restore with a new name suffix
- **THEN** both databases are restored under the new names, match the manifest, and the existing databases are unchanged

#### Scenario: Name already in use

- **WHEN** a database with the chosen name already exists
- **THEN** the restore stops before writing anything and that database is unchanged
