## ADDED Requirements

### Requirement: CI starts without touching main

The CI and Containers workflows SHALL run on pushes to branches matching `ci/**`, `enhance/**` and `integration/**`, in addition to their existing triggers. No workflow SHALL deploy, push images or change the repository. The owner instructions SHALL describe how to start CI for the baseline with a pull request to a branch at `398a941`, without changing `main` or merging unrelated histories.

#### Scenario: Enhancement branch pushed

- **WHEN** the owner pushes `enhance/infrastructure-verification` to GitHub
- **THEN** both workflows run on that commit, and nothing is deployed

#### Scenario: Baseline checked before this change exists on GitHub

- **WHEN** the owner pushes `ci/base` at `398a941` and opens a pull request from `integration/bell-final` to it
- **THEN** both workflows run on the pull request, and `main` keeps its README history unchanged

### Requirement: Images run as non-root and contain no secrets

The container test SHALL fail when any service runs with user ID 0 or has no configured user. It SHALL also fail when any image contains a `.env` file, a `.git` folder, a private key, test folders or documentation folders.

#### Scenario: A Dockerfile loses its USER line

- **WHEN** an image would run as root
- **THEN** the container test fails, naming the service

### Requirement: Dependency outages recover without a restart

While the API runs, the container test SHALL stop and start MongoDB, Redis, the AI service and OSRM in turn. Readiness SHALL report each one down, then up within 60 seconds of its return, and the API process SHALL NOT restart.

#### Scenario: Redis stopped for 30 seconds

- **WHEN** Redis is stopped and started again
- **THEN** readiness shows the cache down and then up, the API answers throughout, and the API container's start time is unchanged

### Requirement: Crash and restart

The container test SHALL kill the API with SIGKILL, start it again, and require readiness within 120 seconds. Work queued before the crash SHALL still be delivered once.

#### Scenario: API killed during a delivery round

- **WHEN** the API is killed and started again
- **THEN** it is ready within 120 seconds and no notification is delivered twice

### Requirement: Resource use against the hosting limits

The container test SHALL record each service's memory and CPU after warm-up and after a short synthetic load, and each image's size. It SHALL warn above 80 % of the service's Railway memory limit and fail above 100 %.

#### Scenario: Report after a CI run

- **WHEN** the Containers workflow finishes
- **THEN** its log holds a table of memory, CPU and image size per service next to the limits of `.railway/railway.ts`

### Requirement: Backup to an S3-compatible bucket over TLS

The container test SHALL run the backup job with `BACKUP_STORAGE=s3` against a test-only MinIO with a certificate from the test's throwaway CA. The restore check SHALL then restore the newest backup from the bucket into a temporary `mongod`.

#### Scenario: Backup job in CI

- **WHEN** the backup job runs against the test bucket
- **THEN** the encrypted backup is uploaded and verified, and the restore check from the bucket passes

### Requirement: Readiness after the first success

Only if the owner approves it, together with Window 1: after the database has been reached once, readiness SHALL answer 200 with `status` `unavailable` during a database outage, and SHALL record the outage in the health history. Before the first success, readiness SHALL answer 503. Setting `HEALTH_READY_AFTER_FIRST_SUCCESS=false` SHALL restore the previous behaviour.

#### Scenario: Atlas unreachable for 10 minutes after go-live

- **WHEN** the database becomes unreachable on a running API
- **THEN** readiness answers 200 with the database down, Super Admin is alerted, and the hosting platform does not restart the API

#### Scenario: New deployment with a wrong database password

- **WHEN** a new API process has never reached the database
- **THEN** readiness answers 503 and the deployment does not go live
