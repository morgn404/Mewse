<img src="branding/mewse/mono.png" alt="Mewse wearing headphones" width="144">

# Mewse

Nine lives. Infinite playlists.

Mewse is a Discord music bot with queue controls, saved playlists, listening history, favourites, DJ roles and an optional 24/7 voice connection.

## Host Mewse

Follow the [hosting guide](HOSTING.md) for Docker Compose or PM2. Copy [the configuration template](.env.example) to a private `.env` file and supply your own Discord token, MongoDB URI and Lavalink password. Spotify search needs separate developer credentials.

## Try it in Discord

Join a voice channel and run `/play` with a title or supported URL. Use `sc:` for SoundCloud or `sp:` for Spotify in the song field. Use `/queue` to see upcoming tracks and `/help` for all commands.

## Run the offline tests

Use Node.js 24 in the bot directory.

```sh
cd jazzmusic
npm ci
npm test
```
