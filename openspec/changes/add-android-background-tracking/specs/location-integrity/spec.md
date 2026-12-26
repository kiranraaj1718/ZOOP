## ADDED Requirements

### Requirement: Mock locations are marked, not hidden

When the device reports a point from a mock location provider, the system SHALL store the point with `mock: true` and show "Location may be simulated" on the office trip and live views. Parents SHALL NOT see the flag. The point SHALL still pass the existing plausibility rules.

#### Scenario: Mock location app active

- **WHEN** a driver's phone sends points flagged as mock
- **THEN** they are stored with `mock: true`, and the office sees the warning on that trip
