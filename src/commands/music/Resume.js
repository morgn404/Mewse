import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Resume extends Command {
    constructor(client) {
        super(client, {
            name: "resume",
            description: "Resumes playback of the paused song",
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
                .addTextDisplayComponents(text => text.setContent("No player found."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (!player.paused) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("The player is not paused."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        await player.pause(ctx.channel.id);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent("Resumed the player."));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
