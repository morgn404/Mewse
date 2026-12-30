import { ActivityType } from "discord.js";
import config from "../config.js";
export class Utils {
    static DEFAULT_IDLE_ACTIVITY = "Listening to your queries ✨";
    static formatTime(ms, isLive) {
        if (isLive || ms > 43_200_000)
            return "LIVE";
        const seconds = Math.floor((ms / 1000) % 60);
        const minutes = Math.floor((ms / 60_000) % 60);
        const hours = Math.floor(ms / 3_600_000);
        const pad = (n) => n.toString().padStart(2, "0");
        return hours > 0
            ? `${hours}:${pad(minutes)}:${pad(seconds)}`
            : `${minutes}:${pad(seconds)}`;
    }
    static formatNumber(num) {
        if (num >= 1e9)
            return `${(num / 1e9).toFixed(1)}B`;
        if (num >= 1e6)
            return `${(num / 1e6).toFixed(1)}M`;
        if (num >= 1e3)
            return `${(num / 1e3).toFixed(1)}K`;
        return num.toString();
    }
    static formatBytes(bytes) {
        if (bytes === 0)
            return "0 B";
        const i = Math.floor(Math.log(bytes) / Math.log(1024));
        return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${["B", "KB", "MB", "GB", "TB"][i]}`;
    }
    static truncate(text, maxLength) {
        if (!text)
            return "Unknown";
        return text.length > maxLength ? `${text.substring(0, maxLength - 3)}...` : text;
    }
    static parseTime(ts) {
        const text = ts.trim().toLowerCase();
        const sign = text.startsWith("-") ? -1 : 1;
        const input = text.replace(/^[+-]/, "");
        let seconds = 0;
        if (/^\d+(:[0-5]?\d){1,2}$/.test(input)) {
            seconds = input.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
        }
        else if (/^\d+$/.test(input)) {
            seconds = Number(input);
        }
        else if (/^(?:\d+[dhms]\s*)+$/.test(input)) {
            const units = { d: 86400, h: 3600, m: 60, s: 1 };
            for (const [, amount, unit] of input.matchAll(/(\d+)([dhms])/g))
                seconds += Number(amount) * units[unit];
        }
        else {
            return NaN;
        }
        return Number.isSafeInteger(seconds * 1000) ? sign * seconds * 1000 : NaN;
    }
    static updateStatus(client) {
        if (!client.user)
            return;
        const activePlayers = [...client.queue.values()].filter((player) => player.current);
        const activePlayer = activePlayers.length > 0
            ? activePlayers[Math.floor(Math.random() * activePlayers.length)]
            : null;
        const name = activePlayer?.current?.info
            ? `Listening to ${Utils.truncate(`${activePlayer.current.info.title} - ${activePlayer.current.info.author}`, 60)}`
            : Utils.DEFAULT_IDLE_ACTIVITY;
        client.user.setPresence({
            activities: [{ name, type: ActivityType.Listening }],
            status: config.botStatus,
        });
    }
}
