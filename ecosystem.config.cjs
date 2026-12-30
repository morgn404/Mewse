const path = require("node:path");
const fs = require("node:fs");
const { parseEnv } = require("node:util");
const settings = parseEnv(fs.readFileSync(path.join(__dirname, ".env"), "utf8"));
const keys = ["LAVALINK_PASSWORD", "SPOTIFY_ENABLED", "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET",
    "YOUTUBE_OAUTH_ENABLED", "YOUTUBE_OAUTH_CLIENT_ID", "YOUTUBE_OAUTH_CLIENT_SECRET", "YOUTUBE_OAUTH_REFRESH_TOKEN"];
const env = Object.fromEntries(keys.map(key => [key, settings[key] || ""]));
if (!env.LAVALINK_PASSWORD) throw new Error("Missing LAVALINK_PASSWORD in .env");
env.SPOTIFY_ENABLED ||= "false";
env.YOUTUBE_OAUTH_ENABLED ||= "false";
module.exports = {
    apps: [
        {
            name: "lavalink",
            cwd: path.join(__dirname, "Lavalink Server - Primary"),
            script: "start.sh",
            interpreter: "bash",
            env,
        },
        {
            name: "jazzmusic",
            cwd: path.join(__dirname, "jazzmusic"),
            script: "dist/index.js",
            env: { NODE_ENV: "production" },
        },
    ],
};
