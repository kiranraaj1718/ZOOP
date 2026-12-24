## ADDED Requirements

### Requirement: Attendant role and assignment

The system SHALL support attendants assigned to a bus by default and changeable for a single trip, with the change audited. An attendant SHALL see only the trips they are assigned to and SHALL be able to record attendance and handover only. When a trip has no attendant, the office SHALL see "No attendant". If the school setting says so, the trip SHALL NOT start.

#### Scenario: Attendant scope

- **WHEN** an attendant opens a trip they are not assigned to
- **THEN** access is refused with 404

#### Scenario: Blocking setting

- **WHEN** a school requires an attendant and a trip has none
- **THEN** the driver cannot start the trip, and the message says why

### Requirement: Handover at drop-off

At each evening drop-off the attendant or driver SHALL record "handed to parent or guardian", "handed to authorised person" (with a name) or "no adult at stop". "No adult at stop" SHALL keep the child marked on the bus and send an attention alert to the office.

#### Scenario: No adult at the stop

- **WHEN** the attendant records "no adult at stop" for a child
- **THEN** the child stays boarded, and the office is alerted with the stop and time
