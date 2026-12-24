## ADDED Requirements

### Requirement: Registered switch rule for the ETA model

The ETA model SHALL become the default only when real-trip results meet the rule registered before the pilot: lower MAE than the baseline on at least 12 real service days, a 95 % interval of the daily difference that excludes zero, and no higher error for estimates more than 15 minutes ahead. Otherwise the baseline SHALL remain the default.

#### Scenario: Not enough days

- **WHEN** only 8 real service days exist
- **THEN** the report says the rule cannot be judged yet, and the baseline stays

### Requirement: Real and synthetic results kept apart

Reports and the AI Performance page SHALL show real-trip and synthetic results in separate, labelled sections and SHALL NOT combine them in one figure.

#### Scenario: Viewing AI performance

- **WHEN** an office user opens AI Performance after the pilot
- **THEN** real-trip results and simulated results appear under separate headings
