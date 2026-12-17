# 06 Decisions

**Updated:** 16 December 2026, Phase 1

## 1. The nine mentor decisions

"Default" is what the project uses until someone decides otherwise. All defaults can be changed later; the last column shows when a change starts to cost rework.

| # | Question | Default | Status | Who decides | Needed before |
|---|---|---|---|---|---|
| M1 | What is the "naive baseline" for route optimisation? | Group stops by direction around the school until each bus is full, then always drive to the nearest next stop. Same limits and distances as the optimiser ([04, section 2.4](04-ai-integration-contract.md#24-baselines)) | **Approval needed.** Agreed on 16 December: it must be documented before evaluation. The definition itself is still open | Mentor | Phase 8 |
| M2 | What is the shared ETA baseline? | Remaining road distance ÷ expected speed by time of day, plus planned stop time ([04, section 3.1](04-ai-integration-contract.md#31-shared-baseline)) | **Approval needed.** Same as M1 | Mentor | Phase 5 |
| M3 | When does a parent lose live tracking? | When their child is dropped off or marked absent, or when the trip ends, whichever comes first | **Approved** on 16 December: at the child's drop-off, and never beyond the active trip. "Marked absent" is an addition in the same spirit | – | – |
| M4 | What can a parent see on the map? | The bus, their own stop and the number of stops before it. Other stops are hidden | **Approval needed.** Privacy choice | Business or mentor | Phase 6 |
| M5 | How is simulated data kept separate? | In its own database, `bell_sim`, on the same MongoDB server | Technical default, in use | – | Phase 7 |
| M6 | May a model trained on simulated data serve real trips? | No. Real trips use the baseline until an administrator enables a model | **Approval needed.** Affects what parents are told | Business or mentor | Phase 9 |
| M7 | How long is data kept? | GPS and ETA history 90 days; notifications and location access logs 180 days; audit logs 1 year | **Approval needed.** May have legal requirements | Business | Any use with real families |
| M8 | How many schools? | One. Records keep a school reference, so more can be added | Technical default | – | Phase 3 |
| M9 | Which optional features are included? | Web Push and email: yes. QR attendance and Docker: only if time allows | **Approval needed.** Affects scope | Mentor | Phase 12 |

None of the open decisions blocks Phase 2.

## 2. Principles approved on 16 December 2026

- AI-generated routes are proposals until an administrator approves them.
- The route and ETA baselines are defined and documented before any evaluation.
- Training and test data are separated by complete trips. The plan goes further and separates them by whole days, so trips that shared the same traffic and weather are never split between the two.
- AI accuracy is reported as measured, whether or not it meets the target.
- The standard ETA calculation continues whenever the AI service is unavailable.

## 3. Open question: demonstration city

The approval names "Cbe, Tamil Nadu" as the primary city but asks for the map of Chennai. "Cbe" is the usual short form of Coimbatore.

Both maps are built. `CITY=coimbatore` is the current setting, because the approval calls it the primary city. To switch:

1. Set `CITY=chennai` in `.env`.
2. Run `npm restart`.

## 4. Decisions made during Phase 1

| Decision | Reason |
|---|---|
| Use the installed `mongod.exe` program with separate data, settings, port and login | Avoids a second copy of about 600 MB. The existing service, its settings and its data are not read or changed. `MONGOD_PATH` can point to another copy |
| Require a login for MongoDB and Redis, even locally | Other programs on the computer cannot read the data. The application's login works only for the project's databases |
| Keep the database administrator's password in a separate file, `.env.admin` | The application never receives it |
| Refuse MongoDB port 27017 outside production | Protects the existing databases even if a setting is wrong |
| Block packages from running their own install scripts | Reduces the risk from a compromised package. It also blocked a usage-tracking script that comes with Swagger UI |
| Refuse all real-time connections until login exists | Live data cannot be exposed by accident before Phase 2 |
| Add each package in the phase that first uses it | Keeps the project small. All approved packages were checked for compatibility now. bcrypt and jsonwebtoken are already installed for Phase 2 |
| Use the installed Chrome for browser tests | Avoids downloading a browser outside the project folder |
| Serve the map preview from generated files | A temporary, development-only route. Phase 3 replaces it with stops from the database |
