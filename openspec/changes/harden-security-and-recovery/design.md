# Design: security and recovery

## Backup storage recommendation (before any cloud resource is configured)

| Option                                                                                                                                 | Cost                                                  | Separate from Railway and Atlas  | Notes                                                             | Verdict                                 |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------- | --------------------------------------- |
| Railway volume                                                                                                                         | Low                                                   | **No**: same provider as the app | Lost with the project or account                                  | Not recommended                         |
| Atlas paid backups (M10+)                                                                                                              | about USD 57 a month                                  | No: same provider as the data    | Point-in-time restore                                             | Later, when the tier is upgraded anyway |
| S3-compatible object storage with a free allowance (for example Backblaze B2 or Cloudflare R2, about 10 GB free; verify current terms) | 0 at pilot size (a daily dump is a few MB compressed) | Yes                              | Bucket with object lock or versioning; write-only key for the job | **Recommended**                         |
| Owner's Google Drive or OneDrive by hand                                                                                               | 0                                                     | Yes                              | Manual, easy to forget                                            | Fallback only                           |
| Local encrypted folder on this computer                                                                                                | 0                                                     | Yes                              | Depends on this computer being on                                 | **Used until the owner chooses**        |

The backup job writes to an adapter: `local` (a folder outside the repository) is built and tested now, and `s3` is built and tested against a local fake. No bucket is created and no key is requested until the owner chooses.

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
