import { ContainerBuilder, Events, MessageFlags } from "discord.js";
import { Event } from "../../structures/index.js";
export default class GuildJoin extends Event {
    constructor(client, file) {
        super(client, file, { name: Events.GuildCreate });
    }
    async getOwnerTag(guild) {
        try {
            const user = this.client.users.cache.get(guild.ownerId) ?? await this.client.users.fetch(guild.ownerId);
            return user.tag;
        }
        catch {
            return "Unknown";
        }
    }
    async run(guild) {
        if (!guild?.id)
            return;
        const readyAt = this.client.readyAt?.getTime() ?? 0;
        if (!guild.joinedTimestamp || guild.joinedTimestamp < readyAt)
            return;
        const channelID = this.client.config.joinLeaveChannelID;
        if (!channelID || !this.client.user)
            return;
        try {
            let totalServers = this.client.guilds.cache.size;
            if (this.client.shard) {
                const counts = await this.client.shard.fetchClientValues("guilds.cache.size").catch(() => []);
                totalServers = counts.reduce((acc, count) => acc + count, 0);
            }
            const ownerTag = await this.getOwnerTag(guild);
            const joinedAt = Math.floor((guild.joinedTimestamp || Date.now()) / 1000);
            const createdAt = Math.floor((guild.createdTimestamp || Date.now()) / 1000);
            const icon = guild.iconURL({ extension: "png", size: 1024 }) ?? this.client.user.displayAvatarURL({ extension: "png", size: 1024 });
            const snapshot = `- **Owner:** \`${ownerTag}\` | \`${guild.ownerId}\`\n` +
                `- **Members:** \`${guild.memberCount}\`\n` +
                `- **Locale:** \`${guild.preferredLocale ?? "Unknown"}\`\n` +
                `- **Server Created:** <t:${createdAt}:R>\n` +
                `- **Joined:** <t:${joinedAt}:F>\n` +
                `- **Total Servers:** **${totalServers}**`;
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.green)
                .addTextDisplayComponents((t) => t.setContent(`### Joined: ${guild.name ?? guild.id}`))
                .addSeparatorComponents((s) => s)
                .addSectionComponents((section) => section
                .addTextDisplayComponents((t) => t.setContent(snapshot))
                .setThumbnailAccessory((th) => th.setURL(icon)));
            const channel = this.client.channels.cache.get(channelID) ?? await this.client.channels.fetch(channelID).catch(() => null);
            if (channel?.isTextBased() && !channel.isDMBased()) {
                await channel.send({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        }
        catch (error) {
            this.client.logger.error("Failed to send GuildJoin message", error);
        }
    }
}
