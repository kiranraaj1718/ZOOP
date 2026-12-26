## ADDED Requirements

### Requirement: Last known data offline, clearly labelled

Without a connection, the parent Home and Live pages and the office dashboard SHALL show their last successful data with "Offline – as of" and its time. A position shown that way SHALL be labelled "last seen" and SHALL NOT be shown as live or moving.

#### Scenario: Parent offline

- **WHEN** a parent opens Live Tracking without a connection
- **THEN** the last bus position is shown with "last seen 08:12" and the offline bar

#### Scenario: Parent Home and office dashboard without service

- **WHEN** the device goes offline or the service temporarily fails after a successful load
- **THEN** the last successful view stays visible with the time it was received and an offline warning
- **AND** without a previous successful load the page shows an unavailable state, never sample data or another scope's data

### Requirement: Read-only snapshots within one authenticated session

The client SHALL keep these snapshots in the active tab's memory only, scoped to the authenticated session, environment, user, school access, city and selected school. It SHALL clear them on logout, account or session replacement and loss of access. It SHALL discard late responses from a previous scope. Cached data SHALL NOT authorize actions, show a moving marker or present an old countdown as current.

#### Scenario: Access changes while a request is pending

- **WHEN** the session ends, an account or school changes, or access is denied
- **THEN** the prior view is unavailable in the new scope even when the earlier request finishes later

#### Scenario: A safety action while disconnected

- **WHEN** a previously received trip is displayed offline
- **THEN** the map is stationary with the time of the last position and actions such as reporting an absence are unavailable

### Requirement: Snapshot lifetime

Snapshots SHALL expire after at most twelve hours or at school midnight (India Standard Time), whichever comes first.

#### Scenario: A tab is left open overnight

- **WHEN** an offline tab resumes on the next school day
- **THEN** it shows no data from the previous day before revalidation

### Requirement: Refresh on reconnection

The client SHALL refresh automatically on reconnection and retry transient failures. A connection signal alone SHALL NOT make a stored position current. Resuming tracking requires a fresh authorized position or subscription response and the usual GPS age checks.

#### Scenario: Connection restored

- **WHEN** connectivity returns
- **THEN** the view requests current data without a page reload and replaces the snapshot only after a successful response
- **AND** older or out-of-scope updates cannot overwrite the refreshed view
