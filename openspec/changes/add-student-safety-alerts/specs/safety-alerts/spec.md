## ADDED Requirements

### Requirement: Urgent alerts reach designated responders

The system SHALL treat `sos`, `accident`, `medical`, `unaccounted_student` and `wrong_bus` as urgent and SHALL deliver them to the transport responders of the trip's school, or to every office user of that school when none is designated. Recipients SHALL see a persistent banner until one of them acknowledges the alert. Acknowledgement SHALL be audited.

#### Scenario: Driver reports an accident

- **WHEN** a driver reports an accident on a running trip
- **THEN** each responder of that school receives an urgent notification within 5 seconds, and the banner stays until acknowledged

#### Scenario: Other school

- **WHEN** an SOS is raised on a bus of school A
- **THEN** office users who work only for school B receive nothing

### Requirement: Escalation to school officials

When an urgent alert is not acknowledged within the school's `escalateAfterSeconds` (default 120), the system SHALL notify the school officials once and record the step. When it is still not acknowledged after the same period again, the system SHALL notify Super Admin users once.

#### Scenario: Nobody acknowledges

- **WHEN** an SOS stays unacknowledged for 120 seconds
- **THEN** the school officials are notified once, and the incident shows the escalation with its time

### Requirement: One-tap SOS

The driver trip screen SHALL offer an SOS control that needs a 2-second press and works while the bus is moving. It SHALL record the last known position. Without a connection it SHALL queue the SOS with an idempotency key and immediately show call buttons for the transport office and 112.

#### Scenario: Offline SOS

- **WHEN** a driver holds SOS while the phone is offline
- **THEN** the call buttons are shown at once, and the SOS is stored once when the connection returns

### Requirement: GPS loss and offline alerts

The system SHALL notify office users of `gps_lost` when no position arrives for `gpsLostAfterSeconds` (default 120) while the phone is in contact, and of `offline` when there is no contact for `offlineAfterSeconds` (default 300). Each SHALL fire once per episode with a stable event ID and SHALL report recovery. The system SHALL NOT create, interpolate or move positions to hide a loss.

#### Scenario: Phone goes silent

- **WHEN** a running trip's phone stops sending anything
- **THEN** the office gets "GPS lost" after 2 minutes and "Phone offline" after 5 minutes, each once

#### Scenario: Restart during an episode

- **WHEN** the backend restarts while a trip is already reported offline
- **THEN** no second offline alert is sent for the same episode

### Requirement: Speeding only with a verified limit

Speeding alerts SHALL be off for a school until an office user sets `speedLimitKmh`. When set, the system SHALL notify office users when readings exceed it for at least 3 consecutive readings or 30 seconds, ignoring readings less accurate than the configured maximum, once per episode.

#### Scenario: No limit set

- **WHEN** a bus of a school without a speed limit reports 70 km/h
- **THEN** no speeding alert is raised

#### Scenario: Exactly at the limit

- **WHEN** the bus reports exactly the configured limit
- **THEN** no speeding alert is raised

### Requirement: Prolonged stop alert

The system SHALL notify office users when a bus stays inside a planned point longer than the larger of 3 times its dwell and 300 seconds, once per stop.

#### Scenario: Long wait at a stop

- **WHEN** a bus waits 6 minutes at a stop with a 30-second dwell
- **THEN** the office receives one prolonged-stop alert

### Requirement: Families are not alarmed by attention alerts

Parents SHALL NOT receive `gps_lost`, `offline`, `speeding` or `prolonged_stop` notifications; they see the existing honest tracking state instead.

#### Scenario: Speeding on a child's bus

- **WHEN** the office receives a speeding alert for a bus
- **THEN** no parent notification is created for it

### Requirement: Wrong-bus report

A scan of a valid transport card for a student not on the trip SHALL create a `wrong_bus` urgent alert to the school's responders that names the student's assigned bus for that direction, if any. The driver SHALL see an instruction to keep the child with them and wait for the office.

#### Scenario: Child boards the wrong bus

- **WHEN** a driver scans the card of a student allocated to another bus
- **THEN** the scan is refused, the office gets an urgent alert naming both buses, and no attendance row is created

### Requirement: Incident information stays within the school

Child safety incidents SHALL be sent and shown only to people responsible for that school: its designated responders and officials, office users assigned to that school, and Super Admin. Office users assigned only to other schools, and staff of other cities, SHALL NOT receive or open them.

#### Scenario: Fallback without responders

- **WHEN** a school has no responders and an urgent incident is raised
- **THEN** it goes to office users assigned to that school with tracking or trip rights, or to Super Admin when there are none, and never to users assigned only to other schools

#### Scenario: Direct API access from another school

- **WHEN** an office user assigned only to another school lists, opens, acknowledges, resolves or closes by exception a trip or incident of this school
- **THEN** the server answers 404

### Requirement: SOS stages shown honestly

The SOS screen SHALL show separately whether the SOS is only on the phone, received by the server, delivered to how many office people, and acknowledged by a person. An SOS not yet received SHALL say that nobody has been contacted.

#### Scenario: Offline SOS

- **WHEN** the driver holds SOS without a connection
- **THEN** the screen says the SOS is not sent and nobody has been contacted yet, and shows the emergency numbers

#### Scenario: Restart before notices

- **WHEN** the server stops after saving an urgent incident but before writing its notices
- **THEN** the next safety check raises it again, once
