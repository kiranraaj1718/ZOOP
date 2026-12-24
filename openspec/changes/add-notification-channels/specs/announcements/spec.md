## ADDED Requirements

### Requirement: Office announcements to a scope

Users with `notifications.send` SHALL be able to send an announcement of at most 500 characters to the parents and students of a school, a route or a direction, now or at a set time. Each recipient SHALL receive it once. Sending SHALL be audited and limited to 10 a day per school. Recipients SHALL be resolved only within the sender's city and schools.

#### Scenario: Rain holiday

- **WHEN** a Transport Admin announces "No buses tomorrow" to their school
- **THEN** every parent and student of that school receives it once, and no other school's families do
