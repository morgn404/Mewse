import { Command } from "../../structures/index.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, } from "discord.js";
import { MetadataClient } from "../../utils/MetadataClient.js";
import { Utils } from "../../utils/Utils.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class Grab extends Command {
    constructor(client) {
        super(client, {
            name: "grab",
            description: "Sends the currently playing song to your direct messages",
            category: "music",
            cooldown: 5,
            player: {
                voice: false,
                dj: false,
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
        await ctx.interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const player = client.queue.get(ctx.guild.id);
        const track = player ? await player.resolveCurrentTrack() : null;
        if (!player || !track) {
            return await ctx.sendMessage({
                content: "No song is currently playing.",
                flags: MessageFlags.Ephemeral,
            });
        }
        const { title, author, length, uri, isStream } = track.info;
        const data = await MetadataClient.fetch(track, client).catch(() => null);
        const artwork = data?.thumb ?? track.info.artworkUrl ?? null;
        const duration = isStream ? "LIVE 🔴" : Utils.formatTime(length);
        const embed = new EmbedBuilder()
            .setColor(client.color.main)
            .setTitle(TrackUtils.sanitizeText(title, 97))
            .setDescription([
            `**Author** : ${TrackUtils.sanitizeText(author, 47)}`,
            `**Duration** : ${duration}`,
            `**Grabbed from** : ${ctx.guild.name}`,
        ].join("\n"))
            .setFooter({ text: "Grabbed with Mewse" });
        if (artwork)
            embed.setThumbnail(artwork);
        const components = [];
        const hasLink = typeof uri === "string" && uri.startsWith("http");
        if (hasLink) {
            components.push(new ActionRowBuilder().addComponents(new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setLabel("Open Track")
                .setURL(uri)));
        }
        const dmPayload = { embeds: [embed], components };
        try {
            await ctx.author.send(dmPayload);
            return await ctx.sendMessage({
                content: "📬 Sent the current song to your DMs.",
                flags: MessageFlags.Ephemeral,
            });
        }
        catch {
            // DMs are closed / blocked — fall back to an ephemeral reply in-channel.
            return await ctx.sendMessage({
                content: "I couldn't DM you (your DMs may be closed), so here's the song:",
                embeds: [embed],
                components,
                flags: MessageFlags.Ephemeral,
            });
        }
    }
}
