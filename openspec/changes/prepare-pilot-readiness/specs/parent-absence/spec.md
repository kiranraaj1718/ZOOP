## ADDED Requirements

### Requirement: Parent absence notice

A parent SHALL be able to tell the school that a linked child will not travel on a service date, for the morning trip, the evening trip or both, up to 14 days ahead, with an optional reason of at most 200 characters. A parent SHALL be able to cancel a notice. Both SHALL be refused once the trip for that direction has started. Each notice and cancellation SHALL be audited (`absence.reported`, `absence.cancelled`). A notice SHALL NOT create an attendance record.

#### Scenario: Report for tomorrow morning

- **WHEN** a parent reports that their child will not travel tomorrow morning
- **THEN** the notice is saved, the parent sees it listed with "Cancel", and no attendance row exists for that child

#### Scenario: Too late

- **WHEN** a parent reports an absence for a morning trip that has already started
- **THEN** the request is refused with 409 and the message gives the school transport office phone number

#### Scenario: Not their child

- **WHEN** a parent sends a notice for a student not linked to them
- **THEN** the request is refused with 404 or 403, nothing is saved, and the refusal is audited

#### Scenario: Other city

- **WHEN** an office user working in Chennai lists absence notices
- **THEN** notices of Coimbatore schools are not returned

#### Scenario: Other roles

- **WHEN** a Student, Driver or Transport Staff member tries to create a notice
- **THEN** the request is refused with 403

### Requirement: Driver and office see notices

The driver's student list for a trip and the office Attendance page SHALL tag students with a valid notice for that date and direction as "Parent: not travelling", without the reason on the driver's screen. The driver SHALL be able to confirm all tagged students who have not boarded as absent in one action. That action records the existing `absent` mark with source `parent_notice`. The driver SHALL receive no notification about notices.

#### Scenario: One-tap confirmation

- **WHEN** two children on a trip have notices and the driver chooses "Confirm parent notices as absent"
- **THEN** both get an `absent` mark with source `parent_notice`, and their parents receive the existing "absent" notification

#### Scenario: Child boards anyway

- **WHEN** a tagged child boards before the driver confirms notices
- **THEN** boarding is recorded and that child is skipped by the confirmation

### Requirement: Transport office contact for families

Parents and students SHALL see their school's optional transport office phone, the school phone and the school email, from the school record, on Home and Live Tracking, as tappable links. When all are empty the card SHALL say to ask the school for the number. Driver personal phone numbers SHALL NOT be shown.

#### Scenario: Contact shown

- **WHEN** a parent whose child attends a school with a recorded phone opens Home
- **THEN** a "Transport office" card shows that phone as a `tel:` link
