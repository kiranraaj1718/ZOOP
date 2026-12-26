# Owner checklist: from this branch to the supervised pilot

This is the order of the owner's own steps. Each step names the detailed instructions, which are not repeated here:
- the deployment guide: [docs/review/deployment-guide.md](../review/deployment-guide.md);
- this folder.

**[approval]** marks a step that changes an outside service or account; it needs the owner's explicit decision at
that moment. Windows 1 and 2 do none of these steps: no push, no remote, no Atlas change, no deployment, no
purchase.

## 0. Where things stand

- `enhance/infrastructure-verification` (local, from `6283b81`) holds this work, **uncommitted**. Suggested commits
  are in the final report.
- GitHub: `https://github.com/kiranraaj1718/ZOOP`. Its `main` has its own README-only history, unrelated to this
  repository's.
- Commits in this repository name the work account (DR-36). Decide before pushing whether to push as they are, or
  from a publishing copy with the identity rewritten (deployment guide 4.3).

## 1. Commit locally (owner, 10 minutes)

```sh
cd C:/project/bell/.claude/worktrees/infra
git status
git add -A && git commit        # use the messages from the final report; your own identity (git -c user.name=... -c user.email=...)
```

## 2. Run CI on GitHub without touching `main` (DR-39) **[approval: push]** (owner, 15 minutes plus 30–90 minutes of CI)

A pull request into `main` is not possible, because GitHub cannot compare unrelated histories.
`workflow_dispatch` ("Run workflow") only appears once a workflow file is on the default branch, which today holds
only the README. Two ways remain. Neither touches `main`. Do not merge the histories, do not force-push, do not push
`main`.

The commands run in the publishing copy `C:\bell-publish`, whose `origin` already points at
`https://github.com/kiranraaj1718/ZOOP.git` (docs/30, 3.4). In another copy, `git remote add origin <that address>`
once, by the owner only.

- **Option A, the baseline** (works with the workflows as they are at `6283b81`). The workflows run on every pull
  request, whatever its target:

  ```sh
  git push origin 398a941:refs/heads/ci/base          # a base branch at main's local commit, an ancestor of the baseline
  git push origin integration/bell-final               # the verified baseline 6283b81
  ```

  Then open a pull request `integration/bell-final` → `ci/base` on GitHub, **never merged**. "CI" and "Containers"
  run on it.
- **Option B, this branch** (it carries the new triggers): `git push origin enhance/infrastructure-verification`.
  "CI" and "Containers" run on the push. A pull request into `ci/base` runs them too.

Each run uses the free Actions minutes on a private repository: about 15 to 25 for CI and 30 to 60 for the six images
(2,000 free a month on GitHub Free). Push again only when needed.

1. Watch: GitHub → Actions, or `gh run list --branch enhance/infrastructure-verification` and `gh run watch`.
2. Evidence: keep the run URLs. If something fails, download the logs (`gh run download <run id>`, or "Download log
   archive") and give them to Window 2. Window 2 fixes the cause locally, and you push again.
3. Expected:
   - **CI:** lint, unit and integration tests (backend, frontend, scripts, Python), audits and a secret scan;
   - **Containers:** six image builds, `deploy/test/containers.sh` (non-root users, image contents, health,
     outages of MongoDB, Redis, OSRM and the AI service without restarting the API, a crash and its restart,
     resources, graceful stop, one backup run with its restore check, the log privacy check) and the Trivy scan.

   **Until a green run exists, the images count as not built: there is no Docker on the development computer.**
4. Later, for deployments: Railway deploys the branch `production`. One way that needs no merge: push `production`
   from the verified commit (`git push origin <commit>:refs/heads/production`), and in GitHub → Settings → General set
   the default branch to the verified branch, so its workflows become dispatchable. The README-only `main` can stay
   until you decide what to do with it.

## 3. Secrets (owner, 20 minutes): deployment guide 3

No new server secret comes from this branch. New and local only: `FIELD_DATA_KEY` (field-data.md, section 2),
generated once and kept in the password manager.

## 4. MongoDB Atlas **[approval: Atlas change]** (owner, 60–75 minutes): deployment guide 6

- Network access: only the static outbound IPs of `api` and `backup` (`/32`).
- Users: the app's own (readWrite on `bell`, and on `bell_sim` only if the simulation is enabled), `bell_backup`,
  `bell_prepare`, and the optional `zoop_readonly` (role read) for the read-only checks.
- **This branch adds one index.** Prepare before deploying (database-verification.md, section 2): dry run, then
  `--apply`, then the dry run again.
- Read-only check afterwards: `node scripts/db/atlas-readonly-check.mjs` (database-verification.md, section 3).

## 5. Cloudflare R2 backups **[approval: account]** (owner, 30 minutes): deployment guide 7

A bucket and an API token limited to that one bucket (object read and write). The archives are already encrypted
(AES-256-GCM) before upload. Backups run twice a day (DR-47): set `BACKUP_TIMES_UTC=05:00,17:00` on both `api` and
`backup`, and keep the backup service's cron at `0 5,17 * * *`. During the pilot the paper sheets stay the record of
truth (database-verification.md, 4.2). Continuous backup on Atlas (paid) stays your decision.

## 6. Firebase phone alerts **[approval: Firebase project]** (owner, 20–30 minutes): firebase-setup.md

Create a project with the Android apps `transport.bell.driver` and `transport.bell.driver.fieldtest`, and a web app.
Fill `FCM_SERVICE_ACCOUNT_JSON`, `FCM_WEB_CONFIG_JSON` and `FCM_VAPID_KEY` in Railway. `google-services.json` stays
out of Git. Then the delivery tests, each session approved: alert-delivery-test-plan.md, cases N1–N15, test accounts
and the owner's phones only.

## 7. Email, optional (owner, 30–60 minutes): deployment guide 9

Any SMTP provider's free tier, or none. Without email, urgent alerts reach the office in the app and by phone alert,
and password recovery for office accounts goes through Super Admin. Nothing is bought.

## 8. Railway **[approval: Railway Pro, cost limits]** (owner, 60–90 minutes): deployment guide 10

- `.railway/railway.ts` already names `kiranraaj1718/ZOOP`. Check it with `railway config plan`.
- Variables: `deploy/production.env.example`. New in this branch, on `api`:
  - `HEALTH_READY_AFTER_FIRST_SUCCESS=true` (DR-40: no restart loop during an Atlas outage);
  - `MEMORY_LIMIT_MB=1024`;
  - `WEB_HEALTH_URL=http://web.railway.internal:8080/healthz`;
  - `SIMULATION_PHONE_ALERTS=false`;
  - the `ALERT_*` thresholds (defaults shown in the file).
- For the student pilot (stage 5): `SIMULATION_ENABLED=false`, so there is no demo access.

### 8.1 Health checks (DR-40), as verified against Railway's documentation on 26 December 2026

Railway sends its check (host `healthcheck.railway.app`) to `healthcheckPath` and switches to a new deployment only
once it answers 200. The timeout is 300 s by default; `railway.ts` sets 120 s for `api`. After that, Railway keeps
checking each replica, and restarts an unresponsive replica according to its restart policy.

ZOOP therefore answers in three ways:
- **Liveness** (`GET /api/v1/health`): 200 while the process runs.
- **Deployment readiness** (the status of `GET /api/v1/health/ready`): 503 until the database has answered once,
  then 200.
- **Dependency health** (the body of `/health/ready`): `status` and `deployment`, and each part's state. A later
  Atlas outage shows there as `unavailable`, without a 503, so Railway does not restart a server that would
  reconnect by itself. A real failure, such as a crash or a hang, still fails the check and is restarted.
- Set `HEALTH_READY_AFTER_FIRST_SUCCESS=false` to answer 503 on every outage.

Window 1 agreed to this direction.

## 9. Deploy (owner, 60–90 minutes): deployment guide 11

Push `production` from the verified commit. Watch the deployment until readiness is 200 and the Status page is green.

## 10. After deploying (owner and Window 2, 2–3 hours): deployment guide 12, plus

- The uptime check: repository variable `ZOOP_SITE_URL` (monitoring.md, section 4).
- The Status page's monitoring panel as Super Admin: every tile has a value, or says "Not measured".
- The restore drill on Atlas (database-verification.md, 4.3), timed, with the result recorded.

## 11. Android builds (owner, 30 minutes)

- **Field-test build**, for the test plans only. It is debug-signed and installs next to the release app:

  ```sh
  BELL_APP_URL=https://<public address> npm run build:fieldtest --workspace driver-app
  ```

  It gives `driver-app/android/app/build/outputs/apk/fieldtest/app-fieldtest.apk`. The last local build is described
  in `docs/test-results/android-fieldtest-apk-2026-12-26.txt`.
- **Release build**, for drivers:
  1. Make the signing key once, outside the repository, and back it up. Losing it means drivers must reinstall:

     ```sh
     keytool -genkeypair -v -keystore C:/Users/<you>/zoop-release.jks -alias zoop -keyalg RSA -keysize 4096 -validity 10000
     ```

  2. Make `driver-app/android/keystore.properties` (ignored by Git) with `storeFile`, `storePassword`, `keyAlias`
     and `keyPassword`.
  3. Build: `BELL_APP_URL=https://<public address> node driver-app/build.mjs release`.
  4. Check the signature: `apksigner verify --print-certs app-release.apk` (Android build tools).
  5. Install on the pilot phone with `adb install` or by file. Google Play is not set up.

## 12. Physical verification still to do (nothing here has evidence yet)

| What | Plan | Needs |
| --- | --- | --- |
| Background GPS: screen off, locked, minimised, battery saver, permission changes, network loss and switching, process kill, restart, GPS loss, long sessions (F1–F23) | [android-test-plan.md](android-test-plan.md) | 1–2 Android phones, the field-test build, the deployed site |
| Phone alerts: registration, foreground and background, locked screen, denied permission, invalid token, offline phone, retries, duplicates, expiry, resolution, acknowledgement and escalation (N1–N15) | [alert-delivery-test-plan.md](alert-delivery-test-plan.md) | The Firebase project, test accounts, the owner's phones, approval per session |
| Battery, data, CPU, memory, temperature at 5, 10, 15 and 30 s | [battery-and-data.md](battery-and-data.md) | 1–2 phones, 8 runs of 1 hour each per phone |
| Native queue test on a phone (`SqlitePositionQueueTest`) | `driver-app/android`: `./gradlew connectedDebugAndroidTest` (instrumented tests run on the debug build) | A phone over USB |
| Supervised pilot, stages 1–5 | [pilot-plan.md](pilot-plan.md) | The bus, driver, attendant and observer; permissions and legal confirmation for stage 5 |
| Real-world ETA accuracy | [field-data.md](field-data.md) | Pilot stages 2–5 |
| Container builds and tests | Section 2 above | A green GitHub Actions run |
| Recovery objectives in production | [database-verification.md](database-verification.md), 4.3 | Atlas and R2, approval |

## 13. Approvals still needed

1. The push for CI (section 2) and the identity decision (section 0).
2. Atlas changes: users, network and the index (section 4).
3. The R2 account and bucket (section 5); later, whether to buy Atlas continuous backup (DR-47).
4. The Firebase project (section 6), and each alert delivery test session.
5. The Railway Pro plan and its cost limits (section 8).
6. The second backup run, or Atlas continuous backup (paid) (database-verification.md, 4.2).
7. Each pilot stage gate (pilot-plan.md); for stage 5: written safety approval, school and parent consent, and the
   lawyer's confirmation.
8. Any change of the GPS interval on real trips (battery-and-data.md, section 5).
9. PostHog: stays off (docs/31). It would need its own approval.
