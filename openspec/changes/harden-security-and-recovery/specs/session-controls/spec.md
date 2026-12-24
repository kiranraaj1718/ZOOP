## ADDED Requirements

### Requirement: Idle timeout and session limit

Office sessions SHALL end when unused for `SESSION_IDLE_MINUTES` (default 30). A user SHALL have at most 5 open sessions; the oldest beyond that SHALL end with the reason `session_limit`, audited. All of a user's sessions SHALL end when their password or second factor changes.

#### Scenario: Idle office session

- **WHEN** a Transport Admin's session is unused for 31 minutes
- **THEN** the next refresh is refused, and the user signs in again

#### Scenario: Sixth login

- **WHEN** a user with 5 open sessions signs in again
- **THEN** the oldest session ends, and the audit records `session_limit`

### Requirement: New sign-in notice

When a successful login comes from a device label not seen in the user's last 20 sessions, the system SHALL notify that user in the app with the device label and time.

#### Scenario: New phone

- **WHEN** a parent signs in on a new phone
- **THEN** they see "New sign-in: Chrome on Android" with the time
