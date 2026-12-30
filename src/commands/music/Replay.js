import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class Replay extends Command {
    constructor(client) {
        super(client, {
            name: "replay",
            description: "Restarts the current song from the beginning",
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
        if (!player || !activeTrack) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("There is no track currently playing."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (activeTrack.info.isStream || activeTrack.info.isSeekable === false) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("This track can't be restarted."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        await player.seek(0);
        const title = TrackUtils.sanitizeText(activeTrack.info.title, 60);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Restarted **${title}** from the beginning.`));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
