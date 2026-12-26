## ADDED Requirements

### Requirement: Labelled trace format

GPS traces SHALL use the `zoop-gps-trace` v1 format, defined as a JSON schema: JSON Lines, a header with a mandatory `label` of `synthetic` or `field`, then events. The events are fixes, network states (online, offline, slow with a delay) and restarts (queue kept or lost). Only `synthetic` traces SHALL be committed to Git. A test SHALL fail on any committed trace that is not labelled `synthetic`.

#### Scenario: A field trace added to the repository

- **WHEN** a file under `datasets/gps/` has the label `field`
- **THEN** the repository test fails and names the file

### Requirement: Reproducible synthetic scenarios

Seeded generators SHALL produce these scenarios along a Coimbatore demo route:

- normal urban driving and congestion;
- weak GPS and delayed updates;
- intermittent network and long offline periods;
- out-of-order updates and duplicate messages;
- a device restart, GPS drift and reconnection bursts.

The same seed SHALL produce the same file.

#### Scenario: Regenerated scenario

- **WHEN** a scenario is generated twice with the same seed
- **THEN** both files are byte for byte identical

### Requirement: Replay through the real API

A replayer SHALL send a trace through the real positions API as a simulated driver. It SHALL apply the app's queue rules (event IDs, batches of 100, oldest first) and the trace's network events, at a chosen speed. It SHALL refuse any target other than the simulation environment.

#### Scenario: Long offline period replayed

- **WHEN** a trace with 30 minutes offline is replayed
- **THEN** the positions of that period are sent after reconnection, oldest first, in batches of at most 100

### Requirement: Checked expectations

A checker SHALL compare the server's answers and stored positions with each scenario's expectations: every event ID stored once, duplicates answered as duplicates, the latest position moving only forward, and no gap beyond what the trace explains. Expectations about drift and mock locations SHALL follow Window 1's plausibility and spoofing rules as recorded, and the checker SHALL NOT invent them. The replay SHALL be usable for regression and performance tests.

#### Scenario: Duplicate messages scenario

- **WHEN** the duplicates scenario is replayed
- **THEN** each event ID is stored once and every repeated send is answered `duplicate`

### Requirement: Privacy-preserving real recordings

Real trips SHALL be exported only with relative times and with no IDs or names. The export SHALL be encrypted and stored outside Git, and deleted after 90 days unless the owner decides otherwise. No identifiable student information SHALL appear in any trace.

#### Scenario: Export of a pilot trip

- **WHEN** a pilot trip is exported for replay
- **THEN** the file holds times relative to the start, no trip, bus, driver or student IDs, and is encrypted in `.data/field/`
