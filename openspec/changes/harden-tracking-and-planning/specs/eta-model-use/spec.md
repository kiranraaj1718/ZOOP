## ADDED Requirements

### Requirement: Model used only within its trusted horizon

The system SHALL use an active ETA model for a stop only as far ahead as the model's registered test shows a lower MAE than the baseline in every look-ahead band from the nearest. Further stops SHALL use the baseline, and no stop SHALL be shown before an earlier one. A model without test bands SHALL be used for every stop.

#### Scenario: Model better only up to 15 minutes

- **WHEN** the active model beats the baseline at 0-5 and 5-15 minutes but not beyond
- **THEN** stops up to 15 minutes ahead use the model, later stops use the baseline, and the AI performance page shows the 15-minute limit

### Requirement: Every estimated stop records its method

The system SHALL record on every estimated stop whether the model or the baseline gave its time, in the current position and in every stored estimate, and SHALL count each stop under its own method when it compares methods.

#### Scenario: Baseline past the horizon

- **WHEN** the model is trusted for 900 seconds and gives [90, 1200] while the baseline gives [100, 1300]
- **THEN** the times [90, 1300] are stored with the methods [model, baseline], and the second stop is counted as the baseline's

### Requirement: Live accuracy counts only real forecasts

The system SHALL count an estimate towards the live accuracy figures only when it was made and based on a position strictly before the arrival it is compared with, and SHALL NOT count comparison copies that were never shown.

#### Scenario: Forecasts around one arrival

- **WHEN** estimates of one stop were made 60 seconds before, exactly at and 30 seconds after its arrival
- **THEN** only the one made 60 seconds before is counted, under the method that gave that stop's time

### Requirement: Live accuracy attributes each stop as the field benchmark does

The system SHALL count each estimated stop under its own method when the estimate records methods per stop, SHALL use the estimate's method only when no stop records one, and SHALL leave out and count as unknown any stop whose method is missing from a partly annotated estimate or is neither model nor baseline.

#### Scenario: Partly annotated estimate

- **WHEN** an estimate made by the model records "baseline" for one stop and no method for another
- **THEN** the first stop counts as baseline and the second is left out of both figures and counted as unknown
