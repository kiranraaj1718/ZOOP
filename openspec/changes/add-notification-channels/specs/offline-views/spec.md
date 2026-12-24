## ADDED Requirements

### Requirement: Last known data offline, clearly labelled

Without a connection, the parent Home and Live pages and the office dashboard SHALL show their last successful data with "Offline – as of" and its time. A position shown that way SHALL be labelled "last seen" and SHALL NOT be shown as live or moving.

#### Scenario: Parent offline

- **WHEN** a parent opens Live Tracking without a connection
- **THEN** the last bus position is shown with "last seen 08:12" and the offline bar
