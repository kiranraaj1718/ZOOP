## ADDED Requirements

### Requirement: Capacity claims only from measured runs

The project SHALL claim a capacity only when a load run on the named environment met every acceptance figure: 0 lost positions, parent delivery p95 under 2 s and p99 under 5 s, API p95 under 500 ms, 0 cross-bus messages, and backend memory under 70 % of the limit. Scenarios and acceptance SHALL be committed before the first run. Failed runs SHALL be reported.

#### Scenario: Fifty buses fail

- **WHEN** scenario B exceeds the p99 delivery limit
- **THEN** the report states that 50 buses are not supported on this setup, with the figures, and no capacity above 20 buses is claimed

### Requirement: Load tests never touch application data

Load runs SHALL use a separate test database and SHALL NOT read or write `bell` or `bell_sim`.

#### Scenario: Wrong database configured

- **WHEN** the load script is started with a target database named `bell` or `bell_sim`
- **THEN** it refuses to run
