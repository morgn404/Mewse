import { ContainerBuilder, MessageFlags } from "discord.js";
import { Event } from "../../structures/index.js";
import { canRetryOnSoundCloud, soundCloudMatch } from "../../utils/SoundCloudMatch.js";
export default class TrackEnd extends Event {
    constructor(client, file) {
        super(client, file, { name: "trackEnd" });
    }
    async run(_player, track, dispatcher, reason) {
        if (dispatcher.isDestroying || dispatcher.pendingFallback)
            return;
        let recovered = false;
        if (reason === "loadFailed" && canRetryOnSoundCloud(track) && !dispatcher.stopping && !dispatcher.current) {
            dispatcher.pendingFallback = track;
            const active = () => dispatcher.pendingFallback === track && dispatcher.exists && !dispatcher.isDestroying;
            let match;
            try {
                match = await soundCloudMatch(this.client.queue, track.info, dispatcher.node, active);
                if (dispatcher.starting)
                    await dispatcher.starting;
            } catch {
                this.client.logger.error("SoundCloud fallback failed while checking metadata.");
            }
            if (dispatcher.pendingFallback !== track)
                return;
            dispatcher.pendingFallback = null;
            if (!dispatcher.exists || dispatcher.isDestroying || dispatcher.current || dispatcher.stopping)
                return;
            if (match) {
                dispatcher.queue.unshift(dispatcher.buildTrack(match, track.info.requester, false));
                recovered = true;
            }
        }
        if (reason === "loadFailed" && !recovered) {
            dispatcher.consecutiveErrors = (dispatcher.consecutiveErrors || 0) + 1;
            const stopping = dispatcher.consecutiveErrors > 5;
            if (dispatcher.consecutiveErrors === 1 || stopping) {
                const channel = this.client.channels.cache.get(dispatcher.channelId);
                if (channel?.isTextBased()) {
                    const message = stopping
                        ? "Playback stopped after repeated loading failures."
                        : track?.info?.sourceName === "youtube"
                            ? "YouTube playback failed, possibly due to a sign-in requirement. I couldn’t confirm a SoundCloud match. Try `/search` with `sc: title artist`."
                            : track?.info?.sourceName === "spotify"
                                ? "Spotify playback failed and I couldn’t confirm a SoundCloud match. Try `/search` with `sc: title artist`."
                                : "Skipped this track because the audio couldn't be loaded.";
                    const container = new ContainerBuilder()
                        .setAccentColor(this.client.color.red)
                        .addTextDisplayComponents(t => t.setContent(message));
                    await channel.send({
                        components: [container],
                        flags: [MessageFlags.IsComponentsV2, MessageFlags.SuppressNotifications],
                    }).catch((error) => {
                        this.client.logger.debug(`Failed to send load-failure notice in guild ${dispatcher.guildId}:`, error);
                    });
                }
            }
            if (stopping)
                return void await dispatcher.destroy();
        }
        else if (reason !== "loadFailed") {
            dispatcher.consecutiveErrors = 0;
        }
        if (dispatcher.isDestroying)
            return;
        try {
            // A websocket event can arrive before the matching REST call completes.
            if (dispatcher.starting)
                await dispatcher.starting;
            if (dispatcher.stopping)
                await dispatcher.stopping;
            await dispatcher.clearMessages();
            if (dispatcher.current || dispatcher.isDestroying)
                return;
            const suppressLoopReadd = dispatcher.skipLoopReadd || reason === "loadFailed" ||
                (reason === "stopped" && dispatcher.loop === "repeat");
            dispatcher.skipLoopReadd = false;
            if (!suppressLoopReadd && track && dispatcher.loop === "repeat") {
                dispatcher.queue.unshift(dispatcher.buildTrack(track, track.info.requester, false));
            }
            else if (!suppressLoopReadd && track && dispatcher.loop === "queue") {
                dispatcher.addUserTrack(dispatcher.buildTrack(track, track.info.requester, false));
            }
            if (dispatcher.queue.length > 0) {
                await dispatcher.play();
                if (dispatcher.shouldAutoplay) {
                    dispatcher.maintainAutoplayBuffer().catch((error) => {
                        this.client.logger.debug(`Autoplay refill failed in guild ${dispatcher.guildId}:`, error);
                    });
                }
                return;
            }
            if (track && dispatcher.shouldAutoplay) {
                const suggestions = await this.client.queue.resolveAutoplayBatch(dispatcher, track, 2);
                if (dispatcher.current || dispatcher.isDestroying)
                    return;
                if (dispatcher.shouldAutoplay && dispatcher.queue.length === 0 && suggestions.length > 0) {
                    for (const s of suggestions) {
                        dispatcher.queue.push(dispatcher.buildTrack(s, this.client.user, true));
                    }
                }
                if (dispatcher.queue.length > 0) {
                    await dispatcher.play();
                    this.client.utils.updateStatus(this.client);
                    return;
                }
            }
            if (!dispatcher.current && dispatcher.queue.length === 0) {
                this.client.shoukaku.emit("queueEnd", _player, track, dispatcher);
                dispatcher.current = null;
            }
            this.client.utils.updateStatus(this.client);
        }
        catch (error) {
            this.client.logger.error("TrackEnd Error:", error);
        }
    }
}
