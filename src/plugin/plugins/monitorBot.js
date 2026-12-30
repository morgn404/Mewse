import http from "node:http";
import { Events } from "discord.js";
import { FAQ_DATA } from "../../constants/FAQ.js";
const TOPGG_API = "https://top.gg/api/v1/projects/@me/metrics";
const UPDATE_INTERVAL = 30_000;
const TOPGG_INTERVAL = 24 * 60 * 60 * 1000;
let cachedData = { guildCount: 0, totalMembers: 0 };
let httpServer = null;
let updateInterval = null;
let topggInterval = null;
async function getStats(client) {
    if (!client.shard) {
        return {
            guildCount: client.guilds.cache.size,
            totalMembers: client.guilds.cache.reduce((a, g) => a + g.memberCount, 0),
        };
    }
    try {
        const results = await client.shard.broadcastEval((c) => ({
            guilds: c.guilds.cache.size,
            members: c.guilds.cache.reduce((a, g) => a + (g.memberCount || 0), 0),
        }));
        return results.reduce((acc, v) => ({
            guildCount: acc.guildCount + v.guilds,
            totalMembers: acc.totalMembers + v.members,
        }), { guildCount: 0, totalMembers: 0 });
    }
    catch {
        return cachedData;
    }
}
async function updateCache(client) {
    cachedData = await getStats(client);
}
async function postTopggStats(client) {
    const token = client.config.topggToken;
    if (!token) {
        client.logger.warn("[top.gg] Token not found, skipping stats post.");
        return;
    }
    const body = { server_count: cachedData.guildCount };
    if (client.shard)
        body.shard_count = client.shard.count;
    try {
        const res = await fetch(TOPGG_API, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (res.status !== 204) {
            client.logger.warn(`[top.gg] POST failed — ${res.status}: ${await res.text()}`);
        }
    }
    catch (err) {
        client.logger.error(`[top.gg] Network error: ${String(err)}`);
    }
}
function startServer(client) {
    if (httpServer)
        return;
    const port = Number(client.config.port);
    if (!port)
        return;
    httpServer = http.createServer((req, res) => {
        const pathname = (req.url ?? "/").split("?", 1)[0];
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        if (req.method !== "GET") {
            res.writeHead(405).end(JSON.stringify({ error: "Method Not Allowed" }));
            return;
        }
        if (pathname === "/api/bot") {
            res.writeHead(200).end(JSON.stringify(cachedData));
            return;
        }
        if (pathname === "/api/faq") {
            res.writeHead(200).end(JSON.stringify(FAQ_DATA));
            return;
        }
        res.writeHead(404).end(JSON.stringify({ error: "Not Found" }));
    });
    httpServer.keepAliveTimeout = 5_000;
    httpServer.headersTimeout = 6_000;
    httpServer.requestTimeout = 10_000;
    httpServer.on("error", (err) => {
        client.logger.error(`Monitor API server error: ${err.message}`);
        if (err.code === "EADDRINUSE") {
            client.logger.error(`Port ${port} is already in use. Monitor API will not start.`);
            httpServer = null;
        }
    });
    httpServer.listen(port, process.env.MONITOR_HOST || "127.0.0.1", () => {
        updateCache(client)
            .then(async () => {
            updateInterval = setInterval(() => updateCache(client), UPDATE_INTERVAL);
            updateInterval.unref();
            await postTopggStats(client);
            topggInterval = setInterval(() => postTopggStats(client), TOPGG_INTERVAL);
            topggInterval.unref();
            client.logger.info(`Monitor API running on port ${port}`);
        })
            .catch((err) => {
            client.logger.error(`Monitor API failed initial cache update: ${String(err)}`);
        });
    });
}
async function shutdownServer() {
    if (updateInterval) {
        clearInterval(updateInterval);
        updateInterval = null;
    }
    if (topggInterval) {
        clearInterval(topggInterval);
        topggInterval = null;
    }
    if (httpServer) {
        await new Promise((resolve) => httpServer.close(() => resolve()));
        httpServer = null;
    }
}
const monitorBot = {
    name: "Monitor Plugin",
    version: "4.0.0",
    author: "Arjun",
    initialize(client) {
        client.once(Events.ClientReady, () => {
            if (!client.shard || client.shard.ids.includes(0)) {
                startServer(client);
            }
        });
        const cleanup = () => void shutdownServer();
        process.once("SIGINT", cleanup);
        process.once("SIGTERM", cleanup);
    },
};
export default monitorBot;
