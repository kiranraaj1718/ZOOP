# Tasks

## 1. Backend

- [x] 1.1 `auditSchema`: optional `actorRole` and `city`; index `{actorRole: 1, at: -1, _id: -1}`
- [x] 1.2 `sessionSchema`: optional `network`; index `{revokedAt: 1, expiresAt: 1, lastUsedAt: -1}`
- [x] 1.3 `recordAudit`: store role and city from the actor; retention from `AUDIT_RETENTION_DAYS` (env, default 365, 30 to 3650)
- [x] 1.4 Login: audit entry carries the account's role; session stores the truncated network
- [x] 1.5 `GET /audit-logs`: `user`, `role`, `targetType` filters; `GET /audit-logs/export` (CSV, at most 10,000 rows, audited)
- [x] 1.6 `GET /sessions` (list, pagination, counts) and `DELETE /sessions/:id` (single revoke with `assertCanManage`, audited, open sockets closed)

## 2. Frontend

- [x] 2.1 Audit Logs page: person search, role filter, Download CSV
- [x] 2.2 User Sessions page as a tab of Administration: counts, list, revoke with confirmation

## 3. Tests

- [x] 3.1 Integration: role and city recorded; filters; export content, cap and audit; no secrets in entries
- [x] 3.2 Integration: session list scope, counts, single revoke, refused for non-managers and for a Super Admin's session by a Transport Admin, socket closed
- [x] 3.3 Browser: Audit search, filter and download; Sessions tab lists and revokes; accessibility check
- [x] 3.4 Full regression (backend, frontend, Python, browser), lint, build

## 4. Documentation

- [x] 4.1 `docs/03-database.md`, `docs/09-authentication.md`, final report
