#!/bin/sh
# Starts Redis for Bell: memory only, a password from REDIS_PASSWORD, listening on every address (Railway's private
# network), and only the commands the backend uses (backend/src/services/cache.js). A refused command only turns the
# cache off for that call: the backend then reads MongoDB. A new cache command must be added to the list below.
set -eu

password="${REDIS_PASSWORD:-}"
if [ "${#password}" -lt 32 ]; then
  echo "REDIS_PASSWORD must be set and have at least 32 characters" >&2
  exit 1
fi
case "$password" in
  *[!A-Za-z0-9_-]*)
    echo "REDIS_PASSWORD may contain only letters, digits, - and _ (it is also part of REDIS_URL)" >&2
    exit 1
    ;;
esac
hash=$(printf '%s' "$password" | sha256sum | cut -d ' ' -f 1)

umask 077
config=$(mktemp)
cat > "$config" <<CONFIG
bind * -::*
port ${PORT:-6379}
protected-mode yes
maxmemory ${REDIS_MAXMEMORY:-128mb}
maxmemory-policy allkeys-lru
save ""
appendonly no
dir ${TMPDIR:-/tmp}
user default on #$hash ~* resetchannels -@all +@connection -@dangerous +ping +get +mget +set +del +multi +exec +discard
CONFIG
exec redis-server "$config"
