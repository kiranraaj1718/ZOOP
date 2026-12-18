# 13 Parent portal

**Phase 6, 18 December 2026.** What parents see, how their access to a bus is decided and ended, and how positions reach them.

## 1. The main idea

A parent never names a bus or a trip, only an own child. The server works out which trip belongs to the child at this moment and builds a **view** of it from the place of that child. The view is all that leaves the server. What a parent must not know is not in it, so nothing has to be hidden in the browser.

```mermaid
flowchart LR
  P[Parent account] -->|linked by the office| C[Child]
  C -->|today's seat| R[Route and own stop]
  R -->|today| T[Trip]
  T --> F{May the bus be followed now?}
  F -->|yes| V[View with position]
  F -->|no| W[View without position]
```

## 2. What a parent sees

| Shown | Not sent at all |
|---|---|
| Own children: name, class, section | Names and data of other students or parents |
| Bus name and registration, name of the driver | Phone number and licence of the driver |
| Own stop and the school, with place | Names, places and times of other stops |
| **Number** of stops before the own one | The list of stops and the shape of the route |
| Planned and estimated time, delay | Reasons typed by the driver or the office. They can name people |
| Position while the bus may be followed | Other buses, recorded tracks |

Limits of this: whoever watches a bus for the whole trip can see where it stops. This cannot be avoided when a live position is shown.

## 3. When a bus can be followed

All of these are checked against the database, for each request and each subscription:

1. The child is linked to this account.
2. The child has a seat that counts **today** and is not paused.
3. The trip of that route is in progress or interrupted.
4. The child's own stop is on the trip.
5. The stop where the child gets off is not completed: the own stop in the evening, the school in the morning.

A stop is completed by a recorded departure, by the driver or by GPS. At the last point of a trip the arrival is enough. If the bus **passed or skipped** the stop, the child may still be on board. The bus then stays visible, with the advice to ask the transport office.

Until attendance exists (Phase 11), the portal never says that a child got on or off. It speaks about the bus only.

| What happens | Effect on an open page |
|---|---|
| Stop completed, trip completed or cancelled | Position disappears, the status says why |
| Child moved to another bus | The bus before is gone, the new one appears |
| Transport paused, seat ended | No trip |
| Child no longer linked | Child disappears |
| Account deactivated, password reset, logged out elsewhere | Page goes to the login, nothing stays |
| Other bus for the same trip | The new bus is shown |

## 4. Status

| Status | When |
|---|---|
| Scheduled | Not started |
| On the way | On the road, without an estimate |
| On time | Estimate at most 5 minutes after the plan (setting) |
| Approaching | No stop in between, and at most 5 minutes away |
| Estimated delay | More than 5 minutes after the plan |
| Arrived at stop | The bus reached the stop. Says nothing about the child |
| Stop completed, Arrived at school | No longer followed |
| No stop recorded | The bus went past |
| GPS signal lost | No position for 60 seconds, but the phone is in contact |
| Offline | No contact for 60 seconds |
| Trip interrupted, Trip completed, Cancelled | As the trip |

The browser counts on between messages: a position gets old, the estimate is marked after one minute and removed after five. An old position is drawn hollow with a warning sign.

The estimate is the shared baseline of Phase 5, unchanged ([12, section 7](12-trips-and-tracking.md#7-estimated-arrival-times)).

## 5. Live updates

```mermaid
sequenceDiagram
  participant D as Driver's phone
  participant B as Backend
  participant M as MongoDB
  participant P as Parents
  P->>B: child:subscribe (child)
  B->>M: Link, seat, trip
  B-->>P: View, and joins the room of this view
  D->>B: Position
  B->>M: Newest position
  M-->>B: Change
  B-->>P: child:position, to that room only
  M-->>B: Trip, seat or link changed
  B->>B: Check again, leave rooms
  B-->>P: child:changed or child:removed
```

| Room | Who | Hears |
|---|---|---|
| `<database>:child:<id>` | Parents of this child | That something changed, with the new view |
| `<database>:leg:<trip>:<stop>` | Parents whose child has this trip and stop | Positions, as seen from this stop |

- Parents are never in the rooms of the office (`fleet`, `trip`).
- Brothers and sisters with the same bus and stop share a room, so each position is sent once.
- Messages are cut to the fields of the API description before they leave.
- Checks of one connection run one after another, so two changes at once cannot leave it in a wrong room.
- A changed link, seat or ended session is noticed through MongoDB, also when another server made the change.
- After ten refused children a connection is closed.

On the map the marker glides from one received position to the next within 1.2 seconds and stops there. It is never moved ahead. Without motion if the device asks for reduced motion.

## 6. Access log

`locationAccessLogs` now also holds, for parents: the child, the trip, the way (`request` or `subscription`), whether it was allowed, start, end, and why it ended or was refused. It holds no positions. Entries expire after 180 days. `GET /tracking/access` shows them to people with the audit right, and can filter by child and by refused access. For the deletion of a child's data (Phase 13) there is an index on the child.

## 7. Nothing stays behind

- Views and positions are kept in memory only. Answers of the API carry `Cache-Control: no-store`.
- Logout, or the loss of access, empties them and closes the connection.
- The browser keeps **map pictures** of OpenStreetMap in its normal cache. They show an area, not a bus or a time.

## 8. Addresses of the API

All need `own.children`. A child of somebody else is answered like one that does not exist, and recorded.

| Address | Purpose |
|---|---|
| `GET /parent/children` | Own children with today's state, without positions |
| `GET /parent/children/:id/live` | One child, with the position where allowed |
| `GET /parent/children/:id/schedule?days=7` | Planned days, up to 14 |
| `GET /parent/children/:id/history` | Earlier trips at the own stop and the school |

Socket.IO: `child:subscribe`, `child:unsubscribe` from the client; `child:position`, `child:changed`, `child:removed`, `resync` from the server.

The **history** lists trips on which the child had a seat. It shows when the bus arrived, not whether the child was there.

## 9. Messages

Nothing is sent yet, and the portal says so. Settings lists the seven kinds that are planned for Phase 10. The choice of channel (application, email, phone) is already stored.

## 10. Trying it out

`family1@coimbatore.example.com` and `family1@chennai.example.com` have five children: two on different buses, one on the waiting list, one whose transport is paused and one without transport. Password in `.env.demo`. To see a bus move, run `npm run gps-sender -- --trip <id>` with the trip of one of them.
