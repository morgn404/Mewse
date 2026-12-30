import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class PlayPrevious extends Command {
    constructor(client) {
        super(client, {
            name: "playprevious",
            description: "Plays the previous track from your history",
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
        if (!ctx.guild || !ctx.channel)
            return;
        const player = client.queue.get(ctx.guild.id);
        if (!player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("No music player is active."));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        if (player.sessionHistory.length < 2) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("There are no previous songs in the history."));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const success = await player.previousTrack(ctx.channel.id);
        const container = new ContainerBuilder()
            .setAccentColor(success ? client.color.green : client.color.red)
            .addTextDisplayComponents(text => text.setContent(success
            ? "Successfully switched to the previous song."
            : "Unable to play the previous track (No history found)."));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
