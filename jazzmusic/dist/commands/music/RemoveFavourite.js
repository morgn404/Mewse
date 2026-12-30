import { Command } from "../../structures/index.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, MessageFlags, ContainerBuilder } from "discord.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class RemoveFavourite extends Command {
    constructor(client) {
        super(client, {
            name: "removefavourite",
            description: "Removes a song from your liked songs collection",
            category: "music",
            cooldown: 3,
            player: { voice: false, dj: false },
            permissions: { client: ["SendMessages", "ReadMessageHistory", "ViewChannel", "EmbedLinks"], user: [] },
            options: []
        });
    }
    async run(client, ctx) {
        const likedSongs = await client.db.getUserLikedSongs(ctx.author.id);
        if (!likedSongs?.length) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("You don't have any liked songs to remove."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const selectedIndices = new Set();
        const { container } = this.buildRemoveInterface(likedSongs, 0, selectedIndices);
        const message = await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        if (message) {
            await this.handleRemoveInteraction(likedSongs, ctx, message, selectedIndices);
        }
    }
    buildRemoveInterface(likedSongs, currentPage, selectedIndices) {
        const itemsPerPage = 10;
        const totalPages = Math.ceil(likedSongs.length / itemsPerPage);
        const { options, list } = TrackUtils.generatePageData(likedSongs, currentPage, selectedIndices, itemsPerPage);
        const statusText = TrackUtils.generateStatusText(selectedIndices, currentPage + 1, totalPages, itemsPerPage);
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId("removeSelect")
            .setPlaceholder("Select songs from this page to remove")
            .setMinValues(0)
            .setMaxValues(Math.min(options.length, 25))
            .addOptions(options.length ? options : [
            new StringSelectMenuOptionBuilder()
                .setLabel("No songs")
                .setValue("none")
                .setDescription("No songs on this page")
        ]);
        const buttonRow = new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId("removeSelectedButton")
            .setLabel("Remove Selected")
            .setStyle(ButtonStyle.Success)
            .setDisabled(selectedIndices.size === 0), new ButtonBuilder()
            .setCustomId("clearAllButton")
            .setLabel("Clear All Favourites")
            .setStyle(ButtonStyle.Danger));
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`### Remove from Liked Songs | Total: ${likedSongs.length}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(list || "No songs on this page."))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(statusText))
            .addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu))
            .addActionRowComponents(buttonRow)
            .addActionRowComponents(getPaginationButtons(currentPage + 1, totalPages, "removePage", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT));
        return { container };
    }
    async handleRemoveInteraction(likedSongs, ctx, message, selectedIndices) {
        let currentPage = 0;
        const itemsPerPage = 10;
        const collector = message.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "This command interaction is not for you.", flags: MessageFlags.Ephemeral }).catch(() => { });
                return;
            }
            if (!interaction.isButton() && !interaction.isStringSelectMenu())
                return;
            await interaction.deferUpdate();
            if (interaction.customId.startsWith("removePage_")) {
                const pageNum = Number.parseInt(interaction.customId.split("_")[1] ?? "0", 10);
                const totalPages = Math.ceil(likedSongs.length / itemsPerPage);
                if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
                    currentPage = pageNum - 1;
                    const { container } = this.buildRemoveInterface(likedSongs, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "removeSelect") {
                if (interaction.isStringSelectMenu() && !interaction.values.includes("none")) {
                    const newSelectionsOnPage = new Set(interaction.values.map((v) => Number.parseInt(v, 10)));
                    const startIndex = currentPage * itemsPerPage;
                    const endIndex = startIndex + itemsPerPage;
                    for (let i = startIndex; i < endIndex && i < likedSongs.length; i++) {
                        if (newSelectionsOnPage.has(i))
                            selectedIndices.add(i);
                        else
                            selectedIndices.delete(i);
                    }
                    const { container } = this.buildRemoveInterface(likedSongs, currentPage, selectedIndices);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "removeSelectedButton") {
                if (selectedIndices.size === 0)
                    return;
                await this.handleSongRemoval(Array.from(selectedIndices), likedSongs, ctx, interaction);
                collector.stop();
            }
            else if (interaction.customId === "clearAllButton") {
                await this.client.db.clearUserLikedSongs(ctx.author.id);
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.green)
                    .addTextDisplayComponents(text => text.setContent("Your liked songs collection has been successfully cleared."));
                await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                collector.stop();
            }
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && message.editable) {
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Selection timeout. Please rerun the command."));
                await message.edit({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        });
    }
    async handleSongRemoval(selectedIndices, likedSongs, ctx, interaction) {
        const workingContainer = new ContainerBuilder()
            .setAccentColor(this.client.color.yellow)
            .addTextDisplayComponents(text => text.setContent(`Removing **${selectedIndices.length}** song(s)...`));
        await interaction.editReply({ components: [workingContainer], flags: MessageFlags.IsComponentsV2 });
        const removedTitles = [];
        for (const index of selectedIndices) {
            const song = likedSongs[index];
            if (!song)
                continue;
            const parsed = TrackUtils.deserialize(song.track);
            if (parsed?.encoded) {
                await this.client.db.removeFromLikedSongs(ctx.author.id, parsed);
                removedTitles.push(TrackUtils.sanitizeText(parsed.info?.title, 80));
            }
        }
        const description = removedTitles.length <= 10
            ? removedTitles.map(t => `- ${t}`).join("\n")
            : `${removedTitles.slice(0, 10).map(t => `- ${t}`).join("\n")}\n...and **${removedTitles.length - 10} more**`;
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Successfully removed **${removedTitles.length}** song(s) from your liked collection.`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(description));
        await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
