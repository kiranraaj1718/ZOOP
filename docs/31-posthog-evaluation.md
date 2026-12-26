# PostHog: verification and privacy-safe proposal

For the owner. Status on 26 December 2026: **PostHog is not integrated, and nothing here activates it.**

## 1. Verification

Searched the whole repository on 26 December 2026, without `node_modules`: no `posthog` in any source file,
configuration, HTML page or document; no `posthog-js` or other PostHog package in `package-lock.json`; and no
PostHog address in the content security policy (`shared/csp.js`: `connect-src` is the site itself and the two Firebase
addresses of phone alerts). The browser therefore cannot send anything to PostHog today: the policy would block it.

ZOOP collects no product analytics. Firebase Analytics is switched off in the Android app
(`firebase_analytics_collection_deactivated`), and Google Analytics was declined when creating the Firebase project
(`docs/field/firebase-setup.md`).

## 2. What ZOOP already measures, and what PostHog would add

| Need | Already in ZOOP | PostHog |
| --- | --- | --- |
| Service health, outages, restarts | Status page, health history (7 days), monitoring alerts to Super Admin | Not suited: it must not replace health monitoring |
| API latency and errors | Monitoring page (per route template) | Not suited |
| Front-end script errors | Counted by kind and page (`POST /api/v1/client-errors`), no text | Error tracking with messages and stack traces |
| Which screens office staff use, and where they give up | Not measured | Product analytics (events, funnels) |
| Session recordings | None | Available; must stay off (section 3) |

The one real gain is product analytics for the office portal, and error details beyond a count.

## 3. Privacy rules for any integration

1. **Children and families:** India's Digital Personal Data Protection Act 2023 forbids tracking or behavioural
   monitoring of children and targeted advertising directed at them. No analytics run on the parent, student or driver
   pages, the login and password pages, or anywhere a live position is shown. The lawyer confirms this with the other
   points in `docs/22`.
2. **Office portal only**, and only after the owner approves and the privacy notice says so.
3. **Off by default:** no session recording, no automatic capture of clicks and inputs, no heatmaps, no surveys. In
   `posthog-js` this means `disable_session_recording: true`, `autocapture: false`, `capture_pageview: false` (pages
   sent by hand as route templates such as `/trips/:id`), and `mask_all_text: true`. The exact option names are checked
   against PostHog's documentation at integration time.
4. **Nothing personal:** no names, e-mail addresses, phone numbers, student or trip IDs, tokens or coordinates in any
   event or property; no `identify` with a real ID (a random ID per office account at most); client IP addresses
   discarded in the project settings.
5. **Where the data goes:** PostHog Cloud has US and EU regions. Use the EU region, or self-host on the owner's own
   infrastructure. Retention as short as the plan allows.
6. **Access:** the PostHog project is visible to the owner only. Its key is a public client key, but the project
   settings are protected by the owner's account with two-factor sign-in.

## 4. Proposal (only after approval)

1. Owner: create a free PostHog project in the EU region with session recording off and IP discarding on.
2. Code (about 3 hours): load `posthog-js` lazily on office pages only, with the settings of section 3. Add the PostHog
   address to `connect-src` (CSP in `shared/csp.js`, `deploy/web/Caddyfile`, `docs/18`), a setting to switch it on
   (`POSTHOG_KEY`, unset by default), a test that no family, student, driver or login page loads it, and a test that
   no event carries a forbidden field (the same patterns as `scripts/check-log-privacy.mjs`).
3. Privacy notice and `docs/22` updated before it is switched on.

**Recommendation:** leave PostHog off for the pilot. The monitoring page and the error counts cover what the pilot
needs. Decide on product analytics for the office portal after the pilot, with the lawyer.
