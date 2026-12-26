# syntax=docker/dockerfile:1
# osrm: the Coimbatore road network, built into the image (no volume). Private network only (deploy/README.md).
# The map is the same clipped extract that development and the tests use (deploy/osrm/SOURCE.md), and the car
# profile must be the one development uses (OSRM 26.10.0), so routes and times match. Build context: the repository root.
FROM ghcr.io/project-osrm/osrm-backend:v26.10.0-debian@sha256:55dbfd47d984c2cacd64e32901b4321c86b5ec761438e69aa053dc78698a786f AS build
ARG MAP_SHA256=dd4b224990b1de51794bc976bcf869f49527c69499171ee8965899fce5fd1123
ARG CAR_PROFILE_SHA256=57778a757711e2ebef95d304e03e6ddf1a5693110d13a151914642344d59fa66
WORKDIR /map
COPY deploy/osrm/coimbatore.osm.pbf map.osm.pbf
RUN echo "${MAP_SHA256}  map.osm.pbf" | sha256sum -c - \
 && echo "${CAR_PROFILE_SHA256}  /opt/car.lua" | sha256sum -c - \
 && osrm-extract -p /opt/car.lua map.osm.pbf \
 && osrm-partition map.osrm \
 && osrm-customize map.osrm \
 && rm map.osm.pbf \
 && chmod -R a+rX /map
# osrm-extract writes some files (map.osrm.fileIndex) readable by root only; the chmod lets the osrm user read them
# all. They stay owned by root, so the server cannot change the map.

FROM ghcr.io/project-osrm/osrm-backend:v26.10.0-debian@sha256:55dbfd47d984c2cacd64e32901b4321c86b5ec761438e69aa053dc78698a786f
# Debian 13's security updates for the image's own packages (glibc, OpenSSL, zlib, PCRE2, zstd, shadow, apt): the
# image scan found them behind (Trivy, 27 Dec 2026). Same Debian release; OSRM itself stays 26.10.0.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin osrm
COPY --from=build /map /map
WORKDIR /map
USER osrm
EXPOSE 5000
# Same options as on the development computer (scripts/lib/service-list.mjs). "::" also accepts IPv4.
CMD ["sh", "-c", "exec osrm-routed --algorithm mld --ip :: --port \"${PORT:-5000}\" --threads \"${OSRM_THREADS:-2}\" --max-table-size 400 map.osrm"]
