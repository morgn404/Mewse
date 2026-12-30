import { ComponentType, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
import { MetadataClient } from "../../utils/MetadataClient.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { getButtons, handlePlayerInteraction } from "../../utils/ButtonHelpers.js";
export default class Nowplaying extends Command {
    constructor(client) {
        super(client, {
            name: "nowplaying",
            description: "Shows the currently playing song and controls",
            category: "music",
            cooldown: 3,
            player: { voice: false, dj: false },
            permissions: { client: ["SendMessages", "ViewChannel", "EmbedLinks"], user: [] },
            options: [],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.channel)
            return;
        const player = client.queue.get(ctx.guild.id);
        const track = player ? await player.resolveCurrentTrack() : null;
        if (!player || !track) {
            await ctx.sendMessage({
                content: "No song is currently playing.",
                flags: MessageFlags.Ephemeral
            });
            return;
        }
        await ctx.interaction.deferReply();
        try {
            let isLiked = false;
            try {
                isLiked = await client.db.isTrackLiked(ctx.author.id, track);
            }
            catch (dbError) {
                client.logger.error("NowPlaying DB Check Error:", dbError);
            }
            const data = await MetadataClient.fetch(track, client);
            const files = TrackUtils.playerFiles(ctx.channel);
            const embed = TrackUtils.buildEmbed(client, player, track, data, true, files.length > 0);
            const components = getButtons(player, track.info.isStream, isLiked).map(r => r.toJSON());
            const msg = await ctx.sendMessage({
                embeds: [embed],
                components: components,
                files
            });
            if (msg) {
                player.addMessage(msg);
                const timeLeft = track.info.isStream
                    ? 120000
                    : (track.info.length - (player.player.position || 0));
                const collectorTime = Math.max(60000, Math.min(timeLeft + 60000, 900000));
                const collector = msg.createMessageComponentCollector({
                    componentType: ComponentType.Button,
                    time: collectorTime
                });
                collector.on("collect", async (i) => {
                    await handlePlayerInteraction(i, player, client);
                });
                collector.on("end", () => {
                    const stillCurrent = player.current?.encoded === track.encoded;
                    if (!stillCurrent) {
                        if (msg.deletable) {
                            msg.delete().catch(() => { });
                        }
                        player.removeMessageById(msg.id);
                    }
                });
            }
        }
        catch (error) {
            client.logger.error("NowPlaying Command Critical Error:", error);
            await ctx.sendMessage({
                content: "Unable to load the player interface due to an internal error.",
                flags: MessageFlags.Ephemeral
            });
        }
    }
}
