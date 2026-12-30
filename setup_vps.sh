#!/usr/bin/env bash
# Debian/Ubuntu PM2 installation. Skip this script for Docker Compose.
set -euo pipefail
sudo apt-get update
sudo apt-get install -y ca-certificates curl openjdk-17-jre-headless unzip
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi
sudo npm install -g pm2
node --version
java -version
pm2 --version
