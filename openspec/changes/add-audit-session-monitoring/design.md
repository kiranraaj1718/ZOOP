# Design: audit search, export and session monitoring

## Context

Existing mechanisms reused, not duplicated:

| Concern        | Existing implementation                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audit writes   | `recordAudit(models, request, entry, session)` in `backend/src/services/auditService.js`, called inside the same transaction as the change                      |
| Audit storage  | `auditLogs` (`auditSchema` in `backend/src/models/index.js`): indexes `{at,_id}`, `{actorId,at,_id}`, `{targetId,at,_id}`, `{action,at,_id}`, TTL on `expireAt` |
| Audit reads    | `GET /audit-logs` and `GET /users/:id/activity` (`audit.read`), `GET /me/activity`                                                                              |
| Sessions       | `sessions` (`sessionSchema`): device, `lastUsedAt`, idle `expiresAt`, `absoluteExpiresAt`, `revokedAt`, `revokedReason`; kept 7 days after the absolute end     |
| Session ending | `auth.endSessions`, `users.endUserSessions` (rule `assertCanManage`), `auth.announce` closes open sockets                                                       |
| Login history  | `auth.login` success and failure (with reason and account), `auth.logout`, `auth.session_ended`, `auth.token_reused`; `users.lastLoginAt`                       |
| CSV            | `exportOf` / `toCsv` helpers used by other lists                                                                                                                |

## Decisions

- **Role and city on the entry, not looked up later.** A user's role can change; the role at the time of the action is what matters. `recordAudit` reads `actor.role.key` and `actor.city` when the caller passes a full actor. Login entries pass the account's role explicitly.
- **"Active" is not "online".** A session is listed while it is not revoked and its idle end has not passed. The page shows "Last activity" and explains that an open session does not mean the person is looking at the app now.
- **Counts by index, not scans.** Login counts use the existing `{action, at}` index. One compound index `{actorRole, at, _id}` supports the role filter. Session listing adds `{revokedAt, expiresAt, lastUsedAt}`.
- **Export cap.** CSV export stops at 10,000 rows (newest first), to bound memory and Atlas reads; the export's own audit entry records how many rows it contained.
- **Retention at write time.** The TTL index expires each entry at its own `expireAt`, so a setting read at start (`AUDIT_RETENTION_DAYS`) changes the retention of new entries without rewriting old ones.
- **Permissions.** Session list: `audit.read` + `users.manage` (who may already end a user's sessions). Single revoke: `users.manage` + `audit.read` plus the existing `assertCanManage` rule. By default only Super Admin holds `audit.read`; a lower role given both permissions still cannot end a Super Admin's session, so a Transport Admin cannot end a Super Admin's session.

## Storage (Atlas Free tier)

On 23 December 2026 `bell_sim.auditLogs` held about 60,000 entries. Measured average entry size and index cost are recorded in the final report; the two new short fields add a few bytes per entry. Production use should keep retention at or below 365 days and the Free tier's 512 MB in view.

## Risks

- Older entries lack `actorRole` and `city`: role and city filters do not match them. Mitigation: the page says filters on role apply to entries from 23 December 2026 on.
- Network addresses are personal data in some jurisdictions. Mitigation: only the truncated network is stored, as already for the audit log.
