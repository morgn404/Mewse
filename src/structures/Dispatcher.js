import { ComponentType, MessageFlags } from "discord.js";
import { Constants } from "shoukaku";
import { TrackUtils } from "../utils/TrackUtils.js";
import { getButtons, handlePlayerInteraction } from "../utils/ButtonHelpers.js";
import { MetadataClient } from "../utils/MetadataClient.js";
import { Song } from "./Song.js";
import { updateSessionHistory } from "./SessionHistory.js";
import { canRetryOnSoundCloud } from "../utils/SoundCloudMatch.js";
export { Song } from "./Song.js";
export default class Dispatcher {
    static MAX_HISTORY = 100;
    static AUTOPLAY_BUFFER = 2;
    static CHECK_INTERVAL = 5000;
    static MAX_ACTIVE_MESSAGES = 3;
    client;
    guildId;
    player;
    channelId;
    voiceChannelId;
    queue = [];
    history = [];
    sessionHistory = [];
    loop = "off";
    autoplay = false;
    current = null;
    previous = null;
    paused = false;
    shuffle = false;
    consecutiveErrors = 0;
    isDestroying = false;
    activeMessages = [];
    fullMessageIds = new Set();
    currentMetadata = null;
    collector = null;
    autoplayInterval = null;
    isFillingAutoplay = false;
    autoplaySuppressed = false;
    idleDisconnectTimer = null;
    sessionIndex = -1;
    pendingSessionIndex = null;
    skipLoopReadd = false;
    starting = null;
    pendingFallback = null;
    stopping = null;
    emitPlayerEvent(event, ...args) {
        this.client.shoukaku.emit(event, ...args);
    }
    constructor(options) {
        this.client = options.client;
        this.guildId = options.guildId;
        this.channelId = options.channelId;
        this.voiceChannelId = options.voiceChannelId;
        this.player = options.player;
        this.setupHandlers();
    }
    get node() {
        return this.player.node;
    }
    get hasMusic() {
        return Boolean(this.current) || this.queue.length > 0;
    }
    get isIdle() {
        return !this.current && this.queue.length === 0;
    }
    get shouldAutoplay() {
        return this.autoplay && !this.autoplaySuppressed;
    }
    async resolveCurrentTrack() {
        if (this.pendingFallback)
            return this.pendingFallback;
        if (this.starting || this.stopping)
            return this.current;
        const encoded = this.player.track;
        if (!encoded) {
            if (this.current) {
                this.previous = this.current;
                this.current = null;
                this.currentMetadata = null;
            }
            return null;
        }
        if (!this.current)
            return null;
        if (this.current.encoded === encoded)
            return this.current;
        try {
            const decoded = await this.node.rest.decode(encoded);
            if (!decoded?.info)
                return null;
            const sameTrack = decoded.info.identifier === this.current.info.identifier;
            if (!sameTrack) {
                this.previous = this.current;
                this.current = null;
                this.currentMetadata = null;
                return null;
            }
            this.current = this.buildTrack(decoded, this.current.info.requester, this.current.isAutoplay ?? false);
            return this.current;
        }
        catch {
            return this.current;
        }
    }
    scheduleAutoplayFill() {
        if (!this.shouldAutoplay)
            return;
        void this.maintainAutoplayBuffer().catch((error) => {
            this.client.logger.debug(`Autoplay refill failed in guild ${this.guildId}:`, error);
        });
    }
    setAutoplaySuppressed(state) {
        this.autoplaySuppressed = state;
    }
    updateVoiceChannelId(id) {
        this.voiceChannelId = id;
    }
    getVoiceChannel() {
        const guild = this.client.guilds.cache.get(this.guildId);
        if (!guild)
            return null;
        const botId = this.client.user?.id;
        const botChannelId = botId ? guild.voiceStates.cache.get(botId)?.channelId : null;
        const vc = botChannelId ? guild.channels.cache.get(botChannelId) : null;
        if (vc?.isVoiceBased())
            return vc;
        const cached = guild.channels.cache.get(this.voiceChannelId);
        if (cached?.isVoiceBased())
            return cached;
        return null;
    }
    getHumanCount() {
        const channel = this.getVoiceChannel();
        if (!channel)
            return 0;
        return channel.members.filter(m => !m.user.bot).size;
    }
    clearIdleDisconnectTimer() {
        if (!this.idleDisconnectTimer)
            return;
        clearTimeout(this.idleDisconnectTimer);
        this.idleDisconnectTimer = null;
    }
    scheduleIdleDisconnect(delayMs) {
        if (this.idleDisconnectTimer || this.isDestroying)
            return;
        this.idleDisconnectTimer = setTimeout(() => {
            this.idleDisconnectTimer = null;
            void this.tryIdleDisconnect();
        }, delayMs);
        this.idleDisconnectTimer.unref();
    }
    async tryIdleDisconnect() {
        if (this.isDestroying || !this.exists)
            return;
        // An empty voice channel triggers a disconnect whether the bot is idle,
        // paused, or actively playing. Re-check occupancy at fire time so a user
        // who rejoined during the delay cancels the disconnect.
        if (this.getHumanCount() > 0)
            return;
        const is247 = await this.client.db.get_247(this.guildId)
            .then(data => {
            if (!data)
                return false;
            if (Array.isArray(data))
                return data.length > 0;
            return Boolean(data.voiceId);
        })
            .catch(() => true);
        if (is247)
            return;
        await this.destroy().catch((error) => {
            this.client.logger.debug(`Idle disconnect destroy failed in guild ${this.guildId}:`, error);
        });
    }
    setupHandlers() {
        let fallbackProgress = null;
        this.player.on("update", ({ state }) => {
            if (!fallbackProgress || this.current !== fallbackProgress.track || !state?.connected || this.paused)
                return;
            if (state.position > fallbackProgress.position && fallbackProgress.position > 0) {
                this.client.logger.info(`SoundCloud fallback for ${this.current.fallbackFrom} — playback advancing`);
                fallbackProgress = null;
            } else if (Number.isFinite(state.position)) {
                fallbackProgress.position = state.position;
            }
        });
        this.player.on("start", async (event) => {
            const startedTrack = event.track;
            if (!startedTrack)
                return;
            if (!this.current || this.current.encoded !== startedTrack.encoded) {
                const requester = this.current?.info.requester
                    ?? this.previous?.info.requester
                    ?? this.history[0]?.info.requester
                    ?? this.client.user
                    ?? null;
                if (requester) {
                    this.current = this.buildTrack(startedTrack, requester, false);
                }
            }
            fallbackProgress = this.current?.fallbackFrom ? { track: this.current, position: 0 } : null;
            if (this.current)
                this.addToHistory(this.current);
            this.emitPlayerEvent("trackStart", this.player, this.current, this);
            this.scheduleAutoplayFill();
        });
        const finishTrack = (event) => {
            const reason = typeof event === "string" ? event : event?.reason;
            if (this.pendingFallback || (!this.current && (event?.track?.encoded || reason === "loadFailed")))
                return;
            if (reason === "replaced" || (event?.track?.encoded && event.track.encoded !== this.current?.encoded))
                return;
            fallbackProgress = null;
            if (reason === "loadFailed" && this.current?.fallbackFrom)
                this.client.logger.info(`SoundCloud fallback for ${this.current.fallbackFrom} — replacement failed`);
            this.previous = this.current;
            this.current = null;
            this.currentMetadata = null;
            this.emitPlayerEvent("trackEnd", this.player, this.previous, this, reason ?? "finished");
        };
        this.player.on("end", finishTrack);
        this.player.on("stuck", (threshold) => this.emitPlayerEvent("trackStuck", this.player, this.current, this, threshold));
        this.player.on("closed", (...args) => this.emitPlayerEvent("socketClosed", this.player, ...args));
        this.player.on("exception", (data) => {
            this.emitPlayerEvent("trackException", this.player, this.current, this, data);
            // Retry on the exception itself. A later end for the same track is stale.
            if (!this.stopping && !this.isDestroying && canRetryOnSoundCloud(this.current))
                finishTrack({ reason: "loadFailed", track: data?.track });
        });
    }
    addMessage(msg) {
        this.activeMessages.push(msg);
        if (this.activeMessages.length > Dispatcher.MAX_ACTIVE_MESSAGES) {
            const old = this.activeMessages.shift();
            if (old) {
                this.fullMessageIds.delete(old.id);
                if (old.deletable)
                    old.delete().catch(() => { });
            }
        }
    }
    removeMessageById(id) {
        this.activeMessages = this.activeMessages.filter(m => m.id !== id);
        this.fullMessageIds.delete(id);
    }
    setMessageFull(id, full) {
        if (full)
            this.fullMessageIds.add(id);
        else
            this.fullMessageIds.delete(id);
    }
    setCurrentMetadata(data) {
        this.currentMetadata = data;
    }
    async clearMessages() {
        this.collector?.stop();
        this.collector?.removeAllListeners();
        this.collector = null;
        const messages = [...this.activeMessages];
        this.activeMessages.length = 0;
        this.fullMessageIds.clear();
        await Promise.allSettled(messages.map(m => m.delete().catch(() => { })));
    }
    async updateAllMessages() {
        const track = this.current;
        if (!track || this.activeMessages.length === 0)
            return;
        if (!this.currentMetadata) {
            this.currentMetadata = await MetadataClient.fetch(track, this.client);
        }
        if (!track.info?.requester)
            return;
        try {
            const isLiked = await this.client.db.isTrackLiked(track.info.requester.id, track).catch(() => false);
            const components = getButtons(this, track.info.isStream, isLiked).map(r => r.toJSON());
            const updates = this.activeMessages.map(async (msg) => {
                try {
                    if (!msg?.editable)
                        return null;
                    const embed = TrackUtils.buildEmbed(this.client, this, track, this.currentMetadata,
                        this.fullMessageIds.has(msg.id), msg.attachments.some(a => a.name === "ncs.gif"));
                    await msg.edit({ embeds: [embed], components });
                    return msg;
                }
                catch {
                    return null;
                }
            });
            const results = await Promise.all(updates);
            this.activeMessages = results.filter((m) => m !== null);
        }
        catch (error) {
            this.client.logger.error("Failed to update player messages:", error);
        }
    }
    async resendNowPlaying() {
        if (!this.current || this.isDestroying)
            return;
        const channel = this.client.guilds.cache.get(this.guildId)?.channels.cache.get(this.channelId);
        if (!channel?.isTextBased())
            return;
        await this.clearMessages();
        try {
            if (!this.currentMetadata) {
                this.currentMetadata = await MetadataClient.fetch(this.current, this.client);
            }
            let isLiked = false;
            if (this.current.info.requester?.id) {
                isLiked = await this.client.db.isTrackLiked(this.current.info.requester.id, this.current).catch(() => false);
            }
            const { isStream, length } = this.current.info;
            const sentEncoded = this.current.encoded;
            const files = TrackUtils.playerFiles(channel);
            const embed = TrackUtils.buildEmbed(this.client, this, this.current, this.currentMetadata, false, files.length > 0);
            const components = getButtons(this, isStream, isLiked).map(r => r.toJSON());
            const message = await channel.send({
                embeds: [embed],
                files,
                components,
                flags: MessageFlags.SuppressNotifications,
            });
            if (message) {
                this.addMessage(message);
                this.collector = message.createMessageComponentCollector({
                    componentType: ComponentType.Button,
                    time: isStream ? 120000 : Math.min(length + 60000, 900000),
                });
                this.collector.on("collect", (i) => handlePlayerInteraction(i, this, this.client));
                this.collector.on("end", () => {
                    const stillCurrent = this.current?.encoded === sentEncoded;
                    if (!stillCurrent && message.deletable) {
                        message.delete().catch(() => { });
                    }
                    this.removeMessageById(message.id);
                    this.collector?.removeAllListeners();
                    this.collector = null;
                });
            }
        }
        catch (error) {
            this.client.logger.error("Failed to resend player message:", error);
        }
    }
    addToHistory(song) {
        if (!song?.encoded)
            return;
        this.recordSessionTrack(song);
        const userId = song.info.requester?.id;
        if (userId) {
            this.client.db.addToUserHistory(userId, song).catch((error) => {
                this.client.logger.debug(`Failed to persist history for user ${userId}:`, error);
            });
            this.history.unshift(song);
            if (this.history.length > Dispatcher.MAX_HISTORY) {
                this.history.length = Dispatcher.MAX_HISTORY;
            }
        }
    }
    recordSessionTrack(song) {
        const next = updateSessionHistory(this.sessionHistory, song, { sessionIndex: this.sessionIndex, pendingSessionIndex: this.pendingSessionIndex }, Dispatcher.MAX_HISTORY);
        this.sessionIndex = next.sessionIndex;
        this.pendingSessionIndex = next.pendingSessionIndex;
    }
    updateChannelId(id) {
        this.channelId = id;
    }
    get exists() {
        return this.client.queue.get(this.guildId) === this;
    }
    async play() {
        if (!this.exists || this.isDestroying || this.current || this.starting || this.pendingFallback)
            return false;
        const nextSong = this.queue.shift();
        if (!nextSong)
            return false;
        this.current = nextSong;
        // An end event can arrive on the websocket before playTrack's HTTP response.
        const started = Promise.withResolvers();
        this.starting = started.promise;
        try {
            await this.player.playTrack({ track: { encoded: nextSong.encoded }, paused: false });
            this.paused = false;
            return true;
        }
        catch (error) {
            this.client.logger.error("Error in playTrack:", error);
            if (this.current === nextSong) {
                this.current = null;
                this.queue.unshift(nextSong);
            }
            throw error;
        }
        finally {
            this.starting = null;
            started.resolve();
        }
    }
    async setPaused(state) {
        if (!this.player || this.isDestroying)
            return;
        await this.player.setPaused(state);
        this.paused = state;
        await this.updateAllMessages();
    }
    async pause(channelId) {
        if (channelId)
            this.channelId = channelId;
        const currentMessageChannelId = this.activeMessages[0]?.channelId;
        await this.setPaused(!this.paused);
        if (channelId && currentMessageChannelId && currentMessageChannelId !== channelId) {
            await this.resendNowPlaying();
        }
    }
    async previousTrack(channelId) {
        if (!this.player || this.isDestroying)
            return false;
        if (channelId)
            this.channelId = channelId;
        const targetIndex = this.sessionIndex - 1;
        const target = targetIndex >= 0 ? this.sessionHistory[targetIndex] : null;
        if (!target)
            return false;
        this.pendingSessionIndex = targetIndex;
        if (this.current)
            this.queue.unshift(this.current);
        this.queue.unshift(target);
        // The upcoming stopTrack() fires "end" -> TrackEnd. Suppress the loop
        // re-add once so repeat/queue loop doesn't duplicate the ended track
        // on top of the previous-track navigation we just set up.
        this.skipLoopReadd = true;
        try {
            await this.skip();
        }
        catch (error) {
            this.queue.splice(0, this.current ? 2 : 1);
            this.pendingSessionIndex = null;
            this.skipLoopReadd = false;
            throw error;
        }
        return true;
    }
    async stopPlayback() {
        if (this.stopping)
            throw new Error("A track change is already in progress.");
        this.stopping = Promise.resolve().then(() => this.player.stopTrack());
        try {
            await this.stopping;
        }
        finally {
            this.stopping = null;
        }
    }
    async skip(amount = 1, channelId) {
        if (!this.player || this.isDestroying)
            return;
        if (channelId)
            this.channelId = channelId;
        const skipped = this.queue.splice(0, amount - 1);
        if (this.pendingFallback) {
            const failed = this.pendingFallback;
            this.pendingFallback = null;
            this.skipLoopReadd = true;
            this.emitPlayerEvent("trackEnd", this.player, failed, this, "stopped");
            return;
        }
        try {
            await this.stopPlayback();
        }
        catch (error) {
            this.queue.unshift(...skipped);
            throw error;
        }
    }
    seek(time) {
        if (!this.player || this.isDestroying)
            return;
        return this.player.seekTo(time);
    }
    async stop() {
        if (!this.player || this.isDestroying)
            return;
        if (this.pendingFallback)
            this.pendingFallback = null;
        else
            await this.stopPlayback();
        this.queue.length = 0;
        this.history.length = 0;
        this.sessionHistory.length = 0;
        this.sessionIndex = -1;
        this.pendingSessionIndex = null;
        this.skipLoopReadd = false;
        this.loop = "off";
        this.disableAutoplay();
    }
    setLoop(mode) {
        this.loop = mode;
    }
    toggleShuffle() {
        this.shuffle = !this.shuffle;
        if (this.shuffle && this.queue.length > 1) {
            const userTracks = this.queue.filter(s => !s.isAutoplay);
            const autoTracks = this.queue.filter(s => s.isAutoplay);
            for (let i = userTracks.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [userTracks[i], userTracks[j]] = [userTracks[j], userTracks[i]];
            }
            this.queue = [...userTracks, ...autoTracks];
        }
    }
    buildTrack(track, user, isAutoplay = false) {
        return new Song(track, user, isAutoplay);
    }
    enableAutoplay() {
        this.autoplay = true;
        if (!this.autoplayInterval) {
            this.autoplayInterval = setInterval(() => {
                this.scheduleAutoplayFill();
            }, Dispatcher.CHECK_INTERVAL);
            this.autoplayInterval.unref();
        }
        this.scheduleAutoplayFill();
    }
    disableAutoplay() {
        this.autoplay = false;
        if (this.autoplayInterval) {
            clearInterval(this.autoplayInterval);
            this.autoplayInterval = null;
        }
        this.queue = this.queue.filter(s => !s.isAutoplay);
    }
    async maintainAutoplayBuffer() {
        if (!this.shouldAutoplay || this.isFillingAutoplay || this.isDestroying)
            return;
        const currentAuto = this.queue.filter(s => s.isAutoplay).length;
        const needed = Dispatcher.AUTOPLAY_BUFFER - currentAuto;
        if (needed <= 0)
            return;
        this.isFillingAutoplay = true;
        try {
            const ref = this.current
                ?? this.previous
                ?? this.sessionHistory[this.sessionIndex]
                ?? this.sessionHistory[this.sessionHistory.length - 1]
                ?? this.history[0];
            if (!ref)
                return;
            const tracks = await this.client.queue.resolveAutoplayBatch(this, ref, needed);
            if (tracks.length > 0 && this.shouldAutoplay && !this.isDestroying) {
                const botUser = this.client.user;
                if (!botUser)
                    return;
                const autoIdx = this.queue.findIndex(s => s.isAutoplay);
                const idx = autoIdx === -1 ? this.queue.length : autoIdx;
                const available = this.client.config.maxQueueSize - this.queue.length - Number(Boolean(this.current));
                const songs = tracks.slice(0, Math.max(0, available)).map(t => this.buildTrack(t, botUser, true));
                this.queue.splice(idx, 0, ...songs);
            }
        }
        finally {
            this.isFillingAutoplay = false;
        }
    }
    addUserTrack(track) {
        const idx = this.queue.findIndex(s => s.isAutoplay);
        if (idx === -1)
            this.queue.push(track);
        else
            this.queue.splice(idx, 0, track);
        this.scheduleAutoplayFill();
    }
    addUserTracks(tracks) {
        const idx = this.queue.findIndex(s => s.isAutoplay);
        if (idx === -1)
            this.queue.push(...tracks);
        else
            this.queue.splice(idx, 0, ...tracks);
        this.scheduleAutoplayFill();
    }
    async destroy() {
        if (this.isDestroying)
            return;
        this.isDestroying = true;
        this.pendingFallback = null;
        this.clearIdleDisconnectTimer();
        if (this.autoplayInterval) {
            clearInterval(this.autoplayInterval);
            this.autoplayInterval = null;
        }
        this.collector?.stop();
        this.collector?.removeAllListeners();
        this.collector = null;
        this.player.removeAllListeners();
        await this.clearMessages();
        this.queue.length = 0;
        this.history.length = 0;
        this.sessionHistory.length = 0;
        this.activeMessages.length = 0;
        this.fullMessageIds.clear();
        this.sessionIndex = -1;
        this.pendingSessionIndex = null;
        this.skipLoopReadd = false;
        this.current = null;
        this.previous = null;
        this.currentMetadata = null;
        if (this.player.node.state === Constants.State.CONNECTED) {
            await this.client.shoukaku.leaveVoiceChannel(this.guildId).catch(async (error) => {
                this.client.logger.debug(`leaveVoiceChannel failed in guild ${this.guildId}, forcing local cleanup:`, error);
                await this.client.shoukaku.leaveVoiceChannelLocal(this.guildId);
            });
        }
        else {
            await this.client.shoukaku.leaveVoiceChannelLocal(this.guildId);
        }
        if (this.exists)
            this.client.queue.delete(this.guildId);
        this.emitPlayerEvent("playerDestroy", this.player);
    }
}
