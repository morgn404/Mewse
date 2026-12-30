import { fileURLToPath } from "node:url";
import { EmbedBuilder, StringSelectMenuOptionBuilder, escapeMarkdown } from "discord.js";
import { Utils } from "./Utils.js";
export class TrackUtils {
    static isTrackInfoLike(value) {
        if (!value || typeof value !== "object")
            return false;
        const info = value;
        return typeof info.identifier === "string"
            && typeof info.title === "string"
            && typeof info.author === "string"
            && typeof info.length === "number"
            && typeof info.sourceName === "string"
            && typeof info.isStream === "boolean";
    }
    static isTrackLike(value) {
        if (!value || typeof value !== "object")
            return false;
        const track = value;
        return typeof track.encoded === "string" && this.isTrackInfoLike(track.info);
    }
    static buildEntries(entries, selectedIndices, formatOptions) {
        const selectOptions = entries.map((entry) => this.buildSelectOption(entry.info, entry.index, selectedIndices.has(entry.index)));
        const list = entries
            .map((entry) => this.formatTrack(entry.info, entry.index + 1, entry.timestamp ?? "", formatOptions))
            .join("\n\n");
        return { options: selectOptions, list };
    }
    static deserialize(input) {
        if (!input)
            return null;
        if (typeof input === "string") {
            try {
                const parsed = JSON.parse(input);
                return this.isTrackLike(parsed) ? parsed : null;
            }
            catch {
                return null;
            }
        }
        return this.isTrackLike(input) ? input : null;
    }
    static serialize(track) {
        const info = {
            identifier: track.info.identifier,
            title: track.info.title,
            author: track.info.author,
            uri: track.info.uri,
            length: track.info.length,
            sourceName: track.info.sourceName,
            isStream: track.info.isStream,
        };
        if (typeof track.info.isSeekable === "boolean")
            info.isSeekable = track.info.isSeekable;
        if (typeof track.info.position === "number")
            info.position = track.info.position;
        if (typeof track.info.artworkUrl === "string")
            info.artworkUrl = track.info.artworkUrl;
        if (typeof track.info.isrc === "string")
            info.isrc = track.info.isrc;
        return JSON.stringify({ encoded: track.encoded, info });
    }
    static sanitizeText(text, maxLength) {
        return escapeMarkdown(Utils.truncate(text || "Unknown", maxLength));
    }
    static buildProgressBar(positionMs, lengthMs, size = 15) {
        const total = Number.isFinite(lengthMs) ? lengthMs : 0;
        if (total <= 0)
            return "🔴 LIVE";
        const position = Math.max(0, Math.min(Number.isFinite(positionMs) ? positionMs : 0, total));
        const filled = Math.min(size - 1, Math.floor((position / total) * size));
        const bar = "▬".repeat(filled) + "🔘" + "▬".repeat(Math.max(0, size - 1 - filled));
        return `${bar}\n\`${Utils.formatTime(position)} / ${Utils.formatTime(total)}\``;
    }
    static formatTrack(info, index = null, timestamp = "", options = {}) {
        const title = this.sanitizeText(info.title, options.titleMaxLength ?? 80);
        const author = this.sanitizeText(info.author, options.authorMaxLength ?? 25);
        const duration = Utils.formatTime(info.length || 0);
        const prefix = index !== null ? `**${index}.** ` : "";
        const authorSearchUri = `https://www.google.com/search?q=${encodeURIComponent(info.author || "")}`;
        return `${prefix}**${title}** | \`${duration}\`\n> By [${author}](${authorSearchUri})${timestamp}`;
    }
    static buildSelectOption(info, index, isSelected) {
        const label = Utils.truncate(`${index + 1}. ${info.title} | ${Utils.formatTime(info.length)}`, 100);
        const description = Utils.truncate(info.author || "Unknown Artist", 100);
        return new StringSelectMenuOptionBuilder()
            .setLabel(label)
            .setDescription(description)
            .setValue(index.toString())
            .setDefault(isSelected);
    }
    static playerFiles(channel) {
        const me = channel?.guild?.members.me;
        return me && channel.permissionsFor(me)?.has("AttachFiles")
            ? [fileURLToPath(new URL("../ncs.gif", import.meta.url))]
            : [];
    }
    static buildEmbed(client, player, track, data, full = false, withAttachment = false) {
        const { title, author, length, uri, sourceName, requester, isStream } = track.info;
        const cleanTitle = Utils.truncate(title, 97);
        const cleanAuthor = Utils.truncate(author, 47);
        const requesterName = requester?.username ?? requester?.globalName ?? "Unknown";
        const duration = isStream
            ? "LIVE 🔴"
            : full
                ? `${Utils.formatTime(player.player.position)} / ${Utils.formatTime(length)}`
                : Utils.formatTime(length);
        const descriptionLines = [
            `**${cleanTitle}**`,
            ``,
            `ℹ️ **Duration** : ${duration}`,
            `ℹ️ **Author** : ${cleanAuthor}`,
            `ℹ️ **Requester** : ${requesterName}`,
        ];
        if (full && !isStream) {
            descriptionLines.push(``, this.buildProgressBar(player.player.position, length));
        }
        const description = descriptionLines.join("\n");
        const artworkUrl = data?.thumb
            ?? track.info.artworkUrl
            ?? null;
        const embed = new EmbedBuilder()
            .setColor(client.color.main)
            .setDescription(description)
            .setFooter({ text: `Developed and maintained by K4ran` });
        if (withAttachment)
            embed.setThumbnail("attachment://ncs.gif");
        if (artworkUrl && URL.canParse(artworkUrl) && /^https?:/.test(artworkUrl))
            embed.setImage(artworkUrl);
        if (full && player.queue.length > 0) {
            const next = player.queue[0]?.info;
            if (next) {
                const nextTitle = escapeMarkdown(Utils.truncate(next.title, 50));
                embed.addFields({
                    name: "Up Next",
                    value: nextTitle,
                    inline: true,
                }, { name: "Queue", value: `${player.queue.length} track(s)`, inline: true });
            }
        }
        return embed;
    }
    static generatePageData(items, currentPage, selectedIndices, itemsPerPage = 10, formatOptions) {
        const startIndex = currentPage * itemsPerPage;
        const displayItems = items.slice(startIndex, startIndex + itemsPerPage);
        const entries = [];
        for (let i = 0; i < displayItems.length; i++) {
            const item = displayItems[i];
            if (!item)
                continue;
            const track = this.deserialize(item.track);
            if (!track)
                continue;
            const when = item.playedAt ?? item.likedAt;
            const timestamp = when ? ` | <t:${Math.floor(new Date(when).getTime() / 1000)}:R>` : "";
            entries.push({ info: track.info, index: startIndex + i, timestamp });
        }
        const { options, list } = this.buildEntries(entries, selectedIndices, formatOptions);
        return { options, list, displayItems };
    }
    static generateRawPageData(tracks, selectedIndices) {
        const entries = tracks.map((track, index) => ({ info: track.info, index }));
        return this.buildEntries(entries, selectedIndices);
    }
    static generateStatusText(selectedIndices, currentPage = 1, totalPages = 1, itemsPerPage = 10) {
        const selectionsByPage = new Map();
        if (totalPages > 1) {
            for (const index of selectedIndices) {
                const page = Math.floor(index / itemsPerPage);
                selectionsByPage.set(page, (selectionsByPage.get(page) || 0) + 1);
            }
        }
        const lines = ["-# Select songs from the dropdown menu."];
        if (selectionsByPage.size > 0 && totalPages > 1) {
            const parts = [...selectionsByPage.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([page, count]) => `**${count}** from pg **${page + 1}**`);
            lines.push(`-# Selected: ${parts.join(", ")}`);
        }
        const pageInfo = totalPages > 1 ? ` | Page: **${currentPage}/${totalPages}**` : "";
        lines.push(`-# Total Selected: **${selectedIndices.size}**${pageInfo}`);
        return lines.join("\n");
    }
}
