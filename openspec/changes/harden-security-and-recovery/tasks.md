# Tasks

Rollback baseline: `4c6f185`. All tests run on the isolated MongoDB of this worktree.

## 1. Second factor and recovery (2.5 d)

- [x] 1.1 `totpService` (RFC 6238 vectors), encrypted secret, replay protection, hashed recovery codes
- [x] 1.2 Login challenge and `POST /auth/mfa`; attempt limiter for codes; enrolment-only session for unenrolled Super Admin
- [x] 1.3 Account security page: enrol, recovery codes once, disable (not for Super Admin); Super Admin reset of another user's factor
- [ ] 1.4 Recovery rules: office-assisted link as today; Super Admin only by another Super Admin; self-service only with a configured channel (adapter interface, disabled). Done: office link, reset of a second factor only by another Super Admin with a reason. Open: the self-service channel adapter (waits for add-notification-channels)

## 2. Sessions (0.5 d)

- [x] 2.1 Idle timeout for office roles; 5-session limit; end all on password or factor change; new-device notice

## 3. Proxy, rate limits, CSP, Atlas (1 d)

- [x] 3.1 `TRUST_PROXY`; production refuses without it; tests with forwarded addresses
- [x] 3.2 Explicit CSP; production-build browser check with 0 violations
- [x] 3.3 Production start checks: TLS on the URI, no admin roles for the app user

## 4. Backups, storage, restore (1.5 d)

- [ ] 4.1 Encrypted backup job with `local` and `s3` adapters (s3 tested against a fake), retention 14/8, manifest. Done: encrypted local/folder backups, signed manifest, 14/8 pruning on request. Open: the s3 adapter, after the owner chooses the storage
- [ ] 4.2 Weekly restore verification into a scratch database; `backupRuns`; alerts on failure or missing run. Done: restore check, `backupRuns`, alerts for a failed, overdue or missing check. Open: the weekly schedule on the server (systemd timer, at deployment)
- [x] 4.3 Daily storage check with 70 %/85 % alerts
- [x] 4.4 Restore drill performed on the isolated database and documented (24 Dec: 40,049 documents restored and matched; a damaged file and a changed manifest refused)

## 5. Status page (0.5 d)

- [ ] 5.1 Health checks every minute into `healthChecks` (7 days); Super Admin status page with history, backup and storage. Done: storage and backup card on the Status page. Open: the stored health history

## 6. Privacy and legal (1.5 d)

- [ ] 6.1 Versioned privacy notice per school; parent acknowledgement at login
- [ ] 6.2 `docs/22-legal-verification.md` from authoritative sources (gazette, MeitY); DPA template marked for legal review. Done: docs/22. Open: the DPA template

- [x] 6.3 `docs/23-secure-atlas-access.md`: secure Atlas access recommendations (nothing changed in Atlas)

## 7. Dependency audit (0.2 d)

- [ ] 7.1 `pip-audit` through `uv` next to `npm audit`
