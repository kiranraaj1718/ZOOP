# Design: security and recovery

## Backup storage recommendation (before any cloud resource is configured)

| Option                                                                                                                                 | Cost                                                  | Separate from Railway and Atlas  | Notes                                                             | Verdict                                 |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------- | --------------------------------------- |
| Railway volume                                                                                                                         | Low                                                   | **No**: same provider as the app | Lost with the project or account                                  | Not recommended                         |
| Atlas paid backups (M10+)                                                                                                              | about USD 57 a month                                  | No: same provider as the data    | Point-in-time restore                                             | Later, when the tier is upgraded anyway |
| S3-compatible object storage with a free allowance (for example Backblaze B2 or Cloudflare R2, about 10 GB free; verify current terms) | 0 at pilot size (a daily dump is a few MB compressed) | Yes                              | Bucket with object lock or versioning; write-only key for the job | **Recommended**                         |
| Owner's Google Drive or OneDrive by hand                                                                                               | 0                                                     | Yes                              | Manual, easy to forget                                            | Fallback only                           |
| Local encrypted folder on this computer                                                                                                | 0                                                     | Yes                              | Depends on this computer being on                                 | **Used until the owner chooses**        |

The backup job writes to an adapter: `local` (a folder outside the repository) and `s3`.

**Decision (owner, 24 December 2026):** S3-compatible object storage, with Cloudflare R2 as the preferred provider, and a provider-independent implementation. No bucket or key is created by the project; the owner creates them.

How the S3 adapter works:

- **Requests:** plain S3 API requests signed with AWS Signature Version 4 through Node's `fetch`. There is no SDK dependency, and nothing in the code is provider-specific.
- **Settings:** `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION` (`auto` for R2), `BACKUP_S3_BUCKET`, `BACKUP_S3_PREFIX`, `BACKUP_S3_ACCESS_KEY_ID` and `BACKUP_S3_SECRET_ACCESS_KEY`. Path-style addresses are used, which R2, B2, MinIO and AWS all accept.
- **Upload:** each file is sent with its SHA-256 in `x-amz-content-sha256`, so the storage refuses a damaged upload. It is then read back and hashed again. The manifest goes last.
- **Layout:** `<prefix>daily/<stamp>/…`, plus `<prefix>weekly/<stamp>/…` for the first backup of each ISO week. Every name is new, so nothing is overwritten.
- **Retention without delete rights:**
  - lifecycle rules on the bucket expire `daily/` after `BACKUP_KEEP_DAILY` + 1 days and `weekly/` after 7 × `BACKUP_KEEP_WEEKLY` + 1 days;
  - an R2 bucket lock (or S3 Object Lock) on both prefixes for 7 days stops anyone, the job included, from deleting or overwriting a recent backup;
  - `npm run backup -- --prune-remote` exists for storages without lifecycle rules, and needs a key that may delete;
  - R2's "Object Read & Write" key scoped to the one bucket is the job's key. Cloudflare does not document whether it allows delete, so the bucket lock is what protects the backups.
- **Restore check:** the weekly check reads the newest complete backup (one with a manifest) from the bucket into a temporary folder. It checks the signature and hashes, and restores into a temporary `mongod` started only for the check, on a free local port with its own empty data folder, which is removed afterwards. Locally, scratch databases on the development MongoDB remain available.
- **Database credentials:** the job's database user has a custom role, `bellBackupJob`: `read` on `bell` and `bell_sim`, and `insert` on `bell.backupRuns` only. It is given as `BACKUP_MONGODB_URI`. The application's own user is not used.
- **Schedule:** `npm run backup-job` runs once and exits: a daily backup, plus the restore check when it is the configured weekday (`BACKUP_RESTORE_CHECK_DAY`, default Sunday) or when no check has passed in 7 days. On Railway it is a separate cron service, and the schedule is in UTC. The app's watch alerts Super Admin when no backup succeeded in 26 hours or no restore check passed in 8 days, so a stopped scheduler is noticed.

## Client address on Railway (24 December 2026)

Railway documents only `X-Real-IP` ("for identifying client's remote IP") among the client address headers of its edge. It does not document how it treats a client's `X-Forwarded-For`, nor a fixed number of proxy hops. On Railway the backend therefore uses `CLIENT_IP_HEADER=x-real-ip` instead of `TRUST_PROXY=1`. This must be checked once after deployment, with a forged header, by `npm run check-client-address`.

Backup file format: `mongodump --archive --gzip` per database, encrypted with AES-256-GCM, with a key from `BACKUP_ENCRYPTION_KEY` (32 bytes, base64). That key is never stored with the backups. A manifest (JSON) holds counts and `_id` hashes per collection and the SHA-256 of each encrypted file.

## TOTP

- RFC 6238 with HMAC-SHA1, 30 s steps, 6 digits, a window of ±1 step, implemented with Node `crypto` (no dependency) and checked against the RFC test vectors.
- The last used step is stored, so a code cannot be replayed.
- The secret is encrypted with AES-256-GCM using `MFA_ENCRYPTION_KEY`.
- Ten recovery codes of 10 characters, stored as SHA-256 hashes, each usable once.
- **Login flow:** the password check returns `{ mfaRequired: true, challenge }`, where the challenge is a short-lived signed token (5 min) that carries no access. `POST /auth/mfa` with the challenge and a code then creates the session. Codes count in the existing attempt limiter.
- **Enrolment:** a Super Admin without a factor gets a session limited to `account.mfa.*` until enrolled (first login). The QR code is drawn on the page from an `otpauth://` URI and is never sent to a third-party service.

## Sessions

- **Idle timeout:** a refresh is refused when `lastUsedAt` is older than `SESSION_IDLE_MINUTES` for office roles.
- **Concurrent limit:** on a new login, the oldest open sessions beyond 5 are ended with the reason `session_limit`, audited.
- **New-device notice:** when the device label of a successful login was not seen in the user's last 20 sessions, an in-app notification is sent to that user.

## Atlas connectivity

At start in production:

- the URI must be `mongodb+srv://` or carry `tls=true`;
- `connectionStatus` must show no role in `root`, `dbAdminAnyDatabase`, `userAdminAnyDatabase` or `clusterAdmin` (the app user has `readWrite` and `dbAdmin` on its own databases only).

The static-IP allow-list is an operations step, documented in `docs/18-deployment-plan.md`.

## Privacy notice (implemented 24 December 2026)

- Each school publishes numbered versions (`privacyNotices`, unique per school and version). Publishing needs `settings.manage` for that school, which by default only Super Admin has; it is audited (`privacy.notice_published`).
- Publishing marks every parent with a child at the school (`users.privacyNoticeDue`). The mark is also recomputed at each login, so a parent linked to the school later is asked too. While it is set, the API answers `403 PRIVACY_NOTICE_DUE` to everything except reading one's own account, reading and accepting the notice, and asking for a child's data to be deleted (withdrawal stays possible). The page shows the notice instead of the app.
- Accepting stores one `privacyAcknowledgements` record per parent, school and version, with the time and network (audited as `privacy.notice_acknowledged`). Only the current version of a school of one's own child can be accepted; an older version gets `409 NOT_CURRENT`.
- The live connection (sockets) does not check the mark, on purpose: a safety alert about a child must reach the parent even before a new notice is read. It carries only what the parent already sees.
- The text is the school's. The template in `docs/24-data-processing-agreement-template.md` and any notice text need the school's legal review; the application does not decide what is legally sufficient.
