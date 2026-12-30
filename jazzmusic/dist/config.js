import { config as dotenvConfig } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { z } from "zod";
const envName = (process.env.NODE_ENV ?? "").toLowerCase();
const isDev = envName === "dev" || envName === "development";
const envFile = isDev ? ".env.dev" : ".env";
const botDir = fileURLToPath(new URL("../", import.meta.url));
dotenvConfig({
    path: [path.join(botDir, envFile), path.resolve(botDir, "..", envFile)],
    quiet: true,
});
const env = (name, fallback = "") => process.env[name]?.trim() || fallback;
const requiredEnv = (name) => {
    const value = env(name);
    if (!value)
        throw new Error(`Missing required environment variable: ${name}`);
    return value;
};
const intEnv = (name, fallback, min = 0) => {
    const raw = env(name);
    if (!raw)
        return fallback;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || (name === "PORT" && value > 65535))
        throw new Error(`Invalid numeric environment variable: ${name}=${raw}`);
    return value;
};
const LavalinkNodeSchema = z.object({
    name: z.string().optional(),
    url: z.string().min(1),
    auth: z.string().trim().min(1).optional(),
    secure: z.boolean().default(false),
});
const LavalinkConfigSchema = z.object({
    production: z.object({
        nodes: z.array(LavalinkNodeSchema).min(1),
    }),
    development: z
        .object({
        nodes: z.array(LavalinkNodeSchema).default([]),
    })
        .optional(),
});
const loadLavalinkNodes = () => {
    const configPath = env("LAVALINK_CONFIG_PATH") || path.join(botDir, "lavalink.yml");
    if (!fs.existsSync(configPath))
        throw new Error(`Lavalink configuration file not found: ${configPath}`);
    const raw = fs.readFileSync(configPath, "utf8");
    const parsed = LavalinkConfigSchema.parse(yaml.load(raw));
    const devNodes = parsed.development?.nodes ?? [];
    const nodesData = isDev && devNodes.length > 0 ? devNodes : parsed.production.nodes;
    return nodesData.map((node, i) => ({
        name: node.name?.trim() || `Node-${i + 1}`,
        url: nodesData.length === 1 ? env("LAVALINK_URL", node.url.trim()) : node.url.trim(),
        auth: node.auth ?? requiredEnv("LAVALINK_PASSWORD"),
        secure: node.secure,
    }));
};
const ICONS = {
    youtube: "https://od.lk/s/NDBfMTE4NDczNjg1Xw/youtube.png",
    spotify: "https://od.lk/s/NDBfMTE4NDczNjgzXw/spotify.png",
    soundcloud: "https://od.lk/s/NDBfMTE4NDczNjgyXw/soundcloud.png",
    applemusic: "https://od.lk/s/NDBfMTE4NDczNjgwXw/applemusic.png",
    deezer: "https://od.lk/s/NDBfMTE4NDczNjgxXw/deezer.png",
    jiosaavn: "https://od.lk/s/NDBfMTE4NDczNjc5Xw/jiosavan.png",
    tidal: "https://od.lk/s/NDBfMTM1Mjg1NzE2Xw/tidal.png",
};
const databaseUrl = requiredEnv("DATABASE_URL");
if (!/^mongodb(\+srv)?:\/\//.test(databaseUrl))
    throw new Error("DATABASE_URL must be a MongoDB connection string.");
const CONFIG = {
    applicationId: env("DISCORD_APPLICATION_ID"),
    token: requiredEnv("DISCORD_TOKEN"),
    topggToken: env("TOPGG_TOKEN"),
    botStatus: env("BOT_STATUS", "idle"),
    searchEngine: env("SEARCH_ENGINE", "ytmsearch"),
    port: intEnv("PORT", 7756, 1),
    maxQueueSize: intEnv("MAX_QUEUE_SIZE", 2500, 1),
    maxPlaylistSize: intEnv("MAX_PLAYLIST_SIZE", 15, 1),
    maxPlaylistSongLimit: intEnv("MAX_PLAYLIST_SONG_LIMIT", 1000, 1),
    maxLikedSongs: intEnv("MAX_LIKED_SONGS", 100, 1),
    maxHistorySize: intEnv("MAX_HISTORY_SIZE", 100, 1),
    joinLeaveChannelID: env("JOIN_LEAVE_CHANNEL_ID"),
    youtube: { apiKey: env("YOUTUBE_API_KEY") },
    icons: ICONS,
    lavalink: loadLavalinkNodes(),
};
export default CONFIG;
