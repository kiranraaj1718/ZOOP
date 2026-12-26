## ADDED Requirements

### Requirement: Second factor for Super Admin

Super Admin accounts SHALL sign in with a password and a time-based one-time code (RFC 6238, 30 seconds, 6 digits) or a one-time recovery code. Codes SHALL count towards the login attempt limit, and a code SHALL NOT be accepted twice. Secrets SHALL be stored encrypted and recovery codes hashed. No code, secret or recovery code SHALL appear in logs, the audit log or exports.

#### Scenario: Correct code

- **WHEN** a Super Admin enters the right password and a valid code
- **THEN** a session is created and `auth.login` is audited with the second factor named

#### Scenario: Replayed code

- **WHEN** the same valid code is used a second time
- **THEN** the login is refused

#### Scenario: Recovery code

- **WHEN** a Super Admin uses a recovery code
- **THEN** the login succeeds, that code can never be used again, and the remaining count is shown

### Requirement: Enrolment before use

A Super Admin without a second factor SHALL be able to do nothing except enrol it. Transport Admin and Transport Staff MAY enrol one. Parents, students, drivers and attendants SHALL NOT be asked for one.

#### Scenario: First Super Admin login

- **WHEN** a Super Admin without a factor signs in
- **THEN** every request except enrolment is refused until a code has been confirmed

### Requirement: Secure password and factor recovery

Password recovery SHALL use single-use, hashed links valid for 24 hours, issued by an authorised office user, or self-service only when a recovery channel is configured. Issuing a link SHALL end the user's sessions and be audited. Only another Super Admin SHALL reset a Super Admin's password or second factor in the app. Recovery answers SHALL be identical whether or not the account exists.

#### Scenario: Super Admin resets self

- **WHEN** a Super Admin tries to reset their own second factor without a recovery code
- **THEN** the request is refused with 403

#### Scenario: Unknown account on self-service

- **WHEN** self-service recovery is requested for an address with no account
- **THEN** the response is the same as for an existing account, and nothing is sent

### Requirement: Console reset when only one Super Admin exists

When no other active Super Admin exists, the server console (`npm run create-admin -- --reset-second-factor --reason`, which needs access to the server and its database) SHALL be able to reset a Super Admin's second factor. The reset SHALL need a reason, end all of the account's sessions and be audited. It SHALL be refused while another active Super Admin can do it in the app.

#### Scenario: The only Super Admin lost the second factor

- **WHEN** the only active Super Admin has lost both the authenticator and the recovery codes
- **THEN** the server console resets the factor with a reason, all sessions end, the reset is audited, and the next login allows only enrolment

#### Scenario: Another Super Admin exists

- **WHEN** the console reset is run while a second active Super Admin exists
- **THEN** it is refused and nothing changes
