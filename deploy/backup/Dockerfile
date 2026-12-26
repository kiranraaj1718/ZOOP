# syntax=docker/dockerfile:1
# backup: the encrypted backup, twice a day by default (BACKUP_TIMES_UTC, DR-47), and the weekly restore check
# (scripts/backup-job.mjs), run by Railway cron.
# It needs mongodump, mongorestore and mongod (from the official MongoDB image) and Node.js with the mongodb driver.
# It exits when done, as Railway cron requires (deploy/README.md). Build context: the repository root.
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY driver-app/package.json driver-app/package.json
RUN npm ci --workspace backend --omit=dev --ignore-scripts --no-audit --no-fund

FROM mongo:9.0.8@sha256:f3ab7aaf2a3e69494655e418eb450569a0bb6a1a913c3dc624245a0000bfaf4b
# The MongoDB image is Ubuntu 26.04 and builds as root. It has libc6, libgcc-s1 and libstdc++6, but not libatomic1,
# which the Node.js binary copied below needs (libatomic.so.1). The job still runs as mongodb (USER below).
# gosu is only for the image's own entrypoint, which this job replaces (ENTRYPOINT [] below). Its Go runtime had a
# critical finding with a fix (CVE-2025-68121, Trivy in CI on 26 Dec 2026), so it is removed rather than kept unused.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends libatomic1; \
    rm -rf /var/lib/apt/lists/*; \
    rm /usr/local/bin/gosu
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY config/tools.json config/tools.json
COPY scripts/backup-job.mjs scripts/backup.mjs scripts/restore-check.mjs scripts/
COPY scripts/lib scripts/lib
# The schedule (BACKUP_TIMES_UTC) is read with the same code as the app's backup watch.
COPY shared/backup-schedule.js shared/backup-schedule.js
# Local copies are only a step on the way to the bucket; the container's disk is emptied after every run.
ENV BACKUP_DIR=/tmp/bell-backups \
    BACKUP_RESTORE_SCRATCH=temporary \
    NODE_ENV=production
# Each mongodump/mongorestore run reads its login from a file in /app/.data that only it can read and that is removed
# when the tool ends (scripts/lib/mongo-tools.mjs). /app belongs to root, so the job's user gets this one folder.
RUN node --version && mongodump --version && mongorestore --version && mongod --version \
 && node -e "import('/app/scripts/backup-job.mjs').then((m) => { if (typeof m.runJob !== 'function') process.exit(1); })" \
 && install -d -o mongodb -g mongodb -m 0700 /app/.data
USER mongodb
ENTRYPOINT []
CMD ["node", "scripts/backup-job.mjs"]
