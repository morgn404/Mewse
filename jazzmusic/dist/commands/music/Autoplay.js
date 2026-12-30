import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Autoplay extends Command {
    constructor(client) {
        super(client, {
            name: "autoplay",
            description: "Toggle automatic music playback when the queue ends",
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
                .addTextDisplayComponents(text => text.setContent("No active music session found."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (player.channelId !== ctx.channel.id) {
            player.updateChannelId(ctx.channel.id);
        }
        if (player.autoplay) {
            player.disableAutoplay();
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("Autoplay has been disabled."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        else {
            player.enableAutoplay();
            const container = new ContainerBuilder()
                .setAccentColor(client.color.green)
                .addTextDisplayComponents(text => text.setContent("Autoplay has been enabled."));
            const sent = await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            const referenceTrack = player.current || player.previous || player.sessionHistory[player.sessionHistory.length - 1] || player.history[0];
            if (referenceTrack) {
                try {
                    await player.maintainAutoplayBuffer();
                    await new Promise(resolve => setTimeout(resolve, 1500));
                    const addedCount = player.queue.filter(s => s.isAutoplay).length;
                    if (addedCount > 0) {
                        const updateContainer = new ContainerBuilder()
                            .setAccentColor(client.color.green)
                            .addTextDisplayComponents(text => text.setContent(`Autoplay enabled! Added ${addedCount} smart recommendation${addedCount > 1 ? 's' : ''} to queue.`));
                        if (sent && typeof sent.edit === 'function') {
                            await sent.edit({ components: [updateContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => { });
                        }
                    }
                    if (!(await player.resolveCurrentTrack()) && player.queue.length > 0) {
                        await player.play();
                    }
                }
                catch (error) {
                    client.logger.error('Autoplay Recommendation Error:', error);
                    const errorContainer = new ContainerBuilder()
                        .setAccentColor(client.color.yellow)
                        .addTextDisplayComponents(text => text.setContent("Autoplay enabled, but failed to fetch recommendations immediately."));
                    if (sent && typeof sent.edit === 'function') {
                        await sent.edit({ components: [errorContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => { });
                    }
                }
            }
            else {
                const noRefContainer = new ContainerBuilder()
                    .setAccentColor(client.color.yellow)
                    .addTextDisplayComponents(text => text.setContent("Autoplay enabled! Recommendations will generate once a song starts playing."));
                if (sent && typeof sent.edit === 'function') {
                    await sent.edit({ components: [noRefContainer], flags: MessageFlags.IsComponentsV2 }).catch(() => { });
                }
            }
            return sent;
        }
    }
}
