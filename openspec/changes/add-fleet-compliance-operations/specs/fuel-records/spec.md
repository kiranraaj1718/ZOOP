## ADDED Requirements

### Requirement: Fuel and odometer records

Office users with `fleet.manage` SHALL be able to record fill-ups (date, quantity, cost, odometer) and odometer readings per bus. An odometer lower than the previous reading, or more than 2,000 km after the previous fill, SHALL be refused with an explanation. Analytics SHALL show measured consumption next to the estimate, each labelled.

#### Scenario: Lower odometer

- **WHEN** a fill-up is entered with an odometer below the last reading
- **THEN** it is refused and the last reading is shown
