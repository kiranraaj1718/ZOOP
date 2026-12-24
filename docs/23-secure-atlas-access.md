# 23. Secure Atlas access: recommendations

Status: recommendations only (harden-security-and-recovery). **Nothing in Atlas has been changed.** Each step below
needs the owner's approval, and is done in the Atlas web interface by the owner or with them.

Facts about Atlas limits come from the MongoDB documentation, read on 24 Dec 2026. Check them again before acting,
because the plans change:

- Free cluster limits: https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/
- Free cluster backups: https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/
- Private endpoints: https://www.mongodb.com/docs/atlas/security-private-endpoint/
- Custom database roles: https://www.mongodb.com/docs/atlas/security-add-mongodb-roles/

## What the Free cluster gives and does not give

| Topic | Free cluster (M0) | Consequence for Bell |
| --- | --- | --- |
| Storage | 0.5 GB | The storage alerts (70 % / 85 %) on the Status page use `STORAGE_LIMIT_MB=512` |
| Connections | 500 at most | The backend uses one pool; fine for the pilot |
| TLS | Always on (`mongodb+srv://`) | Bell now refuses to start in production without TLS |
| Database auditing | Not available | Bell keeps its own audit log (logins, changes, exports) |
| Access history of the database | Not available | Same: Bell's audit log is the record |
| Private endpoint / network peering | Not available (M10 and higher) | The IP access list is the only network control |
| Backups | Snapshots are a preview with a small charge, not on by default | Bell's encrypted `npm run backup` with a weekly restore check is the backup |
| Custom database roles | Available | A role that can only read and write Bell's two databases is possible |

## Recommendations, in order

1. **A separate database user for the app with only `readWrite` on `bell` and `bell_sim`.** Not `atlasAdmin` and not
   "Read and write to any database". Since this change Bell stops in production if its user holds an administrative
   role (`root`, `atlasAdmin`, `clusterAdmin`, `userAdminAnyDatabase`, `dbAdminAnyDatabase`, and similar), and logs a
   warning for `readWriteAnyDatabase`.
2. **A second, separate user for backups** with only `read` on the two databases (`npm run backup -- --target atlas`
   needs no more). Its password stays on the computer that makes the backups, not on the app server.
3. **No administrator password on the app server.** Administration is done in the Atlas web interface with the
   owner's Atlas account, protected by a second factor (Atlas account settings).
4. **IP access list: only the server's fixed address**, plus the owner's address while working, removed afterwards.
   Never `0.0.0.0/0`. A fixed address is one reason for a server with a fixed IP (docs/18).
5. **Long random passwords** (at least 24 characters, generated), different per user, kept only in the server's
   `.env` with file permission for the service user only. Change them when someone with access leaves.
6. **Watch Atlas alerts**: Atlas's own email alerts for storage and connections, in addition to Bell's.
7. **Consider a paid tier (M10 or higher) before real student data at scale**: it adds database auditing, private
   network connections and managed backups. This costs money and needs approval; it is not needed for the pilot.

## What Bell enforces itself (since this phase)

- Production start refuses a database address without TLS (except a database on the same server).
- Production start refuses a database user with administrative roles, without printing the address or password.
- The backend's API responses carry a strict content security policy; the app's pages carry the shared policy.
- Super Admin must use a second factor in production.
