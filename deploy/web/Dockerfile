# syntax=docker/dockerfile:1
# web: the built app, served by Caddy, which forwards /api and /socket.io to the private api service. The only
# public service (deploy/README.md). Build context: the repository root (see .dockerignore).
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY driver-app/package.json driver-app/package.json
# Only the frontend's packages, exactly as locked. No install scripts: the native build tools come as packages.
RUN npm ci --workspace frontend --ignore-scripts --no-audit --no-fund
COPY shared shared
COPY frontend frontend
RUN npm run build --workspace frontend && test -f frontend/dist/index.html && test -f frontend/dist/sw.js

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# The port is above 1024, so Caddy needs no privilege: drop the binary's capability and run as an ordinary user.
# Alpine's security updates first (busybox, ssl_client and OpenSSL, Trivy, 27 Dec 2026), within the same Alpine release.
# Caddy itself is a binary in the image, not an Alpine package, so it stays 2.11.9.
RUN apk upgrade --no-cache \
 && setcap -r /usr/bin/caddy \
 && addgroup -S -g 10001 web && adduser -S -D -H -u 10001 -G web web \
 && chown -R web:web /data /config
COPY deploy/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/frontend/dist /srv
RUN API_UPSTREAM=127.0.0.1:4100 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
USER web
ENV PORT=8080
EXPOSE 8080
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
