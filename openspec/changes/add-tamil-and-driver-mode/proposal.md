# Change: Tamil language and a simple driver mode

## Why

Audit U-01, U-02 and S-07 (`docs/21-product-audit-and-improvement-plan.md`):

- **U-01:** Bell has no language support at all. Every text is written in English in the components, and no Tamil exists.
- **U-02:** The driver screens use the shared `Button.svelte` (16 px icons, normal size).
- **S-07:** Every dialog can be opened while the bus is moving, and problem reports need typing (`frontend/src/pages/DriverTripPage.svelte:256,335`).

## Owner decisions (24 December 2026)

- English and Tamil **throughout all relevant interfaces**, office screens included.
- Wording must be understandable to non-technical drivers, parents and school staff.
- A native-speaker check is arranged before any real-world use.

## What Changes

- **i18n without a new dependency:**
  - a small `t(key, values)` helper with English and Tamil dictionaries in `frontend/src/i18n/`;
  - language chosen per user (stored on the user, default English) and switchable on the login page and in the menu;
  - Tamil numerals are not used (Western digits stay); dates and times follow `ta-IN` formatting.
- **Scope:**
  - every screen of every role: driver, attendant, parent, student, Transport Staff, Transport Admin and Super Admin;
  - every notification text (server-side dictionary, in the recipient's language at creation);
  - every error message.

  The driver, parent and student screens come first. Printed reports and CSV headers stay English, with a Tamil option where a school asks for it.

- **Translation quality:** a native Tamil speaker named by the owner reviews every string. Strings not reviewed are marked and fall back to English, never to machine output shown as final.
- **Driver mode:**
  - one primary action at a time, at least 56 px touch targets and 18 px text;
  - icons always with words, and high contrast tested with axe;
  - preset problem reports (breakdown, accident, medical, traffic, road closed, student unwell) with optional text.
- **Moving guard:**
  - Above 10 km/h (GPS speed, sustained 10 s), only SOS, Emergency and "I've stopped" stay active. The other actions show "Stop the bus to use this".
  - The guard is lifted after 10 s below 3 km/h.
  - The guard never blocks SOS.

## Impact

- **Affected capabilities:** `localisation`, `driver-mode` (new).
- **Frontend:** a new `frontend/src/i18n/` folder; the driver, parent and student components; `Button.svelte` gains a `size="large"`; `DriverTripPage.svelte`.
- **Backend:** `user.language` (optional, `en` or `ta`); notification texts take the language from a dictionary; `services/notificationService.js` `wordsFor`.
- **Data:** an optional field only.
