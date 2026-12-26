# Change: Push, preferences, announcements and offline views

## Why

Audit N-01 to N-03, X-05 and R-04 (`docs/21-product-audit-and-improvement-plan.md`):

- Notifications reach only users with the app open. The parent preferences show email and phone as "coming soon" (`frontend/src/components/ParentPreferences.svelte:12-14`).
- Parents cannot choose which kinds they receive.
- The office cannot send an announcement, such as a rain holiday or a route change.
- Office roles have no self-service password recovery.
- Offline, parent and office screens show no data.

## Owner decisions (24 December 2026)

- **Push uses Firebase Cloud Messaging (FCM)**, not VAPID Web Push. The FCM sender, token registry and delivery states are built in `add-student-safety-alerts` for urgent office alerts; this change extends them to parents, students and every notification kind.
- **SMS and email are designed as adapters only.** No paid service is purchased or activated.

## What Changes

- **FCM push:**
  - Reaches the installed PWA and browsers through the Firebase JS SDK, and the Android driver app natively. iOS web push works only for an installed home-screen web app (iOS 16.4+).
  - Each stored notification is delivered by push, with retries (3 attempts, back-off 10 s, 60 s, 5 min). The delivery state (`sent`, `failed`, `expired_subscription`) is kept per channel. Dead subscriptions are removed.
  - Urgent alerts use high priority.
- **Optional email** (office roles only, a free-tier SMTP provider chosen by the owner): urgent alerts and the daily summary, plus "Forgot password" for office roles. Parents and drivers keep the office-issued reset link, because an email address is not assumed for them.
- **Optional SMS** (paid, needs approval and DLT registration): only for `sos` and `unaccounted_student` to the school's escalation numbers. It is behind `SMS_ENABLED=false` by default.
- **Preferences per kind:**
  - Parents choose approaching, arrived, delay, trip started and completed, push on or off, and quiet hours.
  - Safety and trip-cancelled messages cannot be turned off and ignore quiet hours.
- **Announcements:** office users with `notifications.send` (a new permission for Transport Admin) send a short message to a school, route or direction, now or at a set time. Parents and students of that scope receive it once. Announcements are audited and limited to 10 a day per school.
- **Offline last-known views:** the parent Home and Live pages and the office dashboard keep their last successful response and show it offline with "Offline – as of 08:12". Positions shown that way are marked "last seen", never "live".

## Impact

- **Affected capabilities:** `push-notifications`, `notification-preferences`, `announcements`, `offline-views` (new).
- **Backend:**
  - `services/notificationService.js` (channel delivery, retries), the `fcmService.js` from `add-student-safety-alerts`, a new optional `mailService.js`, a new `announcementService.js`;
  - models: `deviceTokens` (from `add-student-safety-alerts`), optional `deliveries[]` on notifications, `parent.preferences`, `announcements`;
  - permission `notifications.send`.
- **Frontend:** the service worker push handler in `pwa.js`, `ParentPreferences.svelte`, a new announcement page, and the offline cache in `services/api.js`.
- **Costs:** FCM 0 (Firebase project, free); email 0 at pilot volume; SMS optional and paid (approval).
