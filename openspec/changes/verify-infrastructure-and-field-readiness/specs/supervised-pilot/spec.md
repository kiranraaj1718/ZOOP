## ADDED Requirements

### Requirement: Five stages in order

The Coimbatore pilot plan SHALL have five stages, in order:

1. stationary vehicle and phone checks;
2. empty-bus test drives, morning and evening;
3. simulated boarding and handover with adult volunteers;
4. emergency and network-failure drills with adults only;
5. a supervised limited student pilot.

#### Scenario: Stage order

- **WHEN** the owner plans the pilot
- **THEN** the plan lists the five stages in this order, each with its own date, people and equipment

### Requirement: Gates between stages

Each stage SHALL have an entry gate (preconditions and the approver) and an exit gate (measured criteria). A stage SHALL NOT start before the previous stage's exit gate is met and the owner has approved its start.

#### Scenario: Empty-bus drive with gaps

- **WHEN** stage 2 shows a tracking gap over 5 minutes while the bus moves
- **THEN** the exit gate is not met, stage 3 does not start, and the gap is recorded as an incident

### Requirement: Children are never put at risk

No drill SHALL involve children, and the plan SHALL NOT create an unsafe situation for anyone. Stage 5 SHALL start only after three things:

- the owner's and the school's written safety approval;
- the parents' written consent;
- a lawyer's confirmation of the items marked "needs confirmation" in `docs/22`.

#### Scenario: Drill planned with children on board

- **WHEN** a stage 4 drill would take place with a child on the bus
- **THEN** the plan forbids it, and the drill is moved to a trip with adults only

### Requirement: Preparation documents

The plan SHALL include the equipment list; instructions for the driver, attendant and office watcher, in English and Tamil drafts; the school's permission and the parents' consent forms; and the test-account plan.

#### Scenario: Attendant's instructions

- **WHEN** the attendant prepares for stage 3
- **THEN** a one-page instruction in English and Tamil says what to do at each stop, when the app fails, and whom to phone

### Requirement: Safety procedures independent of the app

The plan SHALL include independent emergency communication by phone, not by the app; the manual attendance fallback on paper; and the escalation contact sheet with names, roles and numbers.

#### Scenario: App down during a stage 5 trip

- **WHEN** the site is unreachable during a trip with children
- **THEN** the attendant continues on the paper list, the office watcher phones the school by the contact sheet, the trip completes by the school's usual procedure, and the incident is recorded

### Requirement: Records, success criteria and recovery

The plan SHALL include the GPS collection procedure with the session evidence report, the incident and near-miss record, measurable success criteria per stage, and rollback and recovery procedures for the site, the data and the trip.

#### Scenario: Stage 2 success criteria

- **WHEN** the empty-bus drives of stage 2 are complete
- **THEN** the plan's criteria are checked against the evidence reports, for example the share of intervals within 15 seconds, the longest gap and the ETA errors at each stop

### Requirement: Stop conditions

The pilot SHALL stop and fall back to the school's usual procedure when any of these happens:

- a child's status is wrong;
- the live map is blank for more than 5 minutes while the bus moves;
- an SOS or "no adult at the stop" alert does not reach the office within 60 seconds;
- the site is down;
- a driver or attendant asks to stop.

The pilot SHALL resume only after the cause is recorded and the owner approves.

#### Scenario: SOS drill not received

- **WHEN** a stage 4 SOS drill does not reach the office within 60 seconds
- **THEN** the pilot stops, stage 5 is not started, and the delivery report of the drill is attached to the incident

### Requirement: Pilot completion only with records

The pilot SHALL be reported complete only after the supervised activity has been performed and documented. Each trip needs its records: the attendance comparison, the GPS evidence report, the incidents, the ETA observations and feedback. Nothing beyond what was observed SHALL be claimed.

#### Scenario: Plan written, no trip run

- **WHEN** the plan and forms exist and no stage has been run
- **THEN** the final report shows the pilot as prepared, not performed
