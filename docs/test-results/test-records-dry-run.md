# Test-generated records: dry run

Made 2026-12-21T05:10:17.855Z. Nothing was changed.

## live (database `bell`)

| Collection | Records | Why it is listed | First IDs |
|---|---:|---|---|
| – | 0 | nothing found | |

Trips still marked running from an earlier day: 0

Collections no current model uses: `notificationOutbox` (0)

## simulation (database `bell_sim`)

| Collection | Records | Why it is listed | First IDs |
|---|---:|---|---|
| deletionRequests | 9 | deletion request about an "E2E …" child | 6b288f478c13aa11c185e4e8, 6b2890168c13aa11c185e69e, 6b2890818c13aa11c185e810 |
| attendance | 6 | trip or student no longer exists | 6b28918606df5b8c1b585027, 6b28919f06df5b8c1b585028, 6b28920e06df5b8c1b585029 |
| notifications | 66 | recipient no longer exists, or trip no longer exists | trip_started:6b288f3f8c13aa11c185e49a:6b288f408c13aa11c185e4a7, approaching:6b288f3f8c13aa11c185e49a:1:6b288f408c13aa11c185e4a7, trip_started:6b288f6f8c13aa11c185e527:6b288f6f8c13aa11c185e533 |
| deletionRequests | 9 | pending or rejected, child no longer exists (completed/failed kept as proof) | 6b288f478c13aa11c185e4e8, 6b2890168c13aa11c185e69e, 6b2890818c13aa11c185e810 |

Trips still marked running from an earlier day: 4
- 6b24c785870851c61d222869 "15 Ondipudur" 2026-12-18 in_progress
- 6b24c785870851c61d22286e "4 Dhaliyur" 2026-12-18 in_progress
- 6b24c785870851c61d22287a "16 Ondipudur" 2026-12-18 in_progress
- 6b24c7cdc6840fba4a0b8940 "14 Tollgate" 2026-12-18 in_progress

Collections no current model uses: `notificationOutbox` (0)

