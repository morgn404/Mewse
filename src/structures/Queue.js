import { Constants, LoadType } from "shoukaku";
import { Dispatcher } from "./index.js";
import { soundCloudMatch, linkMetadata } from "../utils/SoundCloudMatch.js";
function isTrackLike(input) {
    if (!input || typeof input !== "object")
        return false;
    const track = input;
    return typeof track.encoded === "string"
        && !!track.info
        && typeof track.info.identifier === "string"
        && typeof track.info.author === "string"
        && typeof track.info.title === "string"
        && typeof track.info.isStream === "boolean";
}
export class Queue extends Map {
    client;
    cleanupInterval = null;
    static CACHE_TTL = 300000;
    static CLEANUP_INTERVAL = 60000;
    static RESOLVE_RETRY_COUNT = 2;
    static RESOLVE_RETRY_DELAY_MS = 250;
    constructor(client) {
        super();
        this.client = client;
        this.startCleanup();
    }
    startCleanup() {
        if (this.cleanupInterval)
            return;
        this.cleanupInterval = setInterval(() => {
            this.cleanup();
        }, Queue.CLEANUP_INTERVAL);
        this.cleanupInterval.unref();
    }
    cleanup() {
        for (const [guildId, dispatcher] of this.entries()) {
            if (dispatcher.isDestroying) {
                continue;
            }
            if (!dispatcher.current && dispatcher.queue.length === 0) {
                const guild = this.client.guilds.cache.get(guildId);
                const botId = this.client.user?.id;
                const botChannelId = botId ? guild?.voiceStates.cache.get(botId)?.channelId : null;
                if (!botChannelId) {
                    dispatcher.destroy().catch((error) => {
                        this.client.logger.debug(`Failed to destroy stale dispatcher for guild ${guildId}:`, error);
                    });
                }
            }
        }
        const cacheNow = Date.now();
        for (const [guildId, data] of this.client.guildCache.entries()) {
            if (cacheNow - data.timestamp > Queue.CACHE_TTL) {
                this.client.guildCache.delete(guildId);
            }
        }
    }
    async create(guild, voice, channel) {
        const existing = this.get(guild.id);
        if (existing)
            return existing.isDestroying || existing.voiceChannelId !== voice.id ? null : existing;
        if (!this.client.shoukaku.getIdealNode())
            return null;
        try {
            const player = await this.client.shoukaku.joinVoiceChannel({
                guildId: guild.id,
                channelId: voice.id,
                shardId: guild.shardId,
                deaf: true,
            });
            const dispatcher = new Dispatcher({
                client: this.client,
                guildId: guild.id,
                channelId: channel.id,
                voiceChannelId: voice.id,
                player,
            });
            this.set(guild.id, dispatcher);
            this.client.shoukaku.emit("playerCreate", dispatcher.player);
            return dispatcher;
        }
        catch (error) {
            this.client.logger.error("Failed to join voice channel:", error);
            return null;
        }
    }
    async search(query, node = this.client.shoukaku.getIdealNode()) {
        const text = query.trim();
        if (!node || !text)
            return null;
        if (/^https?:\/\//i.test(text)) {
            const result = await this.resolve(text, node);
            if (result && result.loadType !== LoadType.ERROR && result.loadType !== LoadType.EMPTY)
                return result;
            const metadata = await linkMetadata(text, this, node);
            const match = metadata && await soundCloudMatch(this, metadata, node);
            return match ? { loadType: LoadType.TRACK, data: match } : result;
        }
        const source = /^(sc|sp)(?:search)?:\s*/i.exec(text);
        if (source) {
            const term = text.slice(source[0].length);
            return term ? this.resolve(`${source[1].toLowerCase()}search:${term}`, node) : null;
        }
        const engine = this.client.config.searchEngine;
        const result = await this.resolve(`${engine}:${text}`, node);
        const missing = !result || result.loadType === LoadType.EMPTY || result.loadType === LoadType.ERROR ||
            (result.loadType === LoadType.SEARCH && !result.data?.length);
        if (missing && (engine === "ytmsearch" || engine === "ytsearch"))
            return this.resolve(`scsearch:${text}`, node);
        return result;
    }
    isAbortError(error) {
        if (!error || typeof error !== "object")
            return false;
        const candidate = error;
        const name = typeof candidate.name === "string" ? candidate.name : "";
        const message = typeof candidate.message === "string" ? candidate.message : "";
        const code = typeof candidate.code === "string" ? candidate.code : "";
        return name === "AbortError" || code === "ABORT_ERR" || message.toLowerCase().includes("aborted");
    }
    async waitForRetry(delayMs) {
        await new Promise((resolve) => {
            const timer = setTimeout(resolve, delayMs);
            timer.unref();
        });
    }
    async resolve(identifier, node) {
        const targetNode = node && node.state === Constants.State.CONNECTED ? node : this.client.shoukaku.getIdealNode();
        if (!targetNode)
            return null;
        for (let attempt = 1; attempt <= Queue.RESOLVE_RETRY_COUNT; attempt++) {
            try {
                return (await targetNode.rest.resolve(identifier)) ?? null;
            }
            catch (error) {
                const canRetry = this.isAbortError(error) && attempt < Queue.RESOLVE_RETRY_COUNT;
                if (!canRetry)
                    return null;
                await this.waitForRetry(Queue.RESOLVE_RETRY_DELAY_MS * attempt);
            }
        }
        return null;
    }
    async resolveAutoplayBatch(dispatcher, ref, count) {
        const node = dispatcher.node.state === Constants.State.CONNECTED ? dispatcher.node : this.client.shoukaku.getIdealNode();
        if (!node)
            return [];
        const { author, title } = ref.info;
        const cleanTitle = title.replace(/[\(\[](?:official|video|lyric|prod|hq|remaster).*?[\)\]]/gi, "").trim();
        const query = `${this.client.config.searchEngine}:${cleanTitle} ${author}`;
        try {
            const res = await this.resolve(query, node);
            if (!res?.data)
                return [];
            let tracks = [];
            if (res.loadType === LoadType.SEARCH) {
                tracks = Array.isArray(res.data) ? res.data : [];
            }
            else if (res.loadType === LoadType.TRACK) {
                tracks = [res.data];
            }
            else if (res.loadType === LoadType.PLAYLIST) {
                const playlistData = res.data;
                tracks = Array.isArray(playlistData.tracks) ? playlistData.tracks : [];
            }
            const historyIds = new Set([
                ...dispatcher.history.map(t => t.info.identifier),
                ...dispatcher.queue.map(t => t.info.identifier),
                dispatcher.current?.info.identifier,
            ].filter((id) => id !== undefined));
            return tracks
                .filter(isTrackLike)
                .filter(t => !historyIds.has(t.info.identifier) && !t.info.isStream)
                .slice(0, count);
        }
        catch {
            return [];
        }
    }
    stopCleanup() {
        if (this.cleanupInterval) {
            clearInterval(this.cleanupInterval);
            this.cleanupInterval = null;
        }
    }
    async destroyAll() {
        this.stopCleanup();
        await Promise.allSettled([...this.values()].map(d => d.destroy()));
        this.clear();
    }
}
