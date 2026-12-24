# Change: Harden security and recovery for a real pilot

## Why

The audit of 24 December 2026 (`docs/21-product-audit-and-improvement-plan.md`, X-01, X-02, X-06, X-07, X-08, B-01, B-02, R-02) found:

- **X-01:** Super Admin has no second factor.
- **X-02:** The backend trusts forwarded addresses only from loopback (`backend/src/app.js:14`). Behind Railway's proxy, login limits would count all clients as one and the audit would record the proxy's network.
- **X-06:** The production Content Security Policy is helmet's default and has not been verified with map tiles and the served frontend.
- **X-07:** There is no privacy notice or consent record, although the DPDP Rules 2025 apply from about May 2027.
- **X-08:** Python dependencies are not audited.
- **B-01:** Atlas M0 has no automatic backups, and `npm run backup` is run by hand from the developer computer.
- **B-02:** The storage report is manual.
- **R-02:** There is no monitoring or alert when a service goes down.

## Owner decisions (24 December 2026)

- **Required:** Super Admin two-factor authentication, secure password recovery, session controls, secure Atlas connectivity and Railway-compatible rate limiting.
- **Backups:** daily encrypted backups, storage monitoring and restore verification. A backup storage option is recommended first (`design.md`), and no cloud resource is configured until the owner chooses one. Until then the encrypted backups go to a local folder outside the repository.
- **Legal check:** the Tamil Nadu school transport rules and the Indian data protection requirements are checked against authoritative sources before pilot readiness is declared (`docs/22-legal-verification.md`). A lawyer's confirmation is still recommended.
- **No paid service** is bought or activated.

## What Changes

- **TOTP second factor:**
  - RFC 6238, 30 s, 6 digits; the secret is encrypted with a key from the environment; 10 one-time recovery codes, stored hashed.
  - Required for Super Admin, optional for other office roles, never for parents or students.
  - Enrolment, use and reset are audited. A Super Admin can reset another user's factor, never their own without a recovery code.
- **Secure password recovery:**
  - Self-service "Forgot password" is offered only when a recovery channel is configured (the email or SMS adapter, disabled by default).
  - Otherwise recovery stays office-assisted: an authorised office user issues the existing one-time link (24 h, single use, hashed). Issuing it ends all the user's sessions and is audited, and the link is shown once.
  - A Super Admin recovers with a recovery code. Only another Super Admin can reset a Super Admin's password or second factor, and a Super Admin can never do it for their own account.
  - Every recovery path gives the same answer whether or not the account exists.
- **Session controls:**
  - An idle timeout (`SESSION_IDLE_MINUTES`, default 30 for office roles; drivers and parents keep their longer sessions).
  - At most 5 open sessions per user; the oldest ends first, and the ending is audited.
  - All sessions end on a password change or a second-factor reset.
  - Users see a "New sign-in" notice in the app when their account signs in from a new device label.
- **Secure Atlas connectivity:**
  - Production refuses a MongoDB connection string without TLS, or one that uses a database user with admin roles (checked at start with `connectionStatus`).
  - Documented least-privilege users per environment and the static-IP allow-list.
- **Proxy trust and rate limiting (Railway-compatible):** a `TRUST_PROXY` setting (hop count or list). Production refuses to start without it. Tests check that limits and the audit use the client address. The general API limiter keys on the client address or the signed-in user and counts per instance (one instance is planned); the login attempt limiter keeps its counts in MongoDB, so a restart does not reset them.
- **CSP:** an explicit policy for self, the tile server, the Socket.IO origin and blob workers. It is checked by a browser run in production mode, with 0 CSP violations.
- **Backups:**
  - A daily backup job (`npm run backup -- --scheduled`) runs as a Railway cron service. It encrypts with a key held outside the backup and uploads to the owner's chosen storage, keeping 14 dailies and 8 weeklies.
  - A weekly automated `restore-check` restores into a scratch database and compares counts and `_id` hashes.
  - The result of each run is stored. On failure or a missed run, Super Admin is alerted.
- **Storage alert:** a daily storage check alerts Super Admin at 70 % and 85 % of `STORAGE_QUOTA_MB` (default 512).
- **Service status:**
  - A Super Admin "System status" page shows the last 7 days of health checks every minute (database, cache, routing, AI, notification dispatcher, backup job) and the time of each change.
  - An optional free external uptime check on `/api/v1/health/ready` needs owner approval of the provider.
- **Privacy:**
  - A versioned privacy notice per school (text entered by the school).
  - Parents acknowledge it at first login after a new version, and the acknowledgement is stored (version, time).
  - Withdrawal goes through the existing deletion request.
  - A data-processing agreement template is added in `docs/`, marked for legal review.
- **Dependency audit:** `uv run pip-audit` is added next to `npm audit` in the test script.

## Impact

- **Affected capabilities:** `two-factor-auth`, `backup-recovery`, `service-monitoring`, `privacy-consent`, `deployment-security` (new).
- **Backend:**
  - `services/authService.js`, a new `totpService.js`, `app.js`, `config/env.js`;
  - a new `services/statusService.js`, `scripts/backup.mjs`, `scripts/restore-check.mjs`, `scripts/storage-report.mjs`;
  - the models gain optional `user.mfa`, a `healthChecks` collection (TTL 7 days), a `backupRuns` collection (TTL 400 days), and `privacyNotices` and `privacyAcknowledgements`.
- **Frontend:** the login second step, an account security section, `StatusPage.svelte` (Super Admin), and the parent notice dialog.
- **Infrastructure:**
  - Railway cron service, no extra cost expected; backup storage is the owner's choice.
  - The external uptime monitor is optional and free tier, with approval.
- **Data:** new collections and optional fields only. No existing document is changed.
