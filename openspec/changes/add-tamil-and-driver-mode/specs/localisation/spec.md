## ADDED Requirements

### Requirement: English and Tamil for every role

Every screen of every role, every error message and every notification SHALL be available in English and Tamil. A user SHALL be able to choose the language on the login page and in their account. The choice SHALL be stored on the user. A string without a Tamil translation SHALL fall back to English. While translations are not reviewed by a native speaker, the app SHALL say that the Tamil texts are a draft, and every Tamil text SHALL be listed with its review state.

#### Scenario: Parent chooses Tamil

- **WHEN** a parent switches to Tamil
- **THEN** their screens and later notifications are in Tamil, and times use `ta-IN` formatting with Western digits

#### Scenario: Untranslated string

- **WHEN** a key has no reviewed Tamil text
- **THEN** the English text is shown
