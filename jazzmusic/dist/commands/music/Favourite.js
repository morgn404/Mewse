import { voiceError } from "../../utils/PlayerPermissions.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ContainerBuilder, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
export default class Favourite extends Command {
    constructor(client) {
        super(client, {
            name: "favourite",
            description: "Browse and play songs from your favorites list",
            category: "music",
            cooldown: 3,
            player: { voice: true, dj: false },
            permissions: { client: ["SendMessages", "ViewChannel", "EmbedLinks"], user: [] },
            options: []
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.channel)
            return;
        const userFavourites = await client.db.getUserLikedSongs(ctx.author.id);
        if (!userFavourites.length) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("You haven't liked any songs yet. Use the heart reaction on now playing messages to add favourites!"));
            return await ctx.sendMessage({
                components: [container],
                flags: MessageFlags.IsComponentsV2
            });
        }
        const selectedIndices = new Set();
        const { container } = this.buildFavouritesInterface(userFavourites, 0, selectedIndices);
        const favouritesMessage = await ctx.sendMessage({
            components: [container],
            flags: MessageFlags.IsComponentsV2
        });
        if (favouritesMessage) {
            await this.handleFavouritesInteraction(userFavourites, ctx, favouritesMessage, selectedIndices);
        }
    }
    buildFavouritesInterface(favourites, currentPage, selectedIndices) {
        const itemsPerPage = 10;
        const totalPages = Math.ceil(favourites.length / itemsPerPage);
        const { options, list } = TrackUtils.generatePageData(favourites, currentPage, selectedIndices, itemsPerPage);
        const statusText = TrackUtils.generateStatusText(selectedIndices, currentPage + 1, totalPages, itemsPerPage);
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId("favouritesSelect")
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
            .setCustomId("addFavouritesButton")
            .setLabel("Add to Queue")
            .setStyle(ButtonStyle.Success)
            .setDisabled(selectedIndices.size === 0), new ButtonBuilder()
            .setCustomId("playAllLikedButton")
            .setLabel("Play All")
            .setStyle(ButtonStyle.Primary), new ButtonBuilder()
            .setCustomId("clearFavouritesButton")
            .setLabel("Clear All")
            .setStyle(ButtonStyle.Danger));
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`### Your Favourite Songs | Total: ${favourites.length}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(list || "No songs on this page."))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(statusText))
            .addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu))
            .addActionRowComponents(buttonRow)
            .addActionRowComponents(getPaginationButtons(currentPage + 1, totalPages, "favouritesPage", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT));
        return { container };
    }
    async handleFavouritesInteraction(favourites, ctx, favouritesMessage, selectedIndices) {
        let currentPage = 0;
        const itemsPerPage = 10;
        const collector = favouritesMessage.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({
                    content: "This command interaction is not for you.",
                    flags: MessageFlags.Ephemeral
                }).catch(() => { });
                return;
            }
            if (!interaction.isButton() && !interaction.isStringSelectMenu())
                return;
            const error = voiceError(this.client, interaction.guild, interaction.member);
            if (error)
                return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
            await interaction.deferUpdate();
            if (interaction.customId === "clearFavouritesButton") {
                await this.client.db.clearUserLikedSongs(ctx.author.id);
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.green)
                    .addTextDisplayComponents(text => text.setContent("Your favourite songs have been successfully cleared."));
                await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                collector.stop();
            }
            else if (interaction.customId === "playAllLikedButton") {
                await this.handlePlayAllLiked(favourites, ctx, interaction);
                collector.stop();
            }
            else if (interaction.customId.startsWith("favouritesPage_")) {
                const pageNum = Number.parseInt(interaction.customId.split("_")[1] ?? "0", 10);
                const totalPages = Math.ceil(favourites.length / itemsPerPage);
                if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
                    currentPage = pageNum - 1;
                    const { container } = this.buildFavouritesInterface(favourites, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "favouritesSelect") {
                if (interaction.isStringSelectMenu() && !interaction.values.includes("none")) {
                    const newSelectionsOnPage = new Set(interaction.values.map((v) => Number.parseInt(v, 10)));
                    const startIndex = currentPage * itemsPerPage;
                    const endIndex = startIndex + itemsPerPage;
                    for (let i = startIndex; i < endIndex && i < favourites.length; i++) {
                        if (newSelectionsOnPage.has(i))
                            selectedIndices.add(i);
                        else
                            selectedIndices.delete(i);
                    }
                    const { container } = this.buildFavouritesInterface(favourites, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "addFavouritesButton") {
                if (selectedIndices.size === 0)
                    return;
                await this.handleFavouritesSelection(Array.from(selectedIndices), favourites, ctx, interaction, collector);
            }
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && favouritesMessage.editable) {
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Selection timeout. Please rerun the command."));
                await favouritesMessage.edit({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        });
    }
    async handlePlayAllLiked(favourites, ctx, interaction) {
        if (!ctx.guild || !ctx.channel || !ctx.member)
            return;
        const tracksToAdd = favourites
            .filter(Boolean)
            .map(item => TrackUtils.deserialize(item.track))
            .filter((t) => Boolean(t?.info));
        const player = this.client.queue.get(ctx.guild.id);
        const validation = QueueValidator.validate(ctx, player, tracksToAdd.length);
        if (!validation.isValid) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent(validation.error));
            await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const vc = ctx.member.voice?.channel;
        if (!vc)
            return;
        const dispatcher = player ?? await this.client.queue.create(ctx.guild, vc, ctx.channel);
        if (!dispatcher)
            return;
        dispatcher.updateChannelId(ctx.channel.id);
        const builtTracks = tracksToAdd.map(t => dispatcher.buildTrack(t, ctx.author));
        dispatcher.addUserTracks(builtTracks);
        if (!(await dispatcher.resolveCurrentTrack()))
            await dispatcher.play();
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Playing all **${builtTracks.length}** favourite songs from your collection.`));
        await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    async handleFavouritesSelection(selectedIndices, favourites, ctx, interaction, collector) {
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
        const vc = ctx.member.voice?.channel;
        if (!vc)
            return;
        const dispatcher = player ?? await this.client.queue.create(ctx.guild, vc, ctx.channel);
        if (!dispatcher)
            return;
        dispatcher.updateChannelId(ctx.channel.id);
        const tracksToAdd = selectedIndices
            .map(index => favourites[index])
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
            ? `Added ${songTitles.join(", ")} from your favourites to the queue.`
            : `Added ${songTitles.slice(0, 3).join(", ")} and **${totalAdded - 3} more** from your favourites to the queue.`;
        const successContainer = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(description));
        await interaction.editReply({ components: [successContainer], flags: MessageFlags.IsComponentsV2 });
        collector.stop();
    }
}
