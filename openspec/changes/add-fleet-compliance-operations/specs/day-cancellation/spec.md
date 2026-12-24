## ADDED Requirements

### Requirement: Cancel a whole day

Office users with `trips.manage` SHALL be able to cancel all trips of a school, or chosen routes, on a date with one reason. Each affected family SHALL receive one notice per child for that day. The action SHALL be audited and SHALL be undoable until the first trip of that day starts.

#### Scenario: Rain holiday

- **WHEN** the office cancels tomorrow for a school with a morning and an evening trip per child
- **THEN** every trip of that school tomorrow is cancelled, and each parent gets one notice per child
