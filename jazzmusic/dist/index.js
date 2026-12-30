import Jazzmusic from "./structures/Jazzmusic.js";
import { DiscordAPIError } from "discord.js";
const client = new Jazzmusic();
const IGNORED_CODES = new Set([10062, 10001, 40060, 50001, 50013]);
const isIgnoredDiscordError = (err) => {
    if (!(err instanceof DiscordAPIError))
        return false;
    return IGNORED_CODES.has(Number(err.code));
};
const shutdown = (exitCode = 0) => {
    void client.gracefulShutdown(exitCode);
};
process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));
process.on("uncaughtException", (error) => {
    if (isIgnoredDiscordError(error))
        return;
    client.logger.error("Uncaught Exception:", error);
    shutdown(1);
});
process.on("unhandledRejection", (reason) => {
    if (isIgnoredDiscordError(reason))
        return;
    client.logger.error("Unhandled Rejection:", reason);
    shutdown(1);
});
client.start();
