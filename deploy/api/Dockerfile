# syntax=docker/dockerfile:1
# api: the Node.js backend. Private network only; web (Caddy) forwards to it (deploy/README.md).
# Build context: the repository root (see .dockerignore).
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY driver-app/package.json driver-app/package.json
# The backend's production packages only, exactly as locked. bcrypt ships a prebuilt Linux binary, so no install
# script has to run; the check below proves it loads.
RUN npm ci --workspace backend --omit=dev --ignore-scripts --no-audit --no-fund \
 && node -e "require('bcrypt').hashSync('check', 4)"

FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5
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
