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
