import { ComponentType, MessageFlags, PermissionsBitField, ChannelType } from "discord.js";
import { handlePlayerInteraction, getButtons } from "../../utils/ButtonHelpers.js";
import { Event } from "../../structures/index.js";
import { MetadataClient } from "../../utils/MetadataClient.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class TrackStart extends Event {
    constructor(client, file) {
        super(client, file, { name: "trackStart" });
    }
    async run(player, track, dispatcher) {
        if (!track?.info || !player || dispatcher.isDestroying)
            return;
        const channel = this.client.channels.cache.get(dispatcher.channelId);
        if (!channel ||
            !channel.isTextBased() ||
            channel.isDMBased())
            return;
        const me = channel.guild.members.me;
        if (!me)
            return;
        const permissions = channel.permissionsFor(me);
        if (!permissions || !permissions.has(PermissionsBitField.Flags.ViewChannel))
            return;
        const required = [
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
        ];
        if (channel.isThread()) {
            required.push(PermissionsBitField.Flags.SendMessagesInThreads);
        }
        if (!permissions.has(required))
            return;
        this.client.utils.updateStatus(this.client);
        await dispatcher.clearMessages();
        try {
            if (dispatcher.current !== track || dispatcher.isDestroying)
                return;
            const nowPlaying = track;
            const { isStream, length, requester } = nowPlaying.info;
            const [isLiked, data] = await Promise.all([
                requester?.id ? this.client.db.isTrackLiked(requester.id, nowPlaying).catch(() => false) : false,
                MetadataClient.fetch(nowPlaying, this.client),
            ]);
            if (dispatcher.current !== track || dispatcher.isDestroying)
                return;
            dispatcher.setCurrentMetadata(data);
            const cleanTitle = nowPlaying.info.title?.length > 50
                ? nowPlaying.info.title.substring(0, 47) + "..."
                : nowPlaying.info.title ?? "Unknown";
            const files = TrackUtils.playerFiles(channel);
            const message = await channel.send({
                content: `✅ **Started playing** \`${cleanTitle}\`\n\n${nowPlaying.fallbackFrom
                    ? `${nowPlaying.fallbackFrom} was unavailable, so Mewse switched to a SoundCloud match.`
                    : "Want another version? Try /search."}`,
                embeds: [TrackUtils.buildEmbed(this.client, dispatcher, nowPlaying, data, false, files.length > 0)],
                components: getButtons(dispatcher, isStream, isLiked).map(r => r.toJSON()),
                files,
                flags: MessageFlags.SuppressNotifications,
            }).catch(() => null);
            if (!message)
                return;
            if (dispatcher.current !== track || dispatcher.isDestroying) {
                await message.delete().catch(() => {});
                return;
            }
            dispatcher.addMessage(message);
            const collector = message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: isStream ? 120000 : Math.min(length + 60000, 900000),
            });
            dispatcher.collector = collector;
            collector.on("collect", i => handlePlayerInteraction(i, dispatcher, this.client));
            collector.on("end", () => {
                if (dispatcher.current?.encoded !== nowPlaying.encoded) {
                    if (message.deletable)
                        message.delete().catch(() => { });
                    dispatcher.removeMessageById(message.id);
                }
                collector.removeAllListeners();
                if (dispatcher.collector === collector)
                    dispatcher.collector = null;
            });
        }
        catch (error) {
            this.client.logger.debug(`TrackStart failed for ${dispatcher.guildId}: ${error.message}`);
        }
    }
}
