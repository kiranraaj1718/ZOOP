## ADDED Requirements

### Requirement: Untrusted positions are never shown as live

The system SHALL treat a GPS point as untrusted when Android reports it as a mock location, or when the same position repeats at least 3 times while the reported speed is at least 5 m/s. An untrusted point SHALL be stored in the trip history with its reasons and SHALL NOT become the current position, change arrival estimates or be shown to parents or students.

#### Scenario: Mock location during a trip

- **WHEN** the driver's phone sends a point marked as a mock location
- **THEN** the point is stored as untrusted, families keep seeing the last trusted position with its age, and the phone receives `late` with `trust: untrusted`

#### Scenario: Offline batch of clean points

- **WHEN** the phone sends 30 queued clean points after a network outage
- **THEN** all of them are accepted as before

### Requirement: One alert per untrusted episode

The system SHALL notify the office once when an untrusted episode starts and once when trust returns after 3 clean points spanning at least 30 seconds, and SHALL record both in the audit log.

#### Scenario: Mock location switched on and off repeatedly

- **WHEN** the phone sends mock and clean points alternately within 30 seconds
- **THEN** the office receives one "Bus location not trusted" alert and no recovery alert

### Requirement: Trust returns only on real evidence

The system SHALL count a clean point towards the end of an untrusted episode only when it is stored for the first time, is newer than the previous evidence, is as accurate as a live position must be, and is a plausible movement. Any other clean point SHALL restart the count. Trust SHALL return only when the completing point is stored as the live position.

#### Scenario: Inaccurate readings after a mock fix

- **WHEN** a mock fix is followed by three clean readings with 999 m error over 40 seconds
- **THEN** trust stays off, the bus does not move, no stop is marked, no estimate is made and no recovery notice or audit is written

### Requirement: A point sent again uses its stored copy

The system SHALL move the bus with a point sent again only by its stored copy, and only when that copy was stored as live and is newer than the current position.

#### Scenario: Point sent again with other values

- **WHEN** a point stored as live by an interrupted request is sent again with a different location
- **THEN** it is answered `duplicate` and the current position becomes the stored copy, never the values sent again

### Requirement: Tracking that stays unreliable is escalated

The system SHALL keep untrusted-position alerts normal. When an untrusted episode lasts longer than the school's `untrustedEscalateAfterSeconds` (default 300), or GPS is lost or the phone offline longer than its `signalEscalateAfterSeconds` (default 600), the system SHALL send one normal `tracking_unreliable` notification per episode and reason to the school's responders, else its assigned staff, else Super Admin, and SHALL audit it.

#### Scenario: Mock location left on

- **WHEN** a trip's positions have been untrusted for longer than the school's threshold
- **THEN** the school's responders receive one "Bus tracking still unreliable" notification, parents receive nothing, and later sweeps send no repeat
