#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ ! -d jazzmusic && -f jazzmusic-deploy.zip ]]; then
    unzip -o jazzmusic-deploy.zip
fi
if [[ ! -d "Lavalink Server - Primary" && -f lavalink-deploy.zip ]]; then
    unzip -o lavalink-deploy.zip
fi
[[ -f .env ]] || { echo "Copy .env.example to .env and fill in the required values." >&2; exit 1; }
[[ -f 'Lavalink Server - Primary/Lavalink.jar' && -f jazzmusic/dist/index.js ]] || { echo "Missing deployment files." >&2; exit 1; }
cd jazzmusic
npm ci --no-fund
node --input-type=module -e 'import "./dist/config.js"'
npm run db:check
cd ..
pm2 startOrRestart ecosystem.config.cjs --only lavalink --update-env
for attempt in {1..60}; do
    if node --env-file=.env --input-type=module -e '
        const res = await fetch("http://127.0.0.1:4141/v4/info", {
            headers: { Authorization: process.env.LAVALINK_PASSWORD },
            signal: AbortSignal.timeout(2000)
        }).catch(() => null);
        process.exitCode = res?.ok ? 0 : 1;'; then
        pm2 startOrRestart ecosystem.config.cjs --only jazzmusic --update-env
        pm2 save
        pm2 status
        exit 0
    fi
    sleep 2
done
echo "Lavalink did not start. Check pm2 logs lavalink." >&2
exit 1
