## ADDED Requirements

### Requirement: Busy queries use their indexes

A query-plan check SHALL run `explain` on a fixed list of the busy queries:

- positions of a trip;
- latest positions;
- trips by date, status and bus;
- the delivery claim;
- notifications by user and by delivery state;
- open urgent incidents;
- predictions of a trip;
- sessions;
- the audit search.

It SHALL fail on a collection scan, or on more than 10 documents examined per document returned. It SHALL run on an isolated local database by default, and SHALL only read.

#### Scenario: An index is dropped by mistake

- **WHEN** the index used by the delivery claim is missing
- **THEN** the check fails and names the query and the plan it used

### Requirement: Read-only Atlas check

A read-only Atlas check SHALL verify:

- TLS, the replica set and the server version;
- that the connected user has no write privilege;
- the size of `bell` and `bell_sim` against 512 MB;
- the indexes and TTL settings against the code's definitions;
- the document counts.

It SHALL write nothing to any database, and SHALL never print the connection string.

#### Scenario: Run with the app's user instead of the read-only one

- **WHEN** the connected user can write
- **THEN** the check stops before reading anything else and says that a read-only user is required

### Requirement: Restore drill with recovery point and time

A restore drill SHALL take a backup and restore it only into a temporary `mongod`. It SHALL verify the restore against the backup's manifest and report the recovery point (the age of the newest good backup) and the recovery time (download, decrypt, restore and verify). It SHALL refuse any target that is not the temporary `mongod`. No test backup SHALL ever be restored over an existing live database.

#### Scenario: Target is the live database

- **WHEN** the drill is given the address of `bell`
- **THEN** it refuses before doing anything

#### Scenario: Weekly drill

- **WHEN** the drill completes
- **THEN** its report gives both times next to the owner's targets (proposed: 24 hours and 2 hours)

### Requirement: Procedures for data integrity

Written procedures SHALL cover transactions and rollback, concurrent writes, unique constraints, TTL indexes, schema compatibility with the previous code, and repeatable migrations. Each procedure SHALL name its target database.

#### Scenario: Migration run twice

- **WHEN** the migration procedure runs `prepare-database --apply` twice on an isolated copy
- **THEN** the second run changes nothing, and the procedure records both outputs

### Requirement: Procedures for access and connectivity

Written procedures SHALL cover least-privilege database users, TLS connections, network restrictions and connection recovery. Any Atlas change they need SHALL be marked as needing the owner's approval.

#### Scenario: Network list check

- **WHEN** the owner follows the network procedure in the Atlas interface
- **THEN** the procedure has them confirm that `0.0.0.0/0` is absent, and changes nothing without their approval

### Requirement: Procedures for backups and limits

Written procedures SHALL cover backup integrity, encrypted backup storage, restore verification, the recovery point and recovery time objectives, and the storage and performance limits of the cluster's tier.

#### Scenario: Storage limit

- **WHEN** the procedure reads the database sizes
- **THEN** it compares them with the tier's limit and the Status page's 70 % and 85 % alerts

### Requirement: Destructive tests isolated

Destructive tests SHALL run only on isolated local databases or a separate scratch cluster, never on `bell` or `bell_sim`, and never on the live Atlas cluster without the owner's explicit approval.

#### Scenario: Transaction rollback test

- **WHEN** the procedure tests a rolled-back transaction
- **THEN** it runs on an isolated local replica set, never on `bell` or `bell_sim`
