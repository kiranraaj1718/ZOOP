## ADDED Requirements

### Requirement: Open, ended and expired session views

The User Sessions page SHALL offer three views:

- **Open:** not revoked, and both expiry times in the future.
- **Ended:** revoked, showing the reason and who ended the session.
- **Expired:** not revoked, with an expiry time passed.

Each view SHALL show person, role, device, truncated network, start, last activity and end, newest activity first, with pagination. The status SHALL be derived from the stored times; no event SHALL be written when a session expires.

#### Scenario: Ended view

- **WHEN** a Super Admin ends one session of a driver and opens the Ended view
- **THEN** that session is listed with reason "ended by an administrator" and the administrator's name

#### Scenario: Expired view

- **WHEN** a session's idle expiry has passed without use
- **THEN** it appears in Expired, not in Open, and no audit entry was written for the expiry

### Requirement: Session history window stated

Session records SHALL be kept for 90 days after their final expiry, so ended and expired sessions stay listable for that period. The existing TTL index SHALL be changed in place without deleting or rewriting any document. The User Sessions page SHALL state the listing window and point to Audit Logs for the login and logout history.

#### Scenario: History window text

- **WHEN** a Super Admin opens the Ended or Expired view
- **THEN** the page shows the 90-day listing window and points to Audit Logs

#### Scenario: TTL changed without deletion

- **WHEN** the backend starts against a database whose session TTL is 7 days
- **THEN** the TTL becomes 90 days, and the number of session documents immediately after the change equals the number before it

### Requirement: Missing history shown honestly

Sessions and audit entries written before this change SHALL be shown with "Not recorded" for role or device. The values SHALL NOT be back-filled or derived from the user's current role.

#### Scenario: Old session

- **WHEN** a session from before the change has no device and its user has a role today
- **THEN** the list shows the device as "Not recorded" or "Unknown device" as stored, and the role recorded at the time, never today's role for an old audit entry

### Requirement: Session search and filters

Each session view SHALL be filterable by person (name or email search), role, device system (Android, iPhone, iPad, Windows, Mac, Linux) and date range of the last activity. Filters SHALL be combined with AND, and the page SHALL show the number of matches.

#### Scenario: Filter by role

- **WHEN** a Super Admin selects role "Driver" in the Open view
- **THEN** only open sessions of drivers are listed, with their count

#### Scenario: Not permitted

- **WHEN** any role without both `audit.read` and `users.manage` requests a session view with any filter
- **THEN** the request is refused with 403
