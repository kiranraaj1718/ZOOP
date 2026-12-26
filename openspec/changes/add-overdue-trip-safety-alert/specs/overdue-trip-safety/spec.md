## ADDED Requirements

### Requirement: Detect overdue active trips automatically

The safety sweep SHALL inspect every `in_progress` or `interrupted` trip whose `plannedEnd` plus the school's
configured `overdueGraceSeconds` (default 1200 s) has passed on the trip's clock, without depending on GPS
availability, and SHALL never modify attendance records or trip completion status.

#### Scenario: Running trip with children still onboard

- **WHEN** an `in_progress` or `interrupted` trip is past `plannedEnd + overdueGraceSeconds` and two boarded
  students have no drop-off record
- **THEN** the system creates one urgent `unaccounted_student` incident per child (deduplicated by `requestKey`),
  alerts the school's responders with stored audience, escalates if unacknowledged or not delivered, and leaves the
  trip status and attendance rows unchanged

#### Scenario: GPS failure does not suppress detection

- **WHEN** an overdue active trip has no `LatestPosition` or a stale/offline GPS signal
- **THEN** `sweepOverdueTrips` still detects the overdue trip and raises the safety alert independently of
  `sweepSignals`

#### Scenario: Completed, cancelled, or closed trips are skipped

- **WHEN** a trip has status `completed`, `cancelled`, or `closed` past `plannedEnd + overdueGraceSeconds`
- **THEN** no new overdue alert or incident is created

### Requirement: Handle missing and uncertain attendance safely

When an overdue active trip has no recorded boarded-without-drop-off students, the system SHALL distinguish
missing attendance and uncertain attendance from a confirmed empty bus and raise an urgent escalating
`overdue_unverified` incident without fabricating attendance records or assuming children are accounted for.

#### Scenario: Zero attendance records when students were expected

- **WHEN** an overdue active trip has `studentIds.length > 0` and zero `Attendance` documents
- **THEN** the system creates one urgent `overdue_unverified` incident (deduplicated by `requestKey`), alerts the
  school's responders, escalates if unacknowledged or not delivered, and leaves attendance untouched; if a
  boarded-without-drop-off record arrives later via offline sync, the next sweep still raises `unaccounted_student`

#### Scenario: Uncertain attendance row

- **WHEN** an overdue active trip contains an attendance row with `droppedOff` recorded and `boarded` missing
- **THEN** the system creates one urgent `overdue_unverified` incident reporting uncertain attendance, escalates
  if unresolved, and does not alter the attendance row

#### Scenario: All boarded children dropped off

- **WHEN** an overdue active trip has recorded attendance and zero unaccounted or uncertain children
- **THEN** the system sends one deduplicated `trip_overdue` alert reminding the office to confirm physical bus
  inspection and manually complete the trip

### Requirement: Deduplication, restart recovery, and recipient isolation

Overdue alerts and incidents SHALL be deduplicated across repeated sweeps and concurrent servers, recover cleanly
after a crash, and preserve school isolation and delivery-time audience revalidation on every channel.

#### Scenario: Repeated sweeps and concurrent execution

- **WHEN** the safety sweep runs multiple times or concurrently for the same overdue trip
- **THEN** at most one `unaccounted_student` incident per child and at most one `trip_overdue` alert per trip are
  created

#### Scenario: Crash between incident creation and notification

- **WHEN** an `unaccounted_student` incident was stored without notifications before a restart
- **THEN** the next `sweepIncidents` round raises notifications for the existing incident without creating a
  duplicate incident

#### Scenario: Revoked access before delivery

- **WHEN** a recipient loses school assignment, permission, or active status after an overdue alert is queued
- **THEN** `notificationAccess.withdrawnReason` withholds delivery across socket, push, email, and SMS

### Requirement: Manual completion and physical inspection stay mandatory

The platform SHALL keep trip completion manual and require physical bus inspection and attendant confirmation
even after an overdue alert is acknowledged or resolved.

#### Scenario: Resolving an overdue alert leaves the trip running

- **WHEN** an office user acknowledges and resolves an overdue `unaccounted_student` incident
- **THEN** the trip remains in `in_progress` or `interrupted` until manually completed with every child accounted
  for or closed under an authorised exception
