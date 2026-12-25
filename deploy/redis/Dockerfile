# syntax=docker/dockerfile:1
# redis: the backend's optional cache. Memory only (nothing is written to disk), password and a command list,
# private network only (deploy/README.md). Build context: the repository root.
FROM redis:8.12.2-alpine@sha256:7c001f908c1ff6b7cb87fabf75dce17abea4de0f4a4a1e26d94a43a7c2a4ddb2
COPY --chmod=0555 deploy/redis/start.sh /usr/local/bin/bell-redis
USER redis
EXPOSE 6379
ENTRYPOINT []
CMD ["bell-redis"]
