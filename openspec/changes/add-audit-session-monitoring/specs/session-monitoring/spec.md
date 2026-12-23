## ADDED Requirements

### Requirement: Active session overview

Users holding both `audit.read` and `users.manage` SHALL be able to list the sessions of the environment that are neither revoked nor past their idle end, with person, role, browser, truncated network, start, last activity and end, ordered by last activity and paginated, together with counts of active sessions and of successful and failed logins in the last 24 hours and 7 days. The overview SHALL describe last activity, not whether a person is online.

#### Scenario: List

- **WHEN** a Super Admin opens User Sessions
- **THEN** every unrevoked, unexpired session is listed once with its person and role, and revoked or expired sessions are not listed

#### Scenario: Counts

- **WHEN** there were 3 successful and 2 failed logins in the last 24 hours
- **THEN** the overview reports 3 successful and 2 failed logins for 24 hours

#### Scenario: Not permitted

- **WHEN** a user without `users.manage` or `audit.read` requests the overview
- **THEN** the request is refused with 403

### Requirement: Single session revocation

An administrator who may manage a user SHALL be able to end one of that user's sessions. The session SHALL stop working at once, its open real-time connections SHALL close, and a `user.session_ended` audit entry SHALL record who ended which person's session.

#### Scenario: Revoke

- **WHEN** a Transport Admin ends one session of a driver
- **THEN** that session's refresh and access are refused afterwards, the driver's other sessions keep working, and the audit entry is written

#### Scenario: Higher role

- **WHEN** a Transport Admin tries to end a Super Admin's session
- **THEN** the request is refused with 403 and the session stays active

### Requirement: Session network

New sessions SHALL store the truncated network of the login (IPv4 `/24`, IPv6 first three groups), never the full address.

#### Scenario: Login from 203.0.113.45

- **WHEN** a user logs in from 203.0.113.45
- **THEN** the session's network is `203.0.113.0`
