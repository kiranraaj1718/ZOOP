## ADDED Requirements

### Requirement: Service status history

The system SHALL record the state of the database, cache, routing, AI service, notification dispatcher and backup job every minute and keep it for 7 days. A Super Admin status page SHALL show the current state and each change with its time. Only users with `audit.read` SHALL see it.

#### Scenario: Routing went down

- **WHEN** OSRM is unreachable for 10 minutes
- **THEN** the status page shows routing "down" from the first failed check and "up" from the first good one

#### Scenario: Transport Admin

- **WHEN** a Transport Admin opens the status page address
- **THEN** access is refused
