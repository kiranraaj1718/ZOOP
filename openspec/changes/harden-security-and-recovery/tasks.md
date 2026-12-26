# Tasks

Rollback baseline: `4c6f185`. All tests run on the isolated MongoDB of this worktree.

## 1. Second factor and recovery (2.5 d)

- [x] 1.1 `totpService` (RFC 6238 vectors), encrypted secret, replay protection, hashed recovery codes
- [x] 1.2 Login challenge and `POST /auth/mfa`; attempt limiter for codes; enrolment-only session for unenrolled Super Admin
- [x] 1.3 Account security page: enrol, recovery codes once, disable (not for Super Admin); Super Admin reset of another user's factor
- [x] 1.4 Recovery rules: office-assisted link as today; Super Admin only by another Super Admin; self-service only with a configured channel (adapter interface, disabled). Done: office link, reset of a second factor only by another Super Admin with a reason. Self-service: built in add-notification-channels 4.1 (email to office accounts, not activated until an SMTP account exists)
- [x] 1.5 Only one Super Admin: `npm run create-admin -- --reset-second-factor --reason` resets the factor from the server console when no other active Super Admin exists; ends sessions; audited; tested

## 2. Sessions (0.5 d)

- [x] 2.1 Idle timeout for office roles; 5-session limit; end all on password or factor change; new-device notice

## 3. Proxy, rate limits, CSP, Atlas (1 d)

- [x] 3.1 `TRUST_PROXY`; production refuses without it; tests with forwarded addresses
- [x] 3.2 Explicit CSP; production-build browser check with 0 violations
- [x] 3.3 Production start checks: TLS on the URI, no admin roles for the app user
- [x] 3.4 `CLIENT_IP_HEADER` (Railway: `x-real-ip`); production needs it or `TRUST_PROXY`; tests with forged `X-Forwarded-For` and `X-Real-IP`; `npm run check-client-address` for the deployed site

## 4. Backups, storage, restore (1.5 d)

- [x] 4.1 Encrypted backup job with `local` and `s3` adapters. Done before: encrypted local/folder backups, signed manifest, 14/8 pruning on request. Now: S3 adapter (SigV4, AWS test vector), verified upload (sent SHA-256, read back), manifest last, `daily/` and `weekly/` layout, configurable retention, `--prune-remote` that never removes the newest verified backup, backup runs recorded in `backupRuns` with alerts for a failed or missing run; tested against a local fake S3
- [x] 4.2 Weekly restore verification into an isolated database; `backupRuns`; alerts on failure or missing run. Done before: restore check, `backupRuns`, alerts for a failed, overdue or missing check. Now: restore from the bucket into a temporary `mongod`; `npm run backup-job` (daily backup + weekly check, exits); Railway cron configuration documented
- [x] 4.5 Least privilege: `bellBackupJob` role (read the two databases, insert into `bell.backupRuns`), proven on the isolated MongoDB: dump and record work, any other write is refused. Bucket key without the need to delete; bucket lock and lifecycle rules documented
- [x] 4.3 Daily storage check with 70 %/85 % alerts
- [x] 4.4 Restore drill performed on the isolated database and documented (24 Dec: 40,049 documents restored and matched; a damaged file and a changed manifest refused)
- [x] 4.6 Real restore `npm run restore -- --suffix`: into new databases only, never over existing ones; signature and hashes checked; compared with the manifest; drilled (found 24 Dec: recovery needed hand-written decryption)

## 5. Status page (0.5 d)

- [x] 5.1 Health checks every minute into `healthChecks` (7 days, `HEALTH_HISTORY_DAYS`); Super Admin status page with history, backup and storage. Done before: storage and backup card on the Status page. Now: the stored history and its view

## 6. Privacy and legal (1.5 d)

- [x] 6.1 Versioned privacy notice per school; parent acknowledgement at login
- [x] 6.2 `docs/22-legal-verification.md` from authoritative sources (gazette, MeitY); DPA template marked for legal review: `docs/24-data-processing-agreement-template.md`

- [x] 6.3 `docs/23-secure-atlas-access.md`: secure Atlas access recommendations (nothing changed in Atlas)

## 7. Dependency audit (0.2 d)

- [x] 7.1 `pip-audit` through `uv` next to `npm audit`: `npm run audit:python` (pip-audit 2.10.1 on the hashed export of `uv.lock`); 24 Dec: npm 0 findings, Python 1 (lightgbm 4.7.0 CVE-2026-92786, no fix released, not reachable in Bell: reviewed exception until 2027-01-31, guarded by a test)
