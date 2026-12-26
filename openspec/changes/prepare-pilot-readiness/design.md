# Design: prepare Bell for a pilot with real schools

## Context: existing mechanisms reused

| Concern         | Existing implementation                                                                                                                                 | Reused for                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Audit writes    | `recordAudit(models, request, entry, session)`, `backend/src/services/auditService.js`, in the same transaction as the change                           | Role and device on login, logout and failure entries; absence notice events    |
| Network privacy | `networkOf()` keeps only the /24 (IPv4) or first three groups (IPv6)                                                                                    | Unchanged                                                                      |
| Sessions        | `sessions` with `device`, `network`, `lastUsedAt`, `expiresAt`, `absoluteExpiresAt`, `revokedAt`, `revokedReason`; TTL 7 days after `absoluteExpiresAt` | Ended and expired views, read from the same collection                         |
| Session ending  | `DELETE /sessions/:id`, `users.endUserSessions`, `assertCanManage`                                                                                      | Unchanged                                                                      |
| Permissions     | `audit.read` only on Super Admin by default (`backend/src/config/permissions.js`); `/sessions` needs `audit.read` + `users.manage`                      | All audit and session views                                                    |
| Attendance      | `attendance` rows per trip and student with `boarded`, `droppedOff`, `absent` marks (`at`, `byId`, `byName`, `source`)                                  | The driver's one-tap confirmation records `absent` with source `parent_notice` |
| Ownership       | Parents reach only their linked children (`own.children` plus ownership checks used by `/children`, `/history`)                                         | Absence notices                                                                |
| School contact  | `schoolSchema.phone`, `schoolSchema.email`                                                                                                              | Contact card                                                                   |
| Retention       | `AUDIT_RETENTION_DAYS` (env, 30–3650), `gpsRetentionDays` (system setting, 1–3650), TTL on each document's `expireAt`                                   | 90-day audit retention; storage report                                         |

## Decisions

### Audit and sessions

- **Device label, not user agent.** The UI already turns the user agent into "Chrome on Windows". That parsing moves to one backend helper, and audit entries store only the label (at most 60 characters). The full user agent stays on the session, as today.
- **Role on failures.** A failed login stores `actorRole` only when the account that was tried exists. For an unknown account the role stays empty, and the email that was tried is still not stored: an audit log full of mistyped addresses is personal data with little value.
- **Expired is derived, not recorded.** A session is _open_ when `revokedAt` is null and both expiry times are in the future. It is _ended_ when `revokedAt` is set (the reason shows who or what ended it), and _expired_ otherwise. Writing an event at expiry would need a sweeper job and add writes for nothing.
- **Session history for 90 days (owner decision).** The TTL index on `absoluteExpiresAt` keeps sessions 90 days after their final expiry (`SESSION_HISTORY_DAYS` in `models/index.js`, a fixed constant: a configurable period would have to match the schema's index definition at every start). MongoDB refuses to create an index that exists with another TTL, so start-up preparation compares every live TTL index with the schema and, if they differ, runs `collMod` on that index only; the read-only `missingParts` check reports such a difference. `collMod` changes the rule; it deletes nothing and rewrites no document. When a session ends or expires, its `tokenHash` and `previousHash` are unusable (every refresh checks `revokedAt` and both expiry times), so keeping them longer gives no access; they are nevertheless never shown or exported.
- **Filters use the existing indexes.** One index is added on `sessions`: `{revokedAt: 1, lastUsedAt: -1}`. Person and role filters resolve users first, then use `{userId, revokedAt}`.

### Transport Admin usability

- **Collapse, don't remove.** No data or feature is removed from the dashboard. Collapsed sections are not fetched until opened, which also lowers Atlas reads. The open or closed state is kept per user in local storage.
- **"Needs attention" first.** It combines what already exists: expired documents, buses out of service, students without a seat, open parent concerns. Each line links to the page that fixes it.
- **Notifications.** The count stays honest; hiding unread items would hide real alerts. Filter by kind, group by day, and "Mark these as read" for the filtered kind, using the existing `readAt` and indexes.
- **Mobile.** The city selector moves into the open menu below the `md` breakpoint. Tab strips scroll sideways, with a fade and a "More" hint when they overflow. The existing keyboard and screen-reader behaviour is kept.

### Parent absence notice

- **A separate `absenceNotices` collection, not an attendance row.**
  - Trips are created per service day, so a notice made days ahead has no trip to attach to.
  - Attendance must stay driver-confirmed, per requirements ATT-1 and GEO-2.
  - Fields: `studentId`, `schoolId`, `serviceDate`, `directions` (`morning`, `evening`), `reason` (optional, at most 200 characters), `reportedBy`, `reportedByName`, `cancelledAt`, `expireAt` (90 days after the service date).
  - Indexes: `{studentId: 1, serviceDate: 1}` unique among notices not cancelled, and `{schoolId: 1, serviceDate: 1}`.
- **Time rule.** A notice can be made or cancelled up to 14 days ahead, and only until the trip for that direction has started. After that the parent is told to call the transport office, and the number is shown.
- **The driver isn't distracted.** The driver gets no notification while driving. Children with a notice are tagged on the trip list, and "Confirm parent notices as absent" records the existing `absent` mark with source `parent_notice` for each one not yet boarded.
- **Who can act.** Only a parent linked to the child, for that child. Students, drivers and staff cannot create notices. Each notice and cancellation is audited (`absence.reported`, `absence.cancelled`) and rate-limited (20 a day per parent).
- **Contact.** Parents and students see the school's optional transport office phone (new optional `schoolSchema.transportPhone`, at most 20 characters, edited on the school form), then the school's phone and email, as entered by the office. If all are empty, the card says "Ask your school for the transport office number" rather than showing nothing.
- **Isolation.** Notices store the child's `schoolId`; the office lists filter by the schools of the city the request works in, as all existing office lists do. Parents reach only linked children.
- **Not recorded.** Audit entries and sessions written before this change have no role or device. The app shows "Not recorded" and never derives them later.

### Storage and retention

All figures measured read-only on Atlas on 23 December 2026:

| Data                     | Size including indexes | Volume                                                                                                                                          | At current retention                             | At proposed retention                        |
| ------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| GPS history              | 0.45 KB per point      | about 380 points a trip, 32 trips a school day: about 5.4 MB a school day                                                                       | 90 days (about 64 school days): **about 350 MB** | 30 days: about 120 MB; 60 days: about 230 MB |
| Audit log                | 0.86 KB per entry      | estimate for real use: about 2,000 entries a day (logins, changes, refusals), about 1.7 MB a day. The 61,626 demo entries are mostly from tests | 365 days: **about 630 MB**                       | 90 days: **about 155 MB**                    |
| Demo database `bell_sim` | 87 MB today            | grows only through tests and demos                                                                                                              | n/a                                              | n/a                                          |

**Owner decision:** GPS 30 days and audit 90 days for new records, on the free tier (about 275 MB at steady state plus `bell_sim` and the other collections, which the storage report measures). The options that were considered:

1. Audit 90 days and GPS 30 days, staying on the free tier (about 275 MB plus `bell_sim`). Trip replay is then possible for 30 days only.
2. Audit 90 days and GPS 90 days on Atlas M10 (about USD 57 a month, 10 GB, with backups).
3. Option 1, plus a nightly export of expiring records to compressed files. A `mongodump --query` on `expireAt` before the TTL removes them gives about 0.1 KB per record compressed. The files go to storage the owner chooses.

**90-day audit retention without deleting existing records.** The TTL index deletes each entry at its own `expireAt`, which was set when the entry was written. Setting `AUDIT_RETENTION_DAYS=90` therefore changes only entries written afterwards. Existing entries keep their 2027-12-17 to 2027-12-23 expiry dates, and no update is run on them. Shortening their expiry would need a separate, approved data change. This proposal does not make it.

Atlas Online Archive needs M10 or above, so it is not available on the free tier.

## Security considerations

- Audit and session views stay `audit.read`, and `audit.read` + `users.manage` for sessions, held only by Super Admin by default. Every new endpoint is added to the generated endpoint-by-role test, so the refusal of the other roles is tested automatically.
- The device label holds no identifier. The network stays truncated. No password, token, hash or key is written to the audit log or the CSV.
- Absence notices:
  - The ownership check runs on the server; a parent can't name another child's ID.
  - The free-text reason is limited and shown as text only, never as markup.
  - The reason is not shown to the driver; only the tag is.
- Contact data is the school's office contact, already entered by the office. No personal staff or driver phone number is exposed.
- No existing document is changed. The new collection and fields are optional.

## Risks

- **Old entries:** entries written before this change lack the device and role, so filters don't find them. The page states the date from which each filter applies.
- **Parents relying on the notice:** a parent may expect the notice to replace calling the office on the same day. The message after the trip has started directs them to the office number.
- **GPS retention:** shortening GPS retention lowers how far back trip replay goes. This is the owner's decision.
