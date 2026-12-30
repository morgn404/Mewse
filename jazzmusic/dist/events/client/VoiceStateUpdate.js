import { ChannelType } from "discord.js";
import { Event } from "../../structures/index.js";
export default class VoiceStateUpdate extends Event {
    static DISCONNECT_DELAY = 30_000;
    static SETTINGS_TTL = 15_000;
    static SETTINGS_CACHE_SOFT_LIMIT = 5_000;
    settingsCache = new Map();
    constructor(client, file) {
        super(client, file, { name: "voiceStateUpdate" });
    }
    clearCache(guildId) {
        this.settingsCache.delete(guildId);
    }
    async run(oldState, newState) {
        const guildId = newState.guild.id;
        const botId = this.client.user?.id;
        if (!guildId || !botId)
            return;
        const player = this.client.queue.get(guildId);
        if (!player)
            return;
        try {
            if (newState.member?.id === botId) {
                if (!newState.channelId) {
                    player.clearIdleDisconnectTimer();
                    return void await player.destroy();
                }
                if (oldState.channelId !== newState.channelId) {
                    player.updateVoiceChannelId(newState.channelId);
                    if (newState.channel?.type === ChannelType.GuildStageVoice) {
                        await newState.member?.voice.setSuppressed(false).catch(() => { });
                    }
                    const stay = await this.client.db.get_247(guildId).catch(() => null);
                    if (stay && !Array.isArray(stay) && stay.voiceId !== newState.channelId) {
                        await this.client.db.set_247(guildId, stay.textId, newState.channelId).catch(() => { });
                        this.clearCache(guildId);
                    }
                }
            }
            const botChannelId = newState.guild.voiceStates.cache.get(botId)?.channelId ?? player.voiceChannelId;
            if (!botChannelId)
                return;
            if (oldState.channelId !== botChannelId && newState.channelId !== botChannelId && newState.member?.id !== botId)
                return;
            let channel = newState.guild.channels.cache.get(botChannelId);
            if (!channel) {
                try {
                    channel = (await newState.guild.channels.fetch(botChannelId));
                }
                catch {
                    return;
                }
            }
            if (channel && channel.isVoiceBased()) {
                await this.evaluateChannelState(channel, player, guildId);
            }
        }
        catch (error) {
            this.client.logger.error(`VoiceStateUpdate Error [${guildId}]:`, error);
        }
    }
    async evaluateChannelState(channel, player, guildId) {
        const humans = channel.members.filter(m => !m.user.bot).size;
        const { is247 } = await this.getCachedSettings(guildId);
        if (is247) {
            player.setAutoplaySuppressed(false);
            player.clearIdleDisconnectTimer();
            return;
        }
        player.setAutoplaySuppressed(humans === 0);
        if (humans === 0) {
            // Nobody left in the channel — schedule a disconnect regardless of
            // whether the bot is idle, paused, or actively playing, so it does
            // not keep streaming to an empty channel.
            player.scheduleIdleDisconnect(VoiceStateUpdate.DISCONNECT_DELAY);
            return;
        }
        player.clearIdleDisconnectTimer();
    }
    async getCachedSettings(guildId) {
        const now = Date.now();
        this.pruneSettingsCache(now);
        const cached = this.settingsCache.get(guildId);
        if (cached && (now - cached.at < VoiceStateUpdate.SETTINGS_TTL))
            return cached;
        try {
            const is247Data = await this.client.db.get_247(guildId).catch(() => null);
            const is247 = Array.isArray(is247Data) ? is247Data.length > 0 : Boolean(is247Data?.voiceId);
            const settings = { is247, at: now };
            this.settingsCache.set(guildId, settings);
            return settings;
        }
        catch {
            return { is247: false };
        }
    }
    pruneSettingsCache(now) {
        if (this.settingsCache.size <= VoiceStateUpdate.SETTINGS_CACHE_SOFT_LIMIT)
            return;
        const cutoff = now - VoiceStateUpdate.SETTINGS_TTL;
        for (const [guildId, data] of this.settingsCache) {
            if (data.at < cutoff)
                this.settingsCache.delete(guildId);
        }
    }
    onDestroy() {
        this.settingsCache.clear();
    }
}
