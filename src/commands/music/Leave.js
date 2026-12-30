import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Leave extends Command {
    constructor(client) {
        super(client, {
            name: "leave",
            description: "Disconnect the app from the voice channel",
            category: "music",
            cooldown: 3,
            player: {
                voice: true,
                dj: true,
            },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild)
            return;
        const player = client.queue.get(ctx.guild.id);
        if (!player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("I'm not in a voice channel."));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const channelId = player.voiceChannelId || client.shoukaku.connections.get(ctx.guild.id)?.channelId;
        await player.destroy();
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent(channelId ? `Successfully disconnected from <#${channelId}>.` : "Successfully disconnected."));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
