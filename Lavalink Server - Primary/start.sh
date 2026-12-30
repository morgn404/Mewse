#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
: "${LAVALINK_PASSWORD:?Set LAVALINK_PASSWORD before starting Lavalink}"
exec java -jar Lavalink.jar
