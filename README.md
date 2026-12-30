<p align="center">
  <img src="https://raw.githubusercontent.com/morgn404/Mewse/8ba85ba94ba02530d731f1f48d901b1235d9ebcc/branding/mewse/banner.png" width="100%" alt="Mewse — Nine lives. Infinite playlists.">
</p>

<p align="center">
  <strong>A Discord music bot for listening together.</strong><br>
  Share the queue, save your favourites and let the next DJ take over.
</p>

<p align="center">
  <a href="#play-a-track"><strong>Play a track</strong></a> &nbsp; ✦ &nbsp;
  <a href="#commands"><strong>Commands</strong></a> &nbsp; ✦ &nbsp;
  <a href="#host-mewse"><strong>Host Mewse</strong></a> &nbsp; ✦ &nbsp;
  <a href="#development"><strong>Development</strong></a>
</p>

## Play a track

Join a voice channel and type `/play`. In the **song** field, enter a title or paste a supported link. Mewse joins you and starts the first track. The next request goes into the shared queue.

<img src="https://raw.githubusercontent.com/morgn404/Mewse/8ba85ba94ba02530d731f1f48d901b1235d9ebcc/branding/mewse/player.svg" width="100%" alt="Search examples for /play — midnight jazz, sc: vinyl house, or sp: dream pop">

| Source | Try in the song field | How it works |
| :--- | :--- | :--- |
| SoundCloud | `midnight jazz` or `sc: vinyl house` | The default for title searches. Empty `/play` suggestions always use SoundCloud. |
| YouTube | A video link | Mewse tries the video first. If playback fails, it looks for a close SoundCloud match and plays it in the same queue position. |
| Spotify | `sp: dream pop` or a track link | With [Spotify configured](HOSTING.md#search-sources), Mewse uses track metadata to find audio. If playback fails, it tries a close SoundCloud match before advancing the queue. |

Want to pick the exact recording? Use `/search` to preview the results and select one or more tracks. You can also mention the bot in chat with `@Mewse play midnight jazz`.

## Commands

Use the buttons under the current track to pause, skip, shuffle or adjust the volume. Tap the **heart** to save a song to your own favourites.

| What you want to do | Command |
| :--- | :--- |
| Bring the player controls back | `/nowplaying` |
| See what's coming up | `/queue` |
| Move a queued track up or request a new one next | `/playnext` |
| Jump to the third song in the queue | `/skip position: 3` |
| Go back ten seconds | `/seek position: -10s` |
| Repeat the current track | `/loop mode: track` |
| Keep the music going when the queue runs out | `/autoplay` |

<details>
<summary><strong>Playback, queue and audio effects</strong></summary>

| Command | Action |
| :--- | :--- |
| `/join` · `/leave` | Connect to your voice channel or disconnect. |
| `/pause` · `/resume` | Pause the current track or continue listening. |
| `/replay` · `/playprevious` | Restart this track or return to the previous one in the session. |
| `/shuffle` | Shuffle the upcoming songs. |
| `/clearqueue` · `/stop` | Clear upcoming songs, or stop playback and clear the queue. |
| `/volume number: 75` | Set the volume from 10% to 200%. |
| `/filter preset: nightcore` | Apply a preset. Choose `off` to clear it. |

Other presets include Bass Boost, Vaporwave, 8D, Karaoke, Tremolo and Treble + Bass.

</details>

<details>
<summary><strong>Playlists, favourites and listening history</strong></summary>

Save a session as a playlist with `/playlist create`, then use `/playlist add` and choose **Now Playing Song/Queue**. Bring it back another day with `/playlist load`.

| Command | Action |
| :--- | :--- |
| `/playlist edit` · `/playlist delete` | Rename a playlist, remove tracks or delete the playlist. |
| `/favourite` · `/removefavourite` | Play saved songs or remove them from your collection. |
| `/history` | Find and replay songs you requested earlier. |
| `/grab` | Get the current track details in a DM, or a private reply if your DMs are closed. |

</details>

<details>
<summary><strong>DJ roles, 24/7 mode and bot information</strong></summary>

Members with **Manage Server** can configure DJ roles and toggle 24/7 mode.

| Command | Action |
| :--- | :--- |
| `/dj add` · `/dj remove` | Give a role DJ access or take it away. Adding the first role enables DJ mode. |
| `/dj info` · `/dj toggle` · `/dj clear` | Inspect, switch or reset DJ restrictions. |
| `/247` | Keep Mewse in the voice channel when everyone leaves. Run it again to disable. |
| `/status` | Check the Lavalink connection, latency and uptime. |
| `/help` · `/faq` · `/about` | Browse commands, common questions and project information. |

</details>

## Host Mewse

Mewse runs as a Discord bot and a Lavalink audio server. MongoDB stores playlists, favourites, history and server settings.

1. **Get the code** and make a private copy of the [environment template](.env.example).

   ```sh
   git clone --depth 1 https://github.com/morgn404/Mewse.git
   cd Mewse
   cp -n .env.example .env
   chmod 600 .env
   ```

2. **Configure the bot.** Set `DISCORD_TOKEN`, `DATABASE_URL` and `LAVALINK_PASSWORD` in `.env`. Use MongoDB Atlas or a replica set. Follow the [Discord setup instructions](HOSTING.md#before-the-first-start) to invite your bot.
3. **Choose one deployment method.** Each guide covers database setup, startup and logs.

   | Method | What runs the bot |
   | :--- | :--- |
   | [Docker Compose](HOSTING.md#docker-compose) | Separate containers for Mewse and Lavalink, with an audio server health check. |
   | [PM2 on a VPS](HOSTING.md#pm2-on-a-debian-or-ubuntu-vps) | Node.js and Java processes on a Debian or Ubuntu host. |

Once both services are running, check `/status` and [test playback in Discord](HOSTING.md#verify-on-discord).

## Development

Use **Node.js 24** to run the offline tests. The install step generates the Prisma client. The tests use mock services, so you can run them without live credentials.

```sh
npm ci
npm test
```

[Commands](src/commands) · [Player and queue](src/structures) · [Database schema](prisma/schema.prisma) · [Tests](test/bot.test.js)

<p align="center">
  <a href="#readme">↑ Back to top</a>
</p>
