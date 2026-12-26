# syntax=docker/dockerfile:1
# backup: the encrypted backup, twice a day by default (BACKUP_TIMES_UTC, DR-47), and the weekly restore check
# (scripts/backup-job.mjs), run by Railway cron.
# It needs mongodump, mongorestore and mongod (from the official MongoDB image) and Node.js with the mongodb driver.
# It exits when done, as Railway cron requires (deploy/README.md). Build context: the repository root.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY driver-app/package.json driver-app/package.json
RUN npm ci --workspace backend --omit=dev --ignore-scripts --no-audit --no-fund

FROM mongo:9.0.8@sha256:f3ab7aaf2a3e69494655e418eb450569a0bb6a1a913c3dc624245a0000bfaf4b
# The MongoDB image is Ubuntu 26.04 and builds as root. It has libc6, libgcc-s1 and libstdc++6, but not libatomic1,
# which the Node.js binary copied below needs (libatomic.so.1). The job still runs as mongodb (USER below).
# Ubuntu's security updates for the packages the image scan found behind (glibc and shadow, Trivy, 27 Dec 2026). Named
# one by one, so MongoDB's own packages stay at the image's 9.0.8.
# The job runs only node, mongodump, mongorestore and mongod (scripts/lib/backup-run.mjs, temp-mongod.mjs). What the
# image has for its own entrypoint (gosu, js-yaml; this job replaces it, ENTRYPOINT [] below), the rock's service
# manager pebble and the other database tools are never run here. They carried 80 of the base image's 99 scan
# findings, including a critical one with a fix in gosu (CVE-2025-68121), so they are removed rather than kept unused.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends libatomic1; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --only-upgrade \
      libc6 libc-bin libc-gconv-modules-extra login.defs passwd; \
    rm -rf /var/lib/apt/lists/*; \
    rm /usr/local/bin/gosu /usr/bin/pebble /usr/bin/bsondump /usr/bin/mongoexport \
      /usr/bin/mongofiles /usr/bin/mongoimport /usr/bin/mongostat /usr/bin/mongotop; \
    rm -r /opt/js-yaml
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
