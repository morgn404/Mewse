import { voiceError } from "../../utils/PlayerPermissions.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ContainerBuilder, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
export default class History extends Command {
    constructor(client) {
        super(client, {
            name: "history",
            description: "View and play songs from your music history",
            category: "music",
            cooldown: 3,
            player: { voice: true, dj: false },
            permissions: { client: ["SendMessages", "ViewChannel", "EmbedLinks"], user: [] },
            options: []
        });
    }
    async run(_client, ctx) {
        if (!ctx.guild || !ctx.channel)
            return;
        const userHistory = await this.client.db.getUserHistory(ctx.author.id);
        if (!userHistory.length) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent("You haven't played any songs yet. Start playing music to build your history!"));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const selectedIndices = new Set();
        const { container } = this.buildHistoryInterface(userHistory, 0, selectedIndices);
        const historyMessage = await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        if (historyMessage) {
            await this.handleHistoryInteraction(userHistory, ctx, historyMessage, selectedIndices);
        }
    }
    buildHistoryInterface(history, currentPage, selectedIndices) {
        const itemsPerPage = 10;
        const totalPages = Math.ceil(history.length / itemsPerPage);
        const { options, list } = TrackUtils.generatePageData(history, currentPage, selectedIndices, itemsPerPage);
        const statusText = TrackUtils.generateStatusText(selectedIndices, currentPage + 1, totalPages, itemsPerPage);
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId("historySelect")
            .setPlaceholder("Select songs from this page")
            .setMinValues(0)
            .setMaxValues(Math.min(options.length, 25))
            .addOptions(options.length ? options : [
            new StringSelectMenuOptionBuilder()
                .setLabel("No songs")
                .setValue("none")
                .setDescription("No songs on this page")
        ]);
        const buttonRow = new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId("addHistoryButton")
            .setLabel("Add to Queue")
            .setStyle(ButtonStyle.Success)
            .setDisabled(selectedIndices.size === 0), new ButtonBuilder()
            .setCustomId("clearHistoryButton")
            .setLabel("Clear History")
            .setStyle(ButtonStyle.Danger));
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`### Your Music History | Total: ${history.length}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(list || "No songs on this page."))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(statusText))
            .addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu))
            .addActionRowComponents(buttonRow)
            .addActionRowComponents(getPaginationButtons(currentPage + 1, totalPages, "historyPage", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT));
        return { container };
    }
    async handleHistoryInteraction(history, ctx, historyMessage, selectedIndices) {
        let currentPage = 0;
        const itemsPerPage = 10;
        const collector = historyMessage.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "This interaction is not for you.", flags: MessageFlags.Ephemeral }).catch(() => null);
                return;
            }
            if (!interaction.isButton() && !interaction.isStringSelectMenu())
                return;
            const error = voiceError(this.client, interaction.guild, interaction.member);
            if (error)
                return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
            await interaction.deferUpdate();
            if (interaction.customId === "clearHistoryButton") {
                await this.client.db.clearUserHistory(ctx.author.id);
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.green)
                    .addTextDisplayComponents(text => text.setContent("Your music history has been successfully cleared."));
                await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                collector.stop();
            }
            else if (interaction.customId.startsWith("historyPage_")) {
                const pageNum = Number.parseInt(interaction.customId.split("_")[1] ?? "0", 10);
                const totalPages = Math.ceil(history.length / itemsPerPage);
                if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
                    currentPage = pageNum - 1;
                    const { container } = this.buildHistoryInterface(history, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "historySelect") {
                if (interaction.isStringSelectMenu() && !interaction.values.includes("none")) {
                    const newSelectionsOnPage = new Set(interaction.values.map((v) => Number.parseInt(v, 10)));
                    const startIndex = currentPage * itemsPerPage;
                    const endIndex = startIndex + itemsPerPage;
                    for (let i = startIndex; i < endIndex && i < history.length; i++) {
                        if (newSelectionsOnPage.has(i))
                            selectedIndices.add(i);
                        else
                            selectedIndices.delete(i);
                    }
                    const { container } = this.buildHistoryInterface(history, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "addHistoryButton") {
                if (selectedIndices.size === 0)
                    return;
                await this.handleHistorySelection(Array.from(selectedIndices), history, ctx, interaction, collector);
            }
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && historyMessage.editable) {
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Selection timeout. Please rerun the command."));
                await historyMessage.edit({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch(() => null);
            }
        });
    }
    async handleHistorySelection(selectedIndices, history, ctx, interaction, collector) {
        if (!ctx.guild || !ctx.channel || !ctx.member)
            return;
        const player = this.client.queue.get(ctx.guild.id);
        const validation = QueueValidator.validate(ctx, player, selectedIndices.length);
        if (!validation.isValid) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent(validation.error));
            await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
            collector.stop();
            return;
        }
        const vc = ctx.member.voice.channel;
        if (!vc)
            return;
        const dispatcher = player ?? await this.client.queue.create(ctx.guild, vc, ctx.channel);
        if (!dispatcher)
            return;
        dispatcher.updateChannelId(ctx.channel.id);
        const tracksToAdd = selectedIndices
            .map(index => history[index])
            .filter((item) => Boolean(item))
            .map(item => {
            const trackData = TrackUtils.deserialize(item.track);
            return trackData?.info ? dispatcher.buildTrack(trackData, ctx.author) : null;
        })
            .filter((t) => t !== null);
        dispatcher.addUserTracks(tracksToAdd);
        if (!(await dispatcher.resolveCurrentTrack()))
            await dispatcher.play();
        const totalAdded = tracksToAdd.length;
        const songTitles = tracksToAdd.map(t => TrackUtils.sanitizeText(t.info.title, 80));
        const description = totalAdded <= 3
            ? `Added ${songTitles.join(", ")} from your history to the queue.`
            : `Added ${songTitles.slice(0, 3).join(", ")} and **${totalAdded - 3} more** from your history to the queue.`;
        const successContainer = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(description));
        await interaction.editReply({ components: [successContainer], flags: MessageFlags.IsComponentsV2 });
        collector.stop();
    }
}
