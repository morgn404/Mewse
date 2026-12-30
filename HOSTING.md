# Host the Discord music bot

Run commands from the directory that contains `docker-compose.yml`. Choose **one** of Docker Compose or PM2. Both start a single bot and its bundled Lavalink server. The website is independent.

## Before the first start

1. Revoke or rotate the MongoDB password previously committed in `jazzmusic/check_db.js`. The old value remains in Git history. Check access logs if it was active. See [GitHub's credential guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).
2. Use MongoDB Atlas or a MongoDB replica set. Allow the hosting server to reach the database. Prisma uses transactions for some writes. See [Prisma's MongoDB guide](https://www.prisma.io/docs/orm/overview/databases/mongodb).
3. Create the private configuration once. If you already have a root `.env`, update it in place.

```sh
cp -n .env.example .env
chmod 600 .env
```

Edit `.env` on the server. Avoid sharing the file or pasting its contents in logs.

| Setting | Value |
| --- | --- |
| DISCORD_APPLICATION_ID | Optional application ID. The bot verifies it before registering global commands. |
| DISCORD_TOKEN | Bot token from the [Discord developer portal](https://discord.com/developers/applications). Omit the Bot prefix. |
| DATABASE_URL | MongoDB connection string with the database name before the query string. Percent-encode special characters in credentials. |
| LAVALINK_PASSWORD | A new random password shared by the bot and Lavalink. Generate one with `openssl rand -hex 32`. |

For this setup leave `LAVALINK_URL` unset in the file. Compose supplies `lavalink:4141`. PM2 uses `127.0.0.1:4141`. Avoid a second `jazzmusic/.env` on PM2 because it takes precedence over the root file.

Install the app on a test server with the `bot` and `applications.commands` scopes. Grant View Channel, Send Messages, Embed Links, Read Message History, Connect and Speak. Attach Files enables the player GIF. Grant Send Messages in Threads if needed. The bot only reads commands that directly mention it, which [Discord allows without enabling privileged Message Content](https://docs.discord.com/developers/events/gateway#message-content-intent). Startup registers the bot's global slash commands, replacing that application's existing global command list.

## Docker Compose

Install Docker Engine and Compose v2. Validate configuration without printing the expanded secrets.

```sh
docker compose config --quiet
docker compose build
docker compose run --rm --no-deps jazzmusic node check_db.js
```

For a new database, create the indexes defined by the Prisma schema. For an existing database, back up and review the schema and indexes before applying changes. Stop if Prisma reports possible data loss.

```sh
docker compose run --rm --no-deps jazzmusic ./node_modules/.bin/prisma db push --skip-generate
docker compose up -d
docker compose ps
docker compose logs --tail=100 lavalink jazzmusic
```

Compose waits for an authenticated Lavalink health check. Neither Lavalink nor the monitor is published to the host. The bot needs outbound HTTPS, WebSocket, DNS and database access. Lavalink also needs outbound UDP for voice.

After code changes use `docker compose up -d --build`. After editing the environment use `docker compose up -d`. To stop, run `docker compose down`.

## PM2 on a Debian or Ubuntu VPS

Use a host that provides OpenJDK 17, or install Java 21, Node.js 24 and PM2 separately. The setup script installs packages system-wide. The startup script uses the project files directly and can also unpack the legacy archives if the directories are missing.

```sh
bash setup_vps.sh
cd jazzmusic
npm ci
npm test
node --env-file=../.env node_modules/prisma/build/index.js db push --skip-generate
cd ..
bash start_vps.sh
pm2 logs --lines 100
```

Apply the same database precautions as for Compose. For automatic startup on reboot, run `pm2 startup`, follow the command it prints, then run `pm2 save`. Run `bash start_vps.sh` again after configuration changes. Lavalink and the monitor bind to loopback by default.

## Search sources

Paste Spotify or SoundCloud links into `/play` or `/search`. For a title search, enter `sc: title` for SoundCloud or `sp: title` for Spotify in the song field. These prefixes also work with mention commands, custom `/playnext` requests and playlist searches. An ordinary title defaults to YouTube Music and falls back to SoundCloud when the search fails or returns no results.

Spotify requires `SPOTIFY_ENABLED=true`, `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`. [LavaSrc](https://github.com/topi314/LavaSrc#what-is-mirroring) uses Spotify metadata to find playable matches through other providers. SoundCloud search is enabled in the bundled Lavalink configuration.

## Verify on Discord

- Check logs for Discord login, 31 registered commands and a connected Lavalink node. Check `/status`, then join a voice channel and run `/play` twice with authorized audio. Confirm audio, queue order, pause, resume, skip and stop.
- Verify `/playlist create`, add a track, and load it after a restart. Test DJ controls from a second account and check `/247` restoration in a test channel.
- Spotify and YouTube OAuth are disabled by default. To enable either, populate the matching credentials in `.env` and set its enable flag to `true`. The YouTube Data API key is optional metadata support. The existing YouTube configuration uses an external cipher service. Provider availability must be checked from the hosting network. Arbitrary HTTP audio sources are disabled.
- If startup fails, check the relevant service logs and `npm run db:check` inside `jazzmusic` or the Compose database check above. Keep logs private. Never expose port 4141 to fix a connection between these two services.
