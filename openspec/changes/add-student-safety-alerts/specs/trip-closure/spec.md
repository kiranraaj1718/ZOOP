## ADDED Requirements

### Requirement: Normal completion is blocked while a child is unaccounted

Completing a trip, by the driver or the office, SHALL be refused with 409 `UNACCOUNTED` and the list of children while any student has `boarded` without `droppedOff`. A child the driver marks "still on bus" SHALL raise an `unaccounted_student` urgent alert, and the trip SHALL stay running.

#### Scenario: Child not marked off

- **WHEN** a driver completes a trip with one child boarded and not marked off
- **THEN** the request is refused, and the screen lists that child with "Got off" and "Still on bus"

#### Scenario: Office tries normal completion

- **WHEN** a Transport Admin uses normal completion on the same trip
- **THEN** the request is refused in the same way

### Requirement: Strictly authorised closure exception

Only a user with `trips.close_exception` SHALL be able to close a trip with unaccounted children. They SHALL give an outcome (`handed_to_school`, `collected_by_parent`, `recorded_in_error` or `other`) and a reason of 10 to 300 characters for exactly each unaccounted child. The closure SHALL be audited with the reasons, SHALL escalate an `unaccounted_student` incident per child to the school officials, and SHALL NOT change the attendance rows.

#### Scenario: Missing reason

- **WHEN** an authorised user closes by exception without a reason for one child
- **THEN** the request is refused with 400, and the trip stays running

#### Scenario: Not authorised

- **WHEN** a Transport Staff user or a driver calls the exception endpoint
- **THEN** the request is refused with 403, and the refusal is audited

#### Scenario: Authorised exception

- **WHEN** a Transport Admin closes with "handed to school" and a reason for the one child
- **THEN** the trip shows "Closed by exception", the attendance row still has no drop-off, the officials are notified, and the audit entry holds the reason

### Requirement: Offline attendance is not discarded

Attendance marks queued on the driver's phone SHALL be accepted for up to 24 hours after trip completion, stored with `source: offline_late` and audited. Completing a trip without waiting SHALL NOT delete queued marks.

#### Scenario: Marks arrive after completion

- **WHEN** a phone reconnects 30 minutes after completion and sends two queued drop-off marks
- **THEN** both are stored with `offline_late`

### Requirement: Closure by exception keeps the incident open

A closure by exception SHALL NOT change attendance, SHALL NOT record a drop-off, SHALL NOT tell an unaccounted child's family that the trip completed, and SHALL leave the incident active until a person resolves it with a written resolution.

#### Scenario: Closed by exception

- **WHEN** an authorised user closes a trip by exception
- **THEN** attendance is unchanged, the unaccounted family gets no completion notice, and the incident stays in the active list

#### Scenario: Resolve without explanation

- **WHEN** someone resolves an urgent incident with fewer than 10 characters of resolution
- **THEN** the server answers 400 `RESOLUTION_REQUIRED`

### Requirement: Reviewed grant of the exception permission

Existing roles SHALL NOT gain `trips.close_exception` automatically. The Roles page SHALL list new default permissions that a stored role lacks, and granting this permission SHALL require a reason of at least 10 characters, which is audited.

#### Scenario: Grant without reason

- **WHEN** a Super Admin adds `trips.close_exception` to a role without a reason
- **THEN** the server answers 400 `REASON_REQUIRED`

### Requirement: Administrative closure of abandoned trips

A user with `trips.close_admin` SHALL be able to close an abandoned trip (its day is over, or nothing happened on it for an hour) with a written reason. The trip SHALL get the status `closed`, which reports, on-time figures and the ETA model SHALL NOT count as completed. Attendance, positions and history SHALL be kept, bus and driver released, and the audit SHALL record person, time, reason and notification decision.

#### Scenario: Trip still in use

- **WHEN** the trip changed or sent a position during the last hour and its day is not over
- **THEN** the server answers 409 `TRIP_STILL_ACTIVE`

#### Scenario: Other school

- **WHEN** an office user assigned only to another school closes the trip
- **THEN** the server answers 404

### Requirement: Administrative closure keeps the safety rules

An administrative closure SHALL apply the rules of the closure by exception: each child who boarded without a drop-off needs an outcome and a reason and becomes an urgent incident; open urgent incidents stay open and need confirmation. Families SHALL NOT be told the trip completed. Notifications SHALL be held back only for trips in the simulation data.

#### Scenario: Child without a drop-off

- **WHEN** a boarded child has no drop-off and no outcome is given
- **THEN** the server answers 400 `CHILDREN_MISMATCH`; with outcomes, each child becomes an urgent incident that is raised, escalated and stays open

#### Scenario: Holding back notifications

- **WHEN** notifications are to be held back for a trip in the real data
- **THEN** the server answers 403 `SUPPRESSION_NOT_ALLOWED`; in the simulation data the incidents are recorded open but nobody is alerted and they never escalate
