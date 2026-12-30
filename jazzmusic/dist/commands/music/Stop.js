import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Stop extends Command {
    constructor(client) {
        super(client, {
            name: "stop",
            description: "Stops music playback and clears the entire queue",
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
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("No active music session found in this server."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (!activeTrack && player.queue.length === 0) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.yellow)
                .addTextDisplayComponents(text => text.setContent("The music is already stopped."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        await player.stop();
        await player.clearMessages();
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent("Stopped the music and cleared the queue."));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
