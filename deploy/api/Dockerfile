# syntax=docker/dockerfile:1
# api: the Node.js backend. Private network only; web (Caddy) forwards to it (deploy/README.md).
# Build context: the repository root (see .dockerignore).
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY driver-app/package.json driver-app/package.json
# The backend's production packages only, exactly as locked. bcrypt ships a prebuilt Linux binary, so no install
# script has to run; the check below proves it loads.
RUN npm ci --workspace backend --omit=dev --ignore-scripts --no-audit --no-fund \
 && node -e "require('bcrypt').hashSync('check', 4)"

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
# npm, npx and corepack come with the image but never run here (the server is "node src/server.js"). Their bundled
# packages (tar, undici, brace-expansion, http-cache-semantics) were 29 of the image's 38 scan findings (Trivy,
# 27 Dec 2026), so they are left out of the running image. The deps stage above still has npm.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production \
    BACKEND_HOST=::
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY backend/package.json backend/package.json
COPY backend/src backend/src
COPY shared shared
COPY config/cities.json config/cities.json
# The code is owned by root and only readable by the process.
USER node
WORKDIR /app/backend
EXPOSE 4100
CMD ["node", "src/server.js"]
