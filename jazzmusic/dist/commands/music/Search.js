import { voiceError } from "../../utils/PlayerPermissions.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ContainerBuilder, MessageFlags, escapeMarkdown, } from "discord.js";
import { Constants, LoadType } from "shoukaku";
import { Command } from "../../structures/index.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class Search extends Command {
    constructor(client) {
        super(client, {
            name: "search",
            description: "Searches for songs based on the given query",
            category: "music",
            cooldown: 3,
            player: { voice: true, dj: false },
            permissions: { client: ["SendMessages", "ViewChannel", "EmbedLinks"], user: [] },
            options: [
                {
                    name: "song",
                    description: "Enter a title or URL. Use sc: for SoundCloud or sp: for Spotify.",
                    type: 3,
                    required: true,
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.interaction.isChatInputCommand() || !ctx.guild || !ctx.channel || !client.user)
            return;
        await ctx.interaction.deferReply();
        const query = ctx.interaction.options.getString("song", true).trim();
        const member = ctx.member;
        const userVoiceChannelId = member.voice?.channelId;
        const botVoiceChannelId = ctx.guild.voiceStates.cache.get(client.user.id)?.channelId;
        if (botVoiceChannelId && userVoiceChannelId && botVoiceChannelId !== userVoiceChannelId) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent(`I'm in <#${botVoiceChannelId}>.`));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        let player = client.queue.get(ctx.guild.id);
        if (!player) {
            if (!member.voice.channel) {
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.red)
                    .addTextDisplayComponents(text => text.setContent("You must be in a voice channel."));
                return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            const newPlayer = await client.queue.create(ctx.guild, member.voice.channel, ctx.channel);
            if (!newPlayer) {
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Failed to join voice channel."));
                return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            player = newPlayer;
        }
        if (player.channelId !== ctx.channel.id)
            player.updateChannelId(ctx.channel.id);
        let result;
        try {
            const node = player.node.state === Constants.State.CONNECTED ? player.node : client.shoukaku.getIdealNode();
            if (!node) {
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Music services are currently unavailable."));
                return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            result = await client.queue.search(query, node);
        }
        catch {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent("Failed to search for tracks. Please try again later."));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (!result?.loadType || result.loadType === LoadType.EMPTY || result.loadType === LoadType.ERROR) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent(`No music tracks found for "${escapeMarkdown(query.slice(0, 50))}".`));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        let loadType = result.loadType;
        let trackData = result.data;
        const isUrl = this.isURL(query);
        if (!isUrl && loadType === LoadType.PLAYLIST) {
            loadType = LoadType.SEARCH;
            trackData = result.data.tracks;
        }
        if (loadType === LoadType.TRACK)
            return this.handleTrack(trackData, player, ctx);
        if (loadType === LoadType.PLAYLIST)
            return this.handlePlaylist(trackData, player, ctx);
        if (loadType === LoadType.SEARCH)
            return this.handleSearch(trackData, player, ctx, query);
    }
    async handleTrack(track, player, ctx) {
        const validation = QueueValidator.validate(ctx, player, 1);
        if (!validation.isValid) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent(validation.error));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
        }
        const song = player.buildTrack(track, ctx.author);
        player.addUserTrack(song);
        if (!(await player.resolveCurrentTrack()))
            await player.play();
        const title = TrackUtils.sanitizeText(song.info.title, 80);
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Added **${title}** to the queue.`));
        return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    async handlePlaylist(playlistData, player, ctx) {
        const { tracks } = playlistData;
        if (!tracks?.length) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent("This playlist is empty."));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const validation = QueueValidator.validate(ctx, player, tracks.length);
        if (!validation.isValid) {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent(validation.error));
            return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
        }
        const songs = tracks.map(track => player.buildTrack(track, ctx.author));
        player.addUserTracks(songs);
        if (!(await player.resolveCurrentTrack()))
            await player.play();
        const playlistName = TrackUtils.sanitizeText(playlistData.info?.name ?? "Playlist", 80);
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`Added **${songs.length}** tracks from **${playlistName}** to the queue.`));
        return ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    async handleSearch(tracks, player, ctx, query) {
        const displayTracks = tracks.slice(0, 10);
        const selectedIndices = new Set();
        const { container } = this.buildSearchInterface(displayTracks, query, selectedIndices);
        const message = await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        if (!message)
            return;
        const collector = message.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "This command interaction is not for you.", flags: MessageFlags.Ephemeral }).catch(() => { });
                return;
            }
            const error = voiceError(this.client, interaction.guild, interaction.member);
            if (error)
                return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
            await interaction.deferUpdate();
            if (interaction.customId === "songSelect") {
                if (!interaction.isStringSelectMenu() || interaction.values.includes("none"))
                    return;
                selectedIndices.clear();
                interaction.values.forEach((v) => selectedIndices.add(Number.parseInt(v, 10)));
                const { container } = this.buildSearchInterface(displayTracks, query, selectedIndices);
                await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            else if (interaction.customId === "addSongsButton") {
                if (selectedIndices.size === 0) {
                    await interaction.followUp({ content: "Select songs from the dropdown menu first.", flags: MessageFlags.Ephemeral });
                    return;
                }
                const validation = QueueValidator.validate(ctx, player, selectedIndices.size);
                if (!validation.isValid) {
                    const container = new ContainerBuilder()
                        .setAccentColor(this.client.color.red)
                        .addTextDisplayComponents(text => text.setContent(validation.error));
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                    collector.stop();
                    return;
                }
                const tracksToAdd = Array.from(selectedIndices)
                    .map(index => displayTracks[index])
                    .filter((track) => Boolean(track))
                    .map(track => player.buildTrack(track, ctx.author));
                player.addUserTracks(tracksToAdd);
                if (!(await player.resolveCurrentTrack()))
                    await player.play();
                const totalAdded = tracksToAdd.length;
                const songTitles = tracksToAdd.map(t => TrackUtils.sanitizeText(t.info.title, 80));
                const description = totalAdded <= 3
                    ? `Added ${songTitles.join(", ")} to the queue.`
                    : `Added ${songTitles.slice(0, 3).join(", ")} and **${totalAdded - 3} more** to the queue.`;
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.green)
                    .addTextDisplayComponents(text => text.setContent(description));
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
    buildSearchInterface(tracks, query, selectedIndices) {
        const { options, list } = TrackUtils.generateRawPageData(tracks, selectedIndices);
        const statusText = TrackUtils.generateStatusText(selectedIndices);
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId("songSelect")
            .setPlaceholder("Select songs")
            .setMinValues(0)
            .setMaxValues(tracks.length || 1)
            .addOptions(options.length ? options : [
            new StringSelectMenuOptionBuilder()
                .setLabel("No songs")
                .setValue("none")
                .setDescription("No songs found")
        ]);
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(`### Search Results: ${escapeMarkdown(query.slice(0, 50))} | Total: ${tracks.length}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(list || "No songs found."))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(statusText))
            .addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu))
            .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId("addSongsButton")
            .setLabel("Add to Queue")
            .setStyle(ButtonStyle.Success)));
        return { container };
    }
    isURL(value) {
        try {
            new URL(value);
            return true;
        }
        catch {
            return false;
        }
    }
}
