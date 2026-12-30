#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
mkdir -p plugins

# Keep matching downloads across restarts. Only install a verified artifact.
fetch_jar() {
    local file="$1" digest="$2" url="$3"
    if [[ -f "$file" ]] && printf '%s  %s\n' "$digest" "$file" | sha256sum --check --status; then
        return
    fi
    echo "Downloading $file"
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 --connect-timeout 15 --max-time 300 "$url" -o "$file.part"
    printf '%s  %s\n' "$digest" "$file.part" | sha256sum --check
    mv -- "$file.part" "$file"
}

fetch_jar Lavalink.jar \
    8cb801e591072c3689fafd71ccf571a95a4ead3cc35dfc045e157d763d89119a \
    'https://github.com/lavalink-devs/Lavalink/releases/download/4.2.2/Lavalink.jar'
fetch_jar plugins/soundy-plugin-2.0.0.jar \
    a727e0e805ea039a93332d018362423b8a425de9cd18911bc2fca57c9fac326d \
    'https://github.com/lpaiu-cs/soundy-plugin/releases/download/v2.0.0/soundy-plugin-2.0.0.jar'
fetch_jar plugins/youtube-plugin-1.18.1.jar \
    0c62605d0e01dc9540a67fbedb9ba6b069c44237317b4d98c16ba9925e0be188 \
    'https://maven.lavalink.dev/releases/dev/lavalink/youtube/youtube-plugin/1.18.1/youtube-plugin-1.18.1.jar'
fetch_jar plugins/lavasearch-plugin-1.0.0.jar \
    9c30dad4db97ce9f003a14edd09a2cd58b628924a10d6376d50a68ee93b93b53 \
    'https://maven.lavalink.dev/releases/com/github/topi314/lavasearch/lavasearch-plugin/1.0.0/lavasearch-plugin-1.0.0.jar'
fetch_jar plugins/lavabili-plugin-1.3.1.jar \
    c101b53d1c4b5c5e35a3a4e861304ba2f12d3e2be54c4c4684d92b5ee690a609 \
    'https://jitpack.io/com/github/ParrotXray/lavabili-plugin/1.3.1/lavabili-plugin-1.3.1.jar'
# The original LavaSrc snapshot is no longer in the upstream Maven repository.
fetch_jar plugins/lavasrc-plugin-5639cf20.jar \
    0458fd9fd3ce2d9f9b735657d880acfc23712f4334a8d4ef1b7cf86fd78841bf \
    'https://raw.githubusercontent.com/morgn404/Mewse/8ba85ba94ba02530d731f1f48d901b1235d9ebcc/Lavalink%20Server%20-%20Primary/plugins/lavasrc-plugin-5639cf20.jar'

if [[ "${1:-}" == "--download-only" ]]; then
    exit 0
fi
: "${LAVALINK_PASSWORD:?Set LAVALINK_PASSWORD before starting Lavalink}"
exec java -jar Lavalink.jar
