## ADDED Requirements

### Requirement: Login history entries carry role and device

Every new `auth.login` (success and failure), `auth.logout`, `auth.token_reused` and session-end entry SHALL store the role key of the account concerned (`actorRole`), when that account exists. It SHALL also store a device label of at most 60 characters derived from the browser (for example "Chrome on Windows"). The full user agent, the attempted password, tokens and token hashes SHALL NOT be stored.

#### Scenario: Logout

- **WHEN** a parent logs out
- **THEN** the `auth.logout` entry has `actorRole` `parent` and a device label, and the Audit Logs role filter "Parent" returns it

#### Scenario: Failed login for an existing account

- **WHEN** someone enters a wrong password for a Transport Admin account
- **THEN** an `auth.login` entry with outcome `failure`, reason `wrong password`, `actorRole` `transport_admin` and a device label is written, without the password

#### Scenario: Failed login for an unknown account

- **WHEN** someone tries an email address that has no account
- **THEN** an `auth.login` failure entry is written with no role and without the email address that was tried

### Requirement: Audit access stays with Super Admin

The audit log, its CSV export, per-user activity, the location-access log and every session view SHALL require `audit.read`, which only the Super Admin role holds by default. Every other role SHALL receive 403 `FORBIDDEN` from the API and the "No access" page in the app, and each refusal SHALL be recorded as `access.denied`.

#### Scenario: Other roles

- **WHEN** a Transport Admin, Transport Staff, Driver, Parent or Student requests `/api/v1/audit-logs`, `/api/v1/audit-logs/export`, `/api/v1/sessions` (any view) or `/api/v1/users/:id/activity`
- **THEN** each request is refused with 403 and the app shows "No access" on `/audit` and `/sessions`

#### Scenario: Retention shown

- **WHEN** a Super Admin opens Audit Logs
- **THEN** the page states the retention in force for new entries (for example "New entries are kept for 90 days")
