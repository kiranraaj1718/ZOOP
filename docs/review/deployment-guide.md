# Bell deployment guide: from the local branches to Railway

Prepared 25 December 2026 (evening) on `enhance/deployment-readiness` for the owner, Window 1 (application
integration) and Window 2 (deployment). **Nothing in this guide has been carried out.** Every command is for the owner
to run by hand, or for a window to run only when the owner says so. No credential appears here; every secret is made
on the owner's computer and goes only into the owner's password manager and Railway's variables.

This guide is the step-by-step order. The details it points to stay where they are:
[deploy/README.md](../../deploy/README.md) (services and files),
[deploy/production.env.example](../../deploy/production.env.example) (every setting),
[deployment-runbook.md](deployment-runbook.md) (smoke tests S1 to S20, backup verification, rollback, phone and pilot
checklists), [docs/29-supervised-pilot-checklist.md](../29-supervised-pilot-checklist.md) (on `integration/bell-final`)
and the [defect register](defect-register.md). Where the runbook and this guide differ, this guide is newer.

Times are estimates for one person doing the step for the first time. "Verified" means run here on 25 December 2026;
nothing was run on Railway, GitHub, Atlas, Cloudflare or Firebase.

## 1. Where things stand

| Branch | Commit | State |
| --- | --- | --- |
| `main` | `398a941` | Frozen baseline. Not changed |
| `enhance/pilot-readiness` | `cf6e3bc` | Frozen. Runs the local Atlas demo |
| `enhance/safety-security` | `9c52993` | Completed source branch. Not changed |
| `integration/bell-final` | moving (Window 1) | Holds all application work and, since merge `e7ea853`, this branch's `290378e` |
| `enhance/deployment-readiness` | this branch | `290378e` plus the commits of 25 December evening (backup fix, container checks, this guide) |

Verified on 25 December 2026:

- A trial merge of this branch's new commits into `integration/bell-final` (`88a3169`), in a throwaway worktree:
  no conflict; lint clean; script tests 86 passed, 4 skipped; backend unit tests 182 passed, 1 skipped; deployment
  checks 12 of 12. The container test's DR-01 requests, run in memory against the merged code, 10 of 10.
- Secret scan (gitleaks 8.30.1) of all 114 commits on every branch: no leaks. Largest file in all history: the 2 MB
  map. No APK, keystore, `google-services.json` or `.env` anywhere in history.
- Docker is not available on this computer (no Docker, Podman or WSL distribution), so **the six images have never
  been built**. Their first build and the container test run on GitHub Actions after the push (section 4).

## 2. Who does what, and what can run at the same time

| Window | Owns | Does not touch |
| --- | --- | --- |
| **Owner** | Accounts, payments, every Atlas change, every secret, GitHub push, `production` moves, Railway variables, Android signing key, approvals | — |
| **Window 1** (`integration/bell-final`, `.claude/worktrees/safety`) | Application code, Android app, the merge of this branch into the integration, the full regression, the merge into `main` (with approval) | Deployment files except by merge |
| **Window 2** (`enhance/deployment-readiness`, `.claude/worktrees/deploy`) | `deploy/`, `.railway/`, `.github/`, `.dockerignore`, `.gitleaks.toml`, deployment documents; reading CI and Railway logs; technical smoke tests | Application code, Window 1's worktree, databases and ports |

Can run in parallel, because they touch different things:

- **Tonight:** Window 1's regression ∥ the owner's account set-up (sections 3, 7, 8, 9, 10) ∥ Window 2 (done).
- **Deployment day:** the Atlas preparation (section 6, owner) ∥ the Railway project set-up (section 5, owner with
  Window 2 reading the plan) ∥ the Android signing key (section 13, owner). Smoke tests: Window 2's technical checks
  ∥ the owner's logins per role.

Must not run in parallel: two people changing Railway variables; anything on Atlas while the database preparation
runs; any commit to the repositories between the freeze (section 4.1) and the push.

## 3. Secrets: how to make and keep them (owner, 20 minutes)

Make each secret in PowerShell on the owner's computer. The value goes straight to the clipboard and is never
shown or saved in a file. Paste it into the password manager first, then into Railway.

```powershell
# 32 random bytes as base64: JWT_SECRET, MFA_ENCRYPTION_KEY, BACKUP_ENCRYPTION_KEY
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | Set-Clipboard
# 48 hex characters: AI_INTERNAL_KEY, REDIS_PASSWORD, the Atlas user passwords, the Android key passwords
node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))" | Set-Clipboard
```

| Secret | Where it goes | If it is lost | Changing it later |
| --- | --- | --- | --- |
| `JWT_SECRET` | `api` | Make a new one | Any time; everyone logs in again |
| `MFA_ENCRYPTION_KEY` | `api` | Every second factor must be set up again | Do not change |
| `AI_INTERNAL_KEY` | `ai`; `api` refers to it (`${{ai.AI_INTERNAL_KEY}}`) | Make a new one | Any time; both redeploy |
| `REDIS_PASSWORD` | `redis`; inside `api`'s `REDIS_URL` (`${{redis.REDIS_PASSWORD}}`) | Make a new one | Any time; both redeploy |
| Atlas `bell_app` password | `api` `MONGODB_ATLAS_URI` | Reset in Atlas | Any time |
| Atlas `bell_backup` password | `backup` `BACKUP_MONGODB_URI` | Reset in Atlas | Any time |
| `BACKUP_ENCRYPTION_KEY` | `backup`, and the owner's computer for restores | **Every backup made with it is unreadable** | A new key applies to new backups only; keep the old one as long as its backups |
| R2 access key and secret | `backup` | Make a new token | Any time |
| Firebase service account key | `api` `FCM_SERVICE_ACCOUNT_JSON` | Make a new key | Delete the old key in Firebase |
| SMTP password | `api` | Provider resets it | Any time |
| Android keystore and its two passwords | Owner's computer and password manager only | **Installed apps can no longer be updated**; every phone must uninstall and reinstall | Never |

Hex values need no escaping inside a `mongodb+srv://user:password@...` address or `REDIS_URL`. Never paste a secret
into chat, an issue, a commit, a screenshot or a file inside a repository.

## 4. GitHub: private repository under the personal account, and the manual push

> **Superseded on 27 December 2026; do not follow this section.** The repository is the public `kiranraaj1718/ZOOP`
> under the personal account, published from a fresh copy with one initial commit by the personal identity (no
> rewrite of the old history). GitHub's `main` is not used for releases. The current procedure is in
> [deploy/README.md, GitHub](../../deploy/README.md#github) and [deployment-runbook.md](deployment-runbook.md),
> sections 1 and 6. The text below is kept as the record of the earlier plan.

The repository goes only to a **private repository under the owner's personal GitHub account**, never a work
account, organisation or credentials. The windows do not push, add remotes, change credentials or change Git
settings; every command here is the owner's.

### 4.1 Before: freeze and decide (owner and Window 1, 10 minutes)

1. `integration/bell-final` holds everything (both windows' work merged), its full regression is green, and its final
   commit is the one named in `docs/28-final-development-report-2026-12-25.md`'s hand-over. **`main` stays at
   `398a941`**: it changes only when the owner approves, through the pull request of step 4.4.
2. Both windows stop committing until the push is done. Anything committed later in the old repository has other
   commit IDs than the published one (step 4.3) and must be carried over (step 4.6).
3. **Commit identity.** Every commit names the work account as author and committer, from this repository's own
   `.git/config` (not a global setting). One commit message (`783242f`) and, in that commit's version, four documents
   name the organisation; the current documents do not (integration, 25 Dec). Choose:
   - **A (recommended):** rewrite names, addresses and that message in a fresh copy before the first push (step 4.3).
     Every commit ID changes; no file changes.
   - **B:** push as it is. The work account's name and address stay visible to everyone with access to the repository
     and are not linked to the personal account.

### 4.2 Personal account and repository (owner, 15 minutes)

1. Sign in to github.com with the **personal** account. Settings → Password and authentication: two-factor
   authentication on. Settings → Emails: "Keep my email addresses private" on; note the `…@users.noreply.github.com`
   address shown there for step 4.3.
2. Plan: **GitHub Free** has no branch protection or rulesets for private repositories; **GitHub Pro** (about USD 4 a
   month; confirm on github.com/pricing) adds them, and more Actions compute (section 15). Without Pro, nothing stops a
   direct push to `main` or `production`; Railway still deploys a `production` commit only after its checks pass.
3. New repository: owner = the personal account, name `bell`, **Private**, no README, no `.gitignore`, no licence.

### 4.3 Publishing copy and identity rewrite (owner, 20 minutes, Git Bash)

Run in **Git Bash**. `C:\bell-publish` is a new folder outside every existing checkout. The original repository
`C:\project\bell` and the windows' worktrees are only read: nothing in them changes, and the copy has no way back to
them (its `origin` is removed at once).

```sh
# 1. The copy: the two branches to publish, nothing else.
git clone --no-local --branch integration/bell-final /c/project/bell /c/bell-publish
cd /c/bell-publish
git branch main origin/main
git remote remove origin                  # no path back to the original repository
git branch --list                         # exactly: integration/bell-final and main
git log --oneline -1 integration/bell-final   # the final commit of the report's hand-over
git log --oneline -1 main                 # 398a941
git tag baseline-2026-12-23 398a941       # the frozen baseline (DR-37)

# 2. Only for choice A. No apostrophe in the name, or quote it accordingly.
export BELL_NAME='<your name>'
export BELL_EMAIL='<id>+<username>@users.noreply.github.com'
git config user.name "$BELL_NAME"         # this copy only, never --global
git config user.email "$BELL_EMAIL"
git log --reverse --topo-order --format=%H integration/bell-final > /c/bell-old-ids.txt
FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch \
  --env-filter 'export GIT_AUTHOR_NAME="$BELL_NAME" GIT_AUTHOR_EMAIL="$BELL_EMAIL"
                export GIT_COMMITTER_NAME="$BELL_NAME" GIT_COMMITTER_EMAIL="$BELL_EMAIL"' \
  --msg-filter 'sed "s/[Ss]harp[Aa]bacus/work account/g"' \
  --tag-name-filter cat -- --branches --tags
git log --reverse --topo-order --format=%H integration/bell-final > /c/bell-new-ids.txt
paste -d ' ' /c/bell-old-ids.txt /c/bell-new-ids.txt > /c/bell-commit-map.txt   # old ID -> new ID
```

Check before pushing (all of them):

```sh
wc -l < /c/bell-old-ids.txt; wc -l < /c/bell-new-ids.txt                      # the same number
while read old new; do [ "$(git rev-parse "$old^{tree}")" = "$(git rev-parse "$new^{tree}")" ] \
  || echo "DIFFERENT FILES: $old $new"; done < /c/bell-commit-map.txt         # prints nothing
git log --format='%an <%ae> | %cn <%ce>' --branches --tags | sort | uniq -c   # one line: your name and address
git log --format=%B --branches | grep -ci 'sharp[a]bacus'                     # 0
git grep -il 'sharp[a]bacus' integration/bell-final -- . | wc -l              # 0
git status                                                                    # clean
git show integration/bell-final:ai-ml/artifacts/eta-lgbm-1.0.0/model.txt | sha256sum   # starts with bbb260d8
git show integration/bell-final:deploy/osrm/coimbatore.osm.pbf | sha256sum             # starts with dd4b2249
git for-each-ref --format='%(refname)' refs/original/ | xargs -r -n1 git update-ref -d   # drop the old refs
git reflog expire --expire=now --all && git gc --prune=now -q   # the old commits leave the copy
git log --format='%an <%ae>' --all | sort -u                    # still one line
```

The tree check proves that the rewrite changed no file. Older documents name commit IDs of the old history
(`398a941`, `cf6e3bc`, …); `C:\bell-commit-map.txt` gives the new ID of each. In the history, commit `783242f`'s own
version of four documents still names the organisation (the current version does not); removing that too would need a
tree rewrite and is not part of this procedure. A secret scan is not needed again for the rewrite (it changes no
file); scan again if anything was committed after the report (`gitleaks git . --config .gitleaks.toml --redact`).

Set the repository in the Railway definition, in this copy, as one more commit on `integration/bell-final`:

```sh
git switch integration/bell-final
sed -i "s#const REPOSITORY = 'OWNER/bell';#const REPOSITORY = '<username>/bell';#" .railway/railway.ts
git diff --stat && git commit -am "Set the GitHub repository for Railway"
```

### 4.4 Push and the first checks (owner, 10 minutes)

```sh
git remote add origin https://<username>@github.com/<username>/bell.git
git push -u origin main                     # 398a941, rewritten: the unchanged baseline
git push origin integration/bell-final
git push origin baseline-2026-12-23
```

The user name in the address makes Git Credential Manager sign in as the personal account (a browser window opens the
first time). If the push is refused for another account's name, Git used a stored sign-in of that account: stop, and
sign in again as the personal account; never push with the work account. Do not push `production` yet (section 11),
do not push any other branch, never use `--force`.

Then on github.com: **New pull request**, base `main`, compare `integration/bell-final`, and create it **without
merging**. The workflows run on pull requests (`ci.yml`, `containers.yml`; a push to a branch other than `main` or
`production` starts none): this is the first build of the six images (section 5). Merge the pull request only when its
checks are green and the owner approves the merge into `main`.

### 4.5 Repository settings (owner, 10 minutes)

- Settings → Actions → General: allow actions; workflow permissions **Read repository contents**.
- Settings → Code security: Dependabot alerts and security updates on (`.github/dependabot.yml` proposes weekly pull
  requests; none merges or deploys by itself).
- With GitHub Pro, Settings → Rules → Rulesets (or Branches):
  - `main`: require a pull request (0 approvals: a single owner cannot approve their own pull request), require the
    status checks `javascript`, `python`, `secrets` and `images`, block force pushes and deletion.
  - `production`: require the same four checks, block force pushes and deletion.
- Without Pro: no protection is available; follow the rule "pull request, green checks, then merge" by hand.

### 4.6 Afterwards

From the push on, **the GitHub repository is the source of truth**. New work starts from a clone of it (for example
`C:\bell-publish`, or a new clone of `https://github.com/<username>/bell.git`), with the personal identity set in that
clone (`git config user.name` and `user.email`, without `--global`). The old repository `C:\project\bell` and its
worktrees stay as an archive; a fix made there after the freeze is carried over with
`git format-patch -1 <old id>` in the old repository and `git am <file>` in the new clone. Every change: branch from
`main`, pull request, checks green, merge. Deploying is a separate step (section 11.4).

## 5. GitHub Actions: the first container build (owner reads, Window 2 interprets; 30 to 90 minutes)

The pull request of step 4.4 (`integration/bell-final` into `main`, not merged) starts two workflows (Actions tab):

| Workflow | Jobs (required checks) | What it proves | Estimated time |
| --- | --- | --- | --- |
| CI | `javascript`, `python`, `secrets` | Lint, every unit and integration test (own MongoDB and Redis), npm and Python audits, a secret scan of every commit | 10 to 15 minutes |
| Containers | `images` | Builds the six images; `deploy/test/containers.sh` runs them as Railway would (production mode, TLS to MongoDB, readWrite-only user, health checks, headers, WebSocket through Caddy, private names, graceful stop, restart, one backup with its restore check); Trivy scans every image and fails on a fixable critical vulnerability | 20 to 30 minutes |

Both run for the first time on GitHub; the time is an estimate. If `images` fails: open the job, copy the log of
the failed step (it holds no secret: every secret in the test is random and exists only during the run) and give
it to Window 2. A fix goes on a branch, then a pull request (section 4.6). **Do not deploy until both are green on
the commit you deploy.**

## 6. MongoDB Atlas: secure connection, users and the database preparation (owner, 60 to 75 minutes)

### 6.1 Network access (after section 10.4 gives the static IPs)

1. Atlas → Network Access → **Add Current IP Address** for the owner's computer (comment "owner laptop", delete
   after the deployment day). This keeps the local demo working when `0.0.0.0/0` goes.
2. Add each static outbound IP of `api` and of `backup` as `x.x.x.x/32`, comment "railway api" / "railway backup".
3. **Remove `0.0.0.0/0`** if present (DR-07). Railway's static IPs may be shared with other Railway customers
   (DR-13): the passwords and least-privilege users below are the real protection; the list is the second one.

### 6.2 Users (Atlas → Database Access)

| User | Privileges | Used by |
| --- | --- | --- |
| `bell_app` | Specific privileges: `readWrite` on `bell`; also `readWrite` on `bell_sim` only if `SIMULATION_ENABLED=true` | `api` |
| `bell_backup` | Custom role `bellBackupJob`: action `insert` on collection `bell.backupRuns`, plus built-in role `read` on `bell` and on `bell_sim` | `backup` |
| `bell_prepare` | `readWrite` and `dbAdmin` on `bell` and `bell_sim`. Tick "Temporary user", 6 hours | the owner's computer, section 6.3 only |

Passwords: 48 hex characters each (section 3). The `api` refuses to start with a user that has administrative roles
(production check). Connection strings use `mongodb+srv://…mongodb.net/`, which is TLS by default.

### 6.3 Back up, check, prepare (in `C:\bell-publish`, after section 4.3)

The scripts read `.env` in the folder they run in. A temporary `.env` keeps this away from the running demo:

```powershell
cd C:\bell-publish
npm ci
Copy-Item C:\project\bell\.env .env             # Git ignores .env
notepad .env   # set MONGODB_TARGET=atlas, MONGODB_ATLAS_URI=<bell_prepare address>, BACKUP_ENCRYPTION_KEY=<the production key>
npm run check-atlas                              # TLS, transactions, change streams; prints only the host name
npm run backup -- --target atlas                 # encrypted, into .data\backups; copy it off the laptop too
npm run restore-check                            # proves that backup restores (temporary mongod)
npm run storage-report -- --target atlas         # stays below 70 % of the tier
npm run prepare-database                         # dry run: lists what is missing; changes nothing
npm run prepare-database -- --apply              # [approval: Atlas change]
npm run prepare-database                         # must say "nothing is missing" for bell and bell_sim
Remove-Item .env
```

Expected from the dry run (the same as Window 1's migration test on copies of the Atlas data,
`docs/test-results/migration-test-2026-12-25.txt`): 10 new collections, 6 new indexes on existing collections, the
role `attendant` added, Super Admin's permissions updated; no existing document changed; a second run changes
nothing. Then the role decision of docs/27 section 3.2 (Transport Admin and `trips.close_exception`), in the Roles
page as Super Admin.

**Rollback:** the new collections and indexes are harmless to the older code (docs/27 section 3.1), so nothing has
to be undone when an older version runs. The backup of step 6.3 is the last resort: restore it into **new** database
names, never over the running ones (runbook section 6).

## 7. Cloudflare R2: encrypted off-site backups (owner, 30 minutes)

1. dash.cloudflare.com with the owner's account → R2 Object Storage → enable R2 (free tier: 10 GB-month; a payment
   method may be asked for).
2. Create bucket `bell-backups`; location Automatic with hint **Asia-Pacific**; storage class Standard; public access
   off (the default).
3. Bucket → Settings → Object lifecycle rules: prefix `bell/daily/` delete after **15 days**; prefix `bell/weekly/`
   delete after **57 days**.
4. Bucket → Settings → Bucket lock rules: prefix `bell/`, keep **7 days** (a stolen key cannot delete the last week).
5. R2 → Manage API tokens → Create API token: permission **Object Read & Write**, **this bucket only**, no expiry.
   Copy the Access Key ID and Secret Access Key (shown once) into the password manager. Note the S3 endpoint
   `https://<account-id>.r2.cloudflarestorage.com`.
6. The values go into the `backup` service (section 10.5). The backups are encrypted before they leave Railway
   (AES-256-GCM with `BACKUP_ENCRYPTION_KEY`); the key is never in the bucket.

## 8. Firebase push notifications (owner, 20 minutes; phones receive pushes only after DR-08 is finished)

Status: the server side is ready (registration of phones and browsers, delivery, status; on `integration/bell-final`).
**Phones cannot receive a push yet**: the Android app does not contain the native push plugin
(`@capacitor/push-notifications`), and browser push is not built. Until Window 1 adds the plugin with the owner's
approval, alerts reach only an open app; during the pilot the office phones parents in an emergency.

1. console.firebase.google.com with the owner's Google account → Add project `bell` (Google Analytics off).
2. Project settings → General → Add app → Android → package name **`transport.bell.driver`** → Register → download
   `google-services.json`. Keep it in the password manager; for the plugin work it goes to
   `driver-app/android/app/google-services.json`, which Git ignores.
3. Project settings → Cloud Messaging: "Firebase Cloud Messaging API (V1)" shows Enabled.
4. Project settings → Service accounts → Generate new private key (a JSON file is downloaded). Then, in PowerShell:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\<file>.json")) | Set-Clipboard
   ```

   Paste into the `api` variable `FCM_SERVICE_ACCOUNT_JSON`, store the JSON in the password manager, then delete the
   file: `Remove-Item "$HOME\Downloads\<file>.json"`.

FCM costs nothing. Leaving `FCM_SERVICE_ACCOUNT_JSON` empty is safe: phone alerts then show "not configured".

## 9. Email and password recovery (owner, 30 to 60 minutes; optional for the first deployment)

Bell sends email only to office roles: urgent alerts and password recovery. It has its own SMTP client (STARTTLS on
587, or TLS on 465). Railway allows outgoing SMTP only on Pro; after the upgrade, redeploy `api` (Railway staff
answers on its community forum; not in the documentation read for this review).

1. Choose any provider with SMTP and a free tier (not compared in this review). Verify the sender address, or the
   domain with its SPF and DKIM records.
2. `api` variables: `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` (the verified
   sender), `PUBLIC_APP_URL=https://<web-domain>` (links in the emails).
3. How recovery works (`add-notification-channels`): "Forgot password" always answers the same, whoever asks. A link
   is sent only to an active office account other than Super Admin, at most one per 15 minutes; it is valid for 30
   minutes and ends every session of that account. Parents, students and drivers keep the office-issued link; Super
   Admin keeps the console reset or a reset by a second Super Admin.
4. Test after deploying (simulation accounts only): a Transport Staff account with a real mailbox asks for a link →
   mail within a minute → the link sets a new password → old sessions end → a second request within 15 minutes sends
   nothing → Audit log shows `auth.recovery_requested` with the outcome. A Super Admin address gets no mail.

Without SMTP, recovery answers "not configured" and the office issues links as today. **SMS** stays off
(`SMS_ENABLED=false`) until a provider and the TRAI DLT registration exist.

## 10. Railway Pro and the six services (owner, Window 2 reads the plan; 60 to 90 minutes)

### 10.1 Account and limits (15 minutes)

1. railway.com: sign in with the personal GitHub account; upgrade the workspace to **Pro** (USD 20 a month, USD 20 of
   usage included). Check that the plan shows Pro and the invoice is paid: SMTP and static IPs need it.
2. Workspace → Usage: alert at **USD 30**, hard limit at **USD 50** (section 15 explains the bound).
3. Install Railway's GitHub app on the personal account with access to **only** the `bell` repository.

### 10.2 Services from `.railway/railway.ts` (20 minutes)

Needs the Railway CLI 5.42.1 or newer, installed by the owner (`npm install -g @railway/cli`).

```powershell
railway login
# Dashboard: New Project → Empty project, name "bell" (environment "production").
cd C:\bell-publish\.railway
npm ci
npm run check                 # TypeScript check of the definition
railway link                  # choose bell / production
railway config plan           # read it; Window 2 can check it with you
railway config apply
```

The plan must show: six services (`web`, `api`, `ai`, `osrm`, `redis`, `backup`); each from `<username>/bell`, branch
`production`, "wait for CI"; region `asia-southeast1-eqsg3a` (Singapore), one replica; the Dockerfile paths; health
paths `/healthz`, `/api/v1/health/ready`, `/livez`, `/nearest/v1/driving/76.9558,11.0168`; restart Always (backup
Never, cron `0 5,17 * * *` = 10:30 and 22:30 in India, matching `BACKUP_TIMES_UTC`; DR-47); and **no variables**. Applying before `production` exists means nothing
builds yet (not verified on Railway: if it builds anyway, the first deployments fail on missing settings, which is
harmless).

Without the CLI, create the same in the dashboard: per service Settings → Source (repository, branch `production`,
"Wait for CI"), Build (Dockerfile path), Deploy (region Singapore, one replica, health check path and timeout, restart
policy, Serverless off; cron on `backup`), Resource limits (1 vCPU; memory web 256 MB, api 1 GB, ai 2 GB, osrm 1 GB,
redis 256 MB, backup 1 GB).

### 10.3 Public address (5 minutes)

`web` → Settings → Networking → Generate Domain, target port **8080**. Note `https://<name>.up.railway.app`; it goes
into `CORS_ORIGINS`, `PUBLIC_APP_URL` and the Android app. A custom domain (DR-31) must be decided **before** the
Android release build: changing it later means a new app on every phone. No other service gets a domain.

### 10.4 Static outbound IPs (5 minutes)

`api` → Settings → Networking → Static Outbound IPs → enable; the same on `backup`. Note the IPs shown for each; they
go into Atlas (section 6.1). They apply from the next deployment.

### 10.5 Variables (30 minutes)

For each service, open Variables → Raw Editor and paste that service's section of
[`deploy/production.env.example`](../../deploy/production.env.example), then replace every `<…>`:

- `api`: `CORS_ORIGINS` and `PUBLIC_APP_URL` = the address of 10.3; `MONGODB_ATLAS_URI` with `bell_app`;
  `JWT_SECRET`, `MFA_ENCRYPTION_KEY` (section 3); `AI_INTERNAL_KEY=${{ai.AI_INTERNAL_KEY}}`;
  `REDIS_URL=redis://default:${{redis.REDIS_PASSWORD}}@redis.railway.internal:6379`; optional
  `FCM_SERVICE_ACCOUNT_JSON` and the SMTP settings. Decide `SIMULATION_ENABLED` (true only for a demonstration on
  `bell_sim`). `MONGODB_URI` may stay as the placeholder.
- `web`: only `API_UPSTREAM=api.railway.internal:4100`.
- `ai`: `AI_INTERNAL_KEY` (the value itself). `osrm`: as in the template. `redis`: `REDIS_PASSWORD` (the value).
- `backup`: `BACKUP_MONGODB_URI` with `bell_backup`, `BACKUP_ENCRYPTION_KEY`, the R2 settings of section 7.

Railway shows the changes as staged; deploy them only in section 11. A typo in a required `api` setting stops the
`api` at start with the setting's name (never its value) in the log.

## 11. The deployment (owner, Window 2 watches the logs; 60 to 90 minutes)

Outside school travel times (avoid 06:30–09:30 and 14:30–18:00 IST); two people: one operates, one checks.

1. Sections 4 to 10 are done; both workflows green on the commit to deploy.
2. Atlas allows the static IPs (6.1); the database is prepared (6.3).
3. Window 2 has re-read the variables' **names** with the owner (never the values).
4. **[approval: deploy]** In `C:\bell-publish`:

   ```sh
   git push origin main:refs/heads/production
   ```

   Railway waits for the checks of that commit, then builds all six images (estimate 10 to 20 minutes; the map and
   the AI packages are built into their images).
5. `redis`, `osrm` and `ai` become Active first; `api` becomes Active only when `/api/v1/health/ready` answers 200,
   that is with Atlas reachable and prepared (Railway's checker uses `HEALTHCHECK_HOSTS`). If `api` stays
   unhealthy: its log names the cause (settings, Atlas refused the address, database not prepared); fix it and
   redeploy `api`. Nothing working was replaced.
6. `web` Active: `https://<web-domain>/` shows the login page.
7. Run the tests of section 12, then the first backup (12.3).
8. Record in docs/18: the deployment ID of each service, the commit, the time, who, the results.

Later deployments: merge into `main` by pull request, then `git push origin main:production` with approval.

## 12. After deploying: security, performance and recovery tests (Window 2 and owner, 2 to 3 hours)

Use simulation accounts and data only; never create test records in `bell`. Record each result with time and person.
The full list is runbook section 7 (S1 to S20); these are the commands, for **Git Bash** in `C:\bell-publish` (in
Windows PowerShell `curl` is another command).

### 12.1 Security (30 minutes)

```sh
cd /c/bell-publish && D=https://<web-domain>
curl -s  $D/api/v1/health                                             # {"status":"ok"}  (S1)
curl -sI $D/ | grep -iE 'content-security|strict-transport|x-content-type|referrer-policy|cache-control|^server'
curl -s -o /dev/null -w '%{http_code}\n' $D/api/v1/health/ready      # 401: readiness hidden without a login (DR-21)
curl -s -o /dev/null -w '%{http_code}\n' $D/api/v1/docs/             # 404 in production (S15)
npm run check-client-address -- --url $D                             # must print PASS (S3, DR-12)
```

- Headers (S4): the page has the policy of `shared/csp.js`, HSTS, `nosniff`, `Referrer-Policy: no-referrer`, no
  `Server`; `/api/*` answers have `Cache-Control: no-store`.
- **S3 must print PASS before any real person logs in.** If it fails, login limits and audit addresses cannot be
  trusted (DR-12): stop and give the output to Window 2.
- Readiness (S2): sign in as Super Admin → System Status: `database`, `cache`, `routing`, `ai` up; ETA method model.
- Logins per role (S6), cookie flags (S5), private services without a domain (S15): runbook section 7.

### 12.2 Performance (30 minutes)

```powershell
# Read-only: page, one built script, service worker, liveness, hidden readiness; 10 visitors for about 4 minutes
cd C:\bell-publish
& C:\project\bell\.tools\k6\2.4.0\k6-v2.4.0-windows-amd64\k6.exe run --env SITE_URL=https://<web-domain> scripts\load\deployed-site.js
```

Pass: every check passes, under 1 % failed requests, 95 % of answers under 800 ms (thresholds in the script; checked
here against a local Caddy). Then, signed in, open the live map and a trip and note the load times in the browser's
developer tools (DR-17: Singapore to the Mumbai database). Watch Atlas → Metrics (operations per second,
connections) during the test (DR-15: M0 allows 100 operations per second). The browser test suite runs only
against the local setup (`playwright.config` uses `127.0.0.1`), not against Railway; the GPS load test makes its own
test databases and is for the local setup only.

### 12.3 Backup (30 minutes)

1. `backup` → start one run by hand (if the dashboard offers no manual run for a cron service, set the cron to 5
   minutes ahead, wait for the run, set it back).
2. Its log ends with `backup ok: <stamp>, <n> documents, off-site verified`; exit code 0.
3. R2: objects under `bell/daily/<stamp>/`, the manifest last.
4. Restore proof on the owner's computer, in `C:\bell-publish` with a temporary `.env` holding `BACKUP_ENCRYPTION_KEY`
   and the `BACKUP_S3_*` settings: `npm run restore-check -- --from s3` passes; then `Remove-Item .env`.
5. Super Admin → Status: the run is shown as successful. Weekly checks: runbook section 5.

### 12.4 Recovery (45 minutes)

| # | Test | Pass when |
| --- | --- | --- |
| R1 | `api` → Restart | Site shows "reconnecting", then works within about a minute; Status ready |
| R2 | `redis` → stop, then start (before real users) | App keeps working; Status shows the cache down, then up |
| R3 | `web` → Deployments → previous deployment → Redeploy (from the second deployment on) | Site works on the older version; then redeploy the newest |
| R4 | `ai` → Restart during no optimisation | ETA falls back to the baseline, then the model again |
| R5 | Rollback drill on paper: who decides, who announces, the steps of runbook section 6 | Names and phone numbers written down |

## 13. Android app: configuration and physical phones (owner with Window 1; 1 to 2 hours, then the phone tests)

The app shows the deployed site; its address is built into the APK (`BELL_APP_URL`, https only for a release).
Build after section 10.3 fixed the address.

1. Signing key, once, kept outside every repository (owner):

   ```powershell
   New-Item -ItemType Directory -Force C:\bell-keys
   & C:\project\bell\.tools\jdk\jdk-21.0.13.1+2\bin\keytool.exe -genkeypair -v -keystore C:\bell-keys\bell-driver-release.jks -alias bell-driver -keyalg RSA -keysize 4096 -validity 10000
   ```

   Use two 48-hex passwords (section 3). Back up the `.jks` file and both passwords in the password manager.
2. In the checkout Window 1 names for Android builds (it has the integrated code and the project's JDK and Android
   SDK in `.tools`; Window 1 only names it and runs nothing with the passwords): copy `driver-app/android/keystore.properties.example` to `driver-app/android/keystore.properties`
   (Git ignores it) and fill in `storeFile=C:/bell-keys/bell-driver-release.jks` and the passwords. The owner fills
   this file in, not a window.
3. Build (owner):

   ```powershell
   cd <that checkout>\driver-app
   $env:BELL_APP_URL = "https://<web-domain>"
   node build.mjs release
   ```

   The signed APK is `driver-app\android\app\build\outputs\apk\release\app-release.apk`. Check the signature with
   `apksigner verify --print-certs` from the SDK's `build-tools`.
4. Install on the test phones (copy the file, or `adb install -r app-release.apk`); "install unknown apps" only for
   that moment.
5. Phone tests: runbook section 8 (installation and permissions, D1 to D14, A1 to A8) and
   docs/29-supervised-pilot-checklist.md. A case passes only with the server's positions as evidence. Expect a day:
   several cases run for 20 minutes to an hour.
6. A real-bus pilot comes only after the phone tests passed, with parents informed that alerts arrive only in the
   open app (DR-08) and the office phones them in an emergency.

## 14. Deployment sequence and time plan

| # | When | Who | Activity | Estimate |
| --- | --- | --- | --- | --- |
| 1 | 25 Dec night | Window 1 | Merge this branch's final commit into `integration/bell-final` (`git merge --no-ff enhance/deployment-readiness`; trial: no conflict) and run the full regression | 1 to 2 h |
| 2 | 25 Dec night | Owner | Accounts: GitHub personal account, 2FA, repository (4.2); Railway Pro and limits (10.1); Cloudflare R2 (7); optional Firebase (8) and SMTP (9) | 1.5 to 2.5 h |
| 3 | 25 Dec night | Owner | Make and store the secrets (3); Atlas users (6.2) | 30 min |
| 4 | 26 Dec early | Owner, Window 1 | Approve and merge the integration into `main`; freeze (4.1) | 20 min |
| 5 | 26 Dec | Owner | Publishing copy, identity rewrite, checks, push (4.3, 4.4); repository settings (4.5) | 45 min |
| 6 | 26 Dec | GitHub; Window 2 | First CI and container build; fixes if needed (5) | 30 min to 2 h |
| 7 | 26 Dec, ∥ 6 | Owner | Railway project and services, domain, static IPs (10.2 to 10.4) | 30 min |
| 8 | 26 Dec, ∥ 6 | Owner | Atlas network access, backup, checks, preparation (6.1, 6.3) | 60 min |
| 9 | 26 Dec | Owner | Railway variables (10.5) | 30 min |
| 10 | 26 Dec, 10:00–14:00 | Owner; Window 2 watches | Push `production`, watch the six deployments (11) | 60 to 90 min |
| 11 | 26 Dec | Window 2 and owner | Security, performance, backup and recovery tests (12) | 2 to 3 h |
| 12 | 26 Dec, ∥ 11 | Owner | Android signing key and release build (13.1 to 13.4) | 1 to 2 h |
| 13 | 27 Dec on | Owner, Window 1 | Physical phone tests (13.5); Tamil native review; DR-08 plugin if approved | 1 to 2 days |
| 14 | After 13 | Owner | Supervised real-bus pilot (docs/29) | 1 school day |

Technical preparation and a working deployment on 26 December are realistic if step 6 goes green within its window.
A pilot with real children is not: it needs the phone tests, S3 PASS and the owner's acceptance of DR-08.

## 15. Monthly cost (USD; check prices on the day of purchase)

| Item | Expected | Monthly |
| --- | --- | --- |
| Railway Pro | Six services; expected use about 12 to 20 of the 20 included | **20** (up to about 30 under heavy use; hard limit 50) |
| GitHub Free | Private repository; USD 12 of Actions compute a month (about 2,000 Linux minutes) and 500 MB of artifact storage; no branch protection | 0 |
| GitHub Pro (instead of Free, optional) | Branch protection and rulesets for private repositories; USD 18 of Actions compute | about 4 |
| MongoDB Atlas | M0 (existing): 512 MB, 100 operations per second, no Atlas backups. Flex before real use (DR-15) | 0, or 8 to 30 on Flex |
| Cloudflare R2 | About 200 MB of backups (14 daily, 8 weekly) | 0 (free tier) |
| Firebase Cloud Messaging | | 0 |
| Email (SMTP) | Office alerts and recovery only | usually 0 on a free tier (not verified) |
| SMS | Off | 0 until a provider and DLT registration |
| Custom domain (optional, DR-31) | | about 1 |
| **Total** | | **about 20 to 31** (Atlas M0, GitHub Free); **28 to 65** with Atlas Flex and GitHub Pro |

GitHub Actions use (estimates; nothing has run yet): CI about 10 to 15 minutes and Containers about 20 to 30
minutes per run. A change runs both on its pull request, on `main` and on `production`: about 100 minutes, so about
20 changes a month fit in the Free allowance. Railway bills use, not the limits in `.railway/railway.ts` (5.5 GB and
6 vCPU in all); only a fault keeping every service at its limit for a month could pass the USD 50 hard limit, which
stops it.

## 16. Remaining drawbacks and blockers

**Blocking the deployment on 26 December** (all owner actions, none is code):

1. The images were never built: the first `images` run on GitHub is the first real build (section 5).
2. Accounts and payments: GitHub repository, Railway Pro, R2; optionally Firebase and SMTP.
3. Atlas changes, each with approval: static IPs in, `0.0.0.0/0` out (DR-07), users, the database preparation.
4. The integration merged into `main` and approved (Window 1 and owner).
5. The commit identity decision before the first push (4.1).

**Not blocking the deployment, blocking real children:**

- DR-12: `check-client-address` must PASS on Railway.
- DR-08: no push to a closed phone until the plugin and `google-services.json` are in (approval needed).
- DR-10: background GPS on real phones untested (section 13.5); Tamil wording not yet reviewed by a native speaker.
- DR-15, DR-17: Atlas M0 capacity and the Singapore-to-Mumbai latency are measured only after deploying.
- DR-31: the domain decision before the Android release build.
- DR-13, DR-22, DR-28: owner acceptances (shared static IPs, public map tiles, 15-minute lockout of a known office
  address).
- DR-35: without GitHub Pro the private repository has no branch protection.
- DR-27: the integration changes should be re-reviewed before real use.
