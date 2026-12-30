import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class Queue extends Command {
    constructor(client) {
        super(client, {
            name: "queue",
            description: "Displays the current music queue with upcoming songs",
            category: "music",
            cooldown: 3,
            player: { voice: true, dj: false },
            permissions: { client: ["SendMessages", "ViewChannel", "EmbedLinks"], user: [] },
            options: []
        });
    }
    async run(client, ctx) {
        if (!ctx.guild)
            return;
        const player = client.queue.get(ctx.guild.id);
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player || (!activeTrack && !player.queue.length)) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("No music is currently playing or in the queue."));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const tracksPerPage = 10;
        const totalPages = Math.max(1, Math.ceil(player.queue.length / tracksPerPage));
        let currentPage = 1;
        const { container } = this.buildQueueInterface(player, currentPage, totalPages, ctx.guild.name);
        const message = await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        if (!message || totalPages <= 1)
            return;
        const collector = message.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "This interaction is not for you.", flags: MessageFlags.Ephemeral }).catch(() => { });
                return;
            }
            if (!interaction.customId.startsWith("queuePage_"))
                return;
            await interaction.deferUpdate();
            const newPage = Number.parseInt(interaction.customId.split("_")[1] ?? "", 10);
            if (!isNaN(newPage) && newPage >= 1 && newPage <= totalPages) {
                currentPage = newPage;
                const { container } = this.buildQueueInterface(player, currentPage, totalPages, ctx.guild.name);
                await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && message.editable) {
                const { container } = this.buildQueueInterface(player, currentPage, totalPages, ctx.guild.name, true);
                await message.edit({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        });
    }
    buildQueueInterface(player, currentPage, totalPages, guildName, disabled = false) {
        const tracksPerPage = 10;
        const startIndex = (currentPage - 1) * tracksPerPage;
        const displayTracks = player.queue.slice(startIndex, startIndex + tracksPerPage);
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`### Queue for ${guildName}`))
            .addSeparatorComponents(sep => sep);
        if (player.current) {
            const nowPlaying = TrackUtils.formatTrack(player.current.info, null);
            container.addTextDisplayComponents(text => text.setContent(`**Now Playing:**\n${nowPlaying}`));
        }
        if (displayTracks.length > 0) {
            container.addSeparatorComponents(sep => sep);
            const upNextList = displayTracks.map((track, index) => TrackUtils.formatTrack(track.info, startIndex + index + 1)).join("\n\n");
            container.addTextDisplayComponents(text => text.setContent(`**Up Next:**\n\n${upNextList}`));
        }
        else if (!player.current) {
            container.addTextDisplayComponents(text => text.setContent("The queue is currently empty."));
        }
        const totalTracks = player.queue.length + (player.current ? 1 : 0);
        container
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(`-# Page: **${currentPage}/${totalPages}** | Total Tracks: **${totalTracks}**`));
        if (totalPages > 1) {
            container.addActionRowComponents(getPaginationButtons(currentPage, totalPages, "queuePage", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT, disabled));
        }
        return { container };
    }
}
