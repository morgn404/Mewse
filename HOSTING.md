# Host the Discord music bot

Run commands from the directory that contains `docker-compose.yml`. Choose **one** of Docker Compose or PM2. Both start a single bot and Lavalink. Setup downloads the audio server and plugins, then verifies their SHA-256 checksums.

## Before the first start

1. Use MongoDB Atlas or a MongoDB replica set. Allow the hosting server to reach the database. Prisma uses transactions for some writes. See [Prisma's MongoDB guide](https://www.prisma.io/docs/orm/overview/databases/mongodb).
2. Create the private configuration once. If you already have a root `.env`, update it in place.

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

For this setup leave `LAVALINK_URL` unset in the file. Compose supplies `lavalink:4141`. PM2 uses `127.0.0.1:4141`.

Install the app on a test server with the `bot` and `applications.commands` scopes. Grant View Channel, Send Messages, Embed Links, Read Message History, Connect and Speak. Attach Files enables the player GIF. Grant Send Messages in Threads if needed. The bot only reads commands that directly mention it, which [Discord allows without enabling privileged Message Content](https://docs.discord.com/developers/events/gateway#message-content-intent). Startup registers the bot's global slash commands, replacing that application's existing global command list.

## Docker Compose

Install Docker Engine and Compose v2. Validate configuration without printing the expanded secrets.

```sh
docker compose config --quiet
docker compose build
docker compose run --rm --no-deps mewse node check_db.js
```

For a new database, create the indexes defined by the Prisma schema. For an existing database, back up and review the schema and indexes before applying changes. Stop if Prisma reports possible data loss.

```sh
docker compose run --rm --no-deps mewse ./node_modules/.bin/prisma db push --skip-generate
docker compose up -d
docker compose ps
docker compose logs --tail=100 lavalink mewse
```

Compose waits for an authenticated Lavalink health check. Neither Lavalink nor the monitor is published to the host. The bot needs outbound HTTPS, WebSocket, DNS and database access. Lavalink also needs outbound UDP for voice.

After code changes use `docker compose up -d --build`. After editing the environment use `docker compose up -d`. To stop, run `docker compose down`.

## PM2 on a Debian or Ubuntu VPS

Use a host that provides OpenJDK 17, or install Java 21, Node.js 24 and PM2 separately. The setup script installs packages system-wide. The startup script downloads Lavalink into the ignored paths under `deploy/`.

```sh
bash deploy/setup_vps.sh
npm ci
npm test
node --env-file=.env node_modules/prisma/build/index.js db push --skip-generate
bash deploy/start_vps.sh
pm2 logs --lines 100
```

Apply the same database precautions as for Compose. For automatic startup on reboot, run `pm2 startup`, follow the command it prints, then run `pm2 save`. Run `bash deploy/start_vps.sh` again after configuration changes. Lavalink and the monitor bind to loopback by default.

## Search sources

Paste a link into `/play` or `/search`, or enter a title. SoundCloud is the default. Use `sc: title` for SoundCloud or `sp: title` for Spotify. These prefixes also work with mentions, custom `/playnext` requests and playlist searches.

On Dokploy, set `SEARCH_ENGINE=scsearch` in **Environment** if the old value is still present. Save and redeploy both Compose services from the latest commit. Look for `soundy` version `2.0.0` in the Lavalink startup log. The [Soundy plugin](https://github.com/lpaiu-cs/soundy-plugin/tree/v2.0.0) handles SoundCloud, so keep Lavalink's built-in SoundCloud source disabled.

To check the deployment, use `/search` with `sc: rain ambience` and check the results. Then test voice with a SoundCloud upload you have permission to play.

**YouTube and Spotify fallback** runs once per failed request, including individual tracks in a loaded playlist. Mewse checks the recording ID (ISRC) or compares the title, artist and duration. A close SoundCloud match takes the same queue position and keeps the requester. Skip or Stop cancels a pending playback retry.

If a link fails before the track loads, Mewse tries the provider's public oEmbed metadata for a single YouTube video or Spotify track. It cannot reconstruct an unavailable album, private playlist or missing track list. With too little information or no reliable match, it moves on.

The original error can still appear in Lavalink. In **mewse** logs, look for `SoundCloud fallback for Spotify` or `SoundCloud fallback for YouTube`. Within a six-second budget Mewse can try up to three searches, shortening soundtrack credits and expanding later searches to 40 results. It queues at most one replacement.

| Log message | Meaning |
| --- | --- |
| `no results` | The searches returned no candidates. |
| `no close match` | Mewse rejected the available results. Try `/search` with `sc: title artist` to choose manually. |
| `match found` | Mewse selected a candidate. |
| `playback advancing` | Lavalink reported increasing playback positions while connected to voice. |
| `replacement failed` | The SoundCloud match failed to load. Mewse advances the queue. |

Spotify requires `SPOTIFY_ENABLED=true`, `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`. [LavaSrc](https://github.com/topi314/LavaSrc#what-is-mirroring) uses Spotify metadata to find playable matches through other providers. SoundCloud search is enabled in the bundled Lavalink configuration.

## Verify on Discord

- Check logs for Discord login, 31 registered commands and a connected Lavalink node. Check `/status`, then join a voice channel and run `/play` twice with authorized audio. Confirm audio, queue order, pause, resume, skip and stop.
- Verify `/playlist create`, add a track, and load it after a restart. Test DJ controls from a second account and check `/247` restoration in a test channel.
- Spotify and YouTube OAuth are disabled by default. YouTube's Data API key only supports metadata. The [plugin maintainers](https://github.com/lavalink-devs/youtube-source#using-oauth-tokens) warn that signing in can put the account at risk and may still fail. The existing YouTube configuration uses an external cipher service. Verify provider availability from the hosting network. Arbitrary HTTP audio sources are disabled.
- If startup fails, check the relevant service logs and `npm run db:check` from the project root or the Compose database check above. Keep logs private. Never expose port 4141 to fix a connection between these two services.
