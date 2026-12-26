## ADDED Requirements

### Requirement: Large, simple driver controls

Driver screens SHALL use touch targets of at least 56 by 56 CSS pixels and text of at least 18 px, show one primary action at a time, and label every icon with words. Problem reports SHALL be possible with one preset tap, with typing optional.

#### Scenario: Report a breakdown

- **WHEN** a driver taps "Problem" and then "Breakdown"
- **THEN** the report is sent with no typing needed

### Requirement: Moving guard

While GPS speed has been above 10 km/h for 10 seconds, the driver screens SHALL disable every action except SOS, Emergency and "I've stopped", showing "Stop the bus to use this". The guard SHALL lift after 10 seconds below 3 km/h. SOS SHALL never be blocked.

#### Scenario: Attendance while moving

- **WHEN** the bus moves at 30 km/h and the driver taps "Mark absent"
- **THEN** nothing is recorded, and the message asks them to stop

#### Scenario: SOS while moving

- **WHEN** the bus moves at 50 km/h and the driver holds SOS
- **THEN** the SOS is sent
