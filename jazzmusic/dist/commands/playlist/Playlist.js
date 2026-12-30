import { LoadType } from "shoukaku";
import { ContainerBuilder, MessageFlags, escapeMarkdown, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { Command } from "../../structures/index.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
export default class PlaylistCommand extends Command {
    static CACHE_TTL = 300000;
    static MAX_CACHE_SIZE = 1000;
    songCache = new Map();
    constructor(client) {
        super(client, {
            name: "playlist",
            description: "Manage your playlists",
            category: "playlist",
            cooldown: 5,
            player: { voice: false, dj: false },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [
                {
                    name: "create",
                    description: "Create a new playlist",
                    type: 1,
                    options: [
                        { name: "name", description: "The name of the playlist", type: 3, required: true },
                    ],
                },
                {
                    name: "delete",
                    description: "Permanently delete a playlist",
                    type: 1,
                    options: [
                        { name: "name", description: "The name of the playlist to delete", type: 3, required: true, autocomplete: true },
                    ],
                },
                {
                    name: "add",
                    description: "Add songs to a playlist",
                    type: 1,
                    options: [
                        { name: "playlist", description: "Choose a playlist", type: 3, required: true, autocomplete: true },
                        {
                            name: "source",
                            description: "Select the source of the song",
                            type: 3,
                            required: true,
                            choices: [
                                { name: "Custom Song/Queue", value: "custom_song" },
                                { name: "Now Playing Song/Queue", value: "now_playing_song" },
                            ],
                        },
                        { name: "song_query", description: "Enter a custom URL/song", type: 3, required: false },
                    ],
                },
                {
                    name: "edit",
                    description: "Edit playlist songs",
                    type: 1,
                    options: [
                        { name: "playlist", description: "The playlist to edit", type: 3, required: true, autocomplete: true },
                    ],
                },
                {
                    name: "load",
                    description: "Load and play a playlist",
                    type: 1,
                    options: [
                        { name: "playlist", description: "The playlist to load", type: 3, required: true, autocomplete: true },
                    ],
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.channel)
            return;
        try {
            const interaction = ctx.interaction;
            if (!interaction.deferred && !interaction.replied) {
                await interaction.deferReply();
            }
            const action = interaction.options.getSubcommand();
            switch (action) {
                case 'create':
                    await this.handleCreate(client, ctx, interaction);
                    break;
                case 'delete':
                    await this.handleDelete(client, ctx, interaction);
                    break;
                case 'add':
                    await this.handleAdd(client, ctx, interaction);
                    break;
                case 'edit':
                    await this.handleEdit(client, ctx, interaction);
                    break;
                case 'load':
                    await this.handleLoad(client, ctx, interaction);
                    break;
            }
        }
        catch (error) {
            this.client.logger.error("Error in playlist command:", error);
            await this.sendError(ctx.interaction);
        }
    }
    async handleCreate(client, ctx, interaction) {
        const playlistName = interaction.options.getString("name", true)?.trim();
        const maxPlaylists = client.config?.maxPlaylistSize || 25;
        if (!this.isValidName(playlistName)) {
            await this.sendError(interaction, "Invalid playlist name provided.");
            return;
        }
        if (playlistName.length > 15) {
            await this.sendError(interaction, `Playlist name **${this.escape(playlistName)}** is too long. Max 15 chars.`);
            return;
        }
        const userPlaylists = await client.db.getUserPlaylists(ctx.author.id);
        if (userPlaylists && userPlaylists.length >= maxPlaylists) {
            await this.sendError(interaction, `You have reached the limit of ${maxPlaylists} playlists.`);
            return;
        }
        const playlistExists = await client.db.getPlaylist(ctx.author.id, playlistName);
        if (playlistExists) {
            await this.sendError(interaction, `Playlist **${this.escape(playlistName)}** already exists.`);
            return;
        }
        try {
            await client.db.createPlaylist(ctx.author.id, playlistName);
            const currentCount = (userPlaylists?.length || 0) + 1;
            await this.sendSuccess(interaction, `Playlist **${this.escape(playlistName)}** created.`, `-# ${currentCount}/${maxPlaylists} playlists`);
        }
        catch (error) {
            client.logger.error("Error creating playlist:", error);
            await this.sendError(interaction, "Failed to create playlist.");
        }
    }
    async handleDelete(client, ctx, interaction) {
        const playlistName = interaction.options.getString("name", true)?.trim();
        const userId = ctx.author.id;
        if (!this.isValidName(playlistName)) {
            await this.sendError(interaction, "Invalid playlist name.");
            return;
        }
        const playlist = await client.db.getPlaylist(userId, playlistName);
        if (!playlist) {
            await this.sendError(interaction, `Playlist **${this.escape(playlistName)}** not found.`);
            return;
        }
        try {
            const songs = await client.db.getSongs(userId, playlistName);
            const trackCount = Array.isArray(songs) ? songs.length : 0;
            await client.db.deleteSongsFromPlaylist(userId, playlistName);
            await client.db.deletePlaylist(userId, playlistName);
            this.invalidateCache(userId, playlistName);
            await this.sendSuccess(interaction, `Playlist **${this.escape(playlistName)}** deleted (${trackCount} tracks removed).`);
        }
        catch (error) {
            client.logger.error("Error deleting playlist:", error);
            await this.sendError(interaction, "Failed to delete playlist.");
        }
    }
    async handleAdd(client, ctx, interaction) {
        const userId = ctx.author.id;
        const playlistName = interaction.options.getString("playlist", true).trim();
        const source = interaction.options.getString("source", true);
        const songQuery = interaction.options.getString("song_query")?.trim();
        const playlist = await client.db.getPlaylist(userId, playlistName);
        if (!playlist) {
            await this.sendError(interaction, `Playlist **${this.escape(playlistName)}** not found.`);
            return;
        }
        if (source === "custom_song") {
            if (!songQuery) {
                await this.sendError(interaction, "Please provide a song query.");
                return;
            }
            await this.addCustomSong(client, ctx, interaction, playlistName, songQuery);
        }
        else if (source === "now_playing_song") {
            await this.addNowPlayingSong(client, ctx, interaction, playlistName);
        }
    }
    async handleEdit(client, ctx, interaction) {
        const playlistName = interaction.options.getString("playlist", true);
        const userId = ctx.author.id;
        const playlist = await client.db.getPlaylist(userId, playlistName);
        if (!playlist) {
            await this.sendError(interaction, `Playlist **${this.escape(playlistName)}** not found.`);
            return;
        }
        const songs = await client.db.getSongs(userId, playlistName);
        if (!songs || songs.length === 0) {
            await this.sendWarning(interaction, `The playlist **${this.escape(playlistName)}** is currently empty.`);
            return;
        }
        await this.showEditInterface(songs, ctx, playlistName);
    }
    async handleLoad(client, ctx, interaction) {
        if (!ctx.guild || !ctx.channel)
            return;
        const playlistName = interaction.options.getString("playlist", true);
        const userId = ctx.author.id;
        const playlist = await client.db.getPlaylist(userId, playlistName);
        if (!playlist) {
            await this.sendError(interaction, `Playlist **${this.escape(playlistName)}** not found.`);
            return;
        }
        const songs = await client.db.getSongs(userId, playlistName);
        if (!songs || songs.length === 0) {
            await this.sendWarning(interaction, `Playlist **${this.escape(playlistName)}** is empty.`);
            return;
        }
        const player = this.client.queue.get(ctx.guild.id);
        const validation = QueueValidator.validate(ctx, player, songs.length);
        if (!validation.isValid) {
            await this.sendError(interaction, validation.error);
            return;
        }
        const member = ctx.member;
        const voiceChannel = member.voice.channel;
        if (!voiceChannel) {
            await this.sendError(interaction, "You must be in a voice channel.");
            return;
        }
        const dispatcher = player ?? await this.client.queue.create(ctx.guild, voiceChannel, ctx.channel);
        if (!dispatcher) {
            await this.sendError(interaction, "Failed to create music player.");
            return;
        }
        dispatcher.updateChannelId(ctx.channel.id);
        const tracksToAdd = songs
            .filter(Boolean)
            .map(item => {
            const trackData = TrackUtils.deserialize(item.track);
            return trackData?.info ? dispatcher.buildTrack(trackData, ctx.author) : null;
        })
            .filter((t) => t !== null);
        dispatcher.addUserTracks(tracksToAdd);
        if (!(await dispatcher.resolveCurrentTrack()))
            await dispatcher.play();
        await this.sendSuccess(interaction, `Added **${tracksToAdd.length}** songs from **${this.escape(playlistName)}** to queue.`);
    }
    async addCustomSong(client, ctx, interaction, playlistName, query) {
        await this.sendWorking(interaction, `Searching for **${TrackUtils.sanitizeText(query, 50)}**...`);
        const res = await client.queue.search(query);
        if (!res || res.loadType === LoadType.ERROR || res.loadType === LoadType.EMPTY) {
            await this.sendError(interaction, "No songs found.");
            return;
        }
        const isUrl = /^https?:\/\//.test(query);
        let tracks = [];
        if (res.loadType === LoadType.TRACK) {
            tracks = [res.data];
        } else if (res.loadType === LoadType.SEARCH) {
            tracks = isUrl ? res.data : [res.data[0]];
        } else if (res.loadType === LoadType.PLAYLIST) {
            tracks = isUrl ? res.data.tracks : [res.data.tracks[0]];
        }
        if (!tracks || tracks.length === 0 || !tracks[0]) {
            await this.sendError(interaction, "No valid songs found.");
            return;
        }
        await this.processTracks(client, ctx, interaction, playlistName, tracks);
    }
    async addNowPlayingSong(client, ctx, interaction, playlistName) {
        if (!ctx.guild)
            return;
        const player = client.queue.get(ctx.guild.id);
        const currentTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player || !currentTrack) {
            await this.sendError(interaction, "No song is currently playing.");
            return;
        }
        const tracks = [currentTrack, ...player.queue];
        await this.processTracks(client, ctx, interaction, playlistName, tracks);
    }
    async processTracks(client, ctx, interaction, playlistName, tracks) {
        const userId = ctx.author.id;
        const currentURIs = await this.getSongURIs(userId, playlistName);
        const seen = new Set(currentURIs);
        const newTracks = tracks.filter(track => {
            const uri = track?.info?.uri;
            if (!uri || seen.has(uri))
                return false;
            seen.add(uri);
            return true;
        });
        if (newTracks.length === 0) {
            await this.sendWarning(interaction, "All songs already in playlist.");
            return;
        }
        const validation = QueueValidator.validatePlaylistGrowth(currentURIs.size, newTracks.length);
        if (!validation.isValid) {
            await this.sendError(interaction, validation.error);
            return;
        }
        await this.sendWorking(interaction, `Adding **${newTracks.length}** song(s) to **${this.escape(playlistName)}**...`);
        const addedURIs = [];
        let failedAdds = 0;
        const batchSize = 50;
        for (let i = 0; i < newTracks.length; i += batchSize) {
            const batch = newTracks.slice(i, i + batchSize);
            const promises = batch.map(async (track) => {
                try {
                    await client.db.addSong(userId, playlistName, track, track.info.title, track.info.uri, userId);
                    addedURIs.push(track.info.uri);
                }
                catch {
                    failedAdds++;
                }
            });
            await Promise.all(promises);
        }
        if (addedURIs.length > 0)
            this.updateCache(userId, playlistName, addedURIs);
        const currentTotal = currentURIs.size;
        const limit = client.config?.maxPlaylistSongLimit;
        const failText = failedAdds > 0 ? ` Failed: **${failedAdds}**.` : "";
        const successContainer = new ContainerBuilder()
            .setAccentColor(this.client.color.green)
            .addTextDisplayComponents(text => text.setContent(`### Added ${addedURIs.length} song(s) to ${this.escape(playlistName)}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(`-# Total: **${currentTotal}/${limit}** songs.${failText}`));
        await interaction.editReply({ components: [successContainer], flags: MessageFlags.IsComponentsV2 });
    }
    async showEditInterface(songs, ctx, playlistName) {
        const interaction = ctx.interaction;
        const selectedIndices = new Set();
        const { container } = this.buildEditInterface(songs, 0, selectedIndices, playlistName);
        const message = await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
        if (message)
            await this.handleEditInteraction(songs, ctx, message, selectedIndices, playlistName);
    }
    buildEditInterface(songs, currentPage, selectedIndices, playlistName) {
        const itemsPerPage = 10;
        const totalPages = Math.ceil(songs.length / itemsPerPage);
        const { options, list } = TrackUtils.generatePageData(songs, currentPage, selectedIndices, itemsPerPage);
        const statusText = TrackUtils.generateStatusText(selectedIndices, currentPage + 1, totalPages, itemsPerPage);
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId("editSelect")
            .setPlaceholder("Select songs to remove")
            .setMinValues(0)
            .setMaxValues(Math.min(options.length, 25))
            .addOptions(options.length ? options : [
            new StringSelectMenuOptionBuilder().setLabel("None").setValue("none")
        ]);
        const buttonRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("removeSelectedButton").setLabel("Remove Selected").setStyle(ButtonStyle.Success).setDisabled(selectedIndices.size === 0), new ButtonBuilder().setCustomId("renamePlaylistButton").setLabel("Rename").setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId("clearPlaylistButton").setLabel("Clear All").setStyle(ButtonStyle.Danger));
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(t => t.setContent(`### Edit ${this.escape(playlistName)} | Total: ${songs.length}`))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(t => t.setContent(list || "No songs."))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(t => t.setContent(statusText))
            .addActionRowComponents(new ActionRowBuilder().addComponents(selectMenu))
            .addActionRowComponents(buttonRow)
            .addActionRowComponents(getPaginationButtons(currentPage + 1, totalPages, "editPage", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT));
        return { container };
    }
    async handleEditInteraction(songs, ctx, message, selectedIndices, playlistName) {
        let currentPage = 0;
        let currentPlaylistName = playlistName;
        const itemsPerPage = 10;
        const collector = message.createMessageComponentCollector({ time: 120000 });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "Not for you.", flags: MessageFlags.Ephemeral }).catch(() => null);
                return;
            }
            if (interaction.customId === "renamePlaylistButton") {
                if (!interaction.isButton())
                    return;
                await this.handleRename(ctx, interaction, currentPlaylistName, (newName) => {
                    currentPlaylistName = newName;
                    const { container } = this.buildEditInterface(songs, currentPage, selectedIndices, currentPlaylistName);
                    if (message.editable)
                        message.edit({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch(() => null);
                });
                return;
            }
            await interaction.deferUpdate();
            if (interaction.customId.startsWith("editPage_")) {
                const pageNum = Number.parseInt(interaction.customId.split("_")[1] ?? "1", 10);
                const totalPages = Math.ceil(songs.length / itemsPerPage);
                if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
                    currentPage = pageNum - 1;
                    const { container } = this.buildEditInterface(songs, currentPage, selectedIndices, currentPlaylistName);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "editSelect") {
                if (interaction.isStringSelectMenu() && !interaction.values.includes("none")) {
                    const newSelections = new Set(interaction.values.map((v) => Number.parseInt(v, 10)));
                    const start = currentPage * itemsPerPage;
                    const end = start + itemsPerPage;
                    for (let i = start; i < end && i < songs.length; i++) {
                        newSelections.has(i) ? selectedIndices.add(i) : selectedIndices.delete(i);
                    }
                    const { container } = this.buildEditInterface(songs, currentPage, selectedIndices, currentPlaylistName);
                    await interaction.editReply({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
            }
            else if (interaction.customId === "removeSelectedButton") {
                if (selectedIndices.size === 0)
                    return;
                await this.handleSongRemoval(Array.from(selectedIndices), songs, ctx, interaction, currentPlaylistName);
                collector.stop();
            }
            else if (interaction.customId === "clearPlaylistButton") {
                await this.client.db.deleteSongsFromPlaylist(ctx.author.id, currentPlaylistName);
                this.invalidateCache(ctx.author.id, currentPlaylistName);
                await interaction.editReply({
                    components: [this.buildSuccessContainer(`Cleared **${this.escape(currentPlaylistName)}**`)],
                    flags: MessageFlags.IsComponentsV2
                });
                collector.stop();
            }
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && message.editable) {
                const container = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents(text => text.setContent("Selection timeout. Please rerun the command."));
                await message.edit({ components: [container], flags: MessageFlags.IsComponentsV2 }).catch(() => null);
            }
        });
    }
    async handleRename(ctx, interaction, currentName, onSuccess) {
        const modal = new ModalBuilder().setCustomId(`rename_${interaction.id}`).setTitle("Rename Playlist");
        const input = new TextInputBuilder().setCustomId("newName").setLabel("New Name").setStyle(TextInputStyle.Short).setMaxLength(15).setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
        try {
            const submission = await interaction.awaitModalSubmit({
                filter: (i) => i.customId === `rename_${interaction.id}` && i.user.id === ctx.author.id,
                time: 60000
            });
            const newName = submission.fields.getTextInputValue("newName").trim();
            if (!this.isValidName(newName)) {
                await submission.reply({ content: "Invalid name.", flags: MessageFlags.Ephemeral });
                return;
            }
            if (await this.client.db.getPlaylist(ctx.author.id, newName)) {
                await submission.reply({ content: "Playlist exists.", flags: MessageFlags.Ephemeral });
                return;
            }
            await this.client.db.renamePlaylist(ctx.author.id, currentName, newName);
            this.invalidateCache(ctx.author.id, currentName);
            onSuccess(newName);
            await submission.reply({
                components: [this.buildSuccessContainer(`Renamed to **${this.escape(newName)}**`)],
                flags: MessageFlags.IsComponentsV2
            });
        }
        catch (error) {
            this.client.logger.debug("Playlist rename modal timed out or failed:", error);
        }
    }
    async handleSongRemoval(indices, songs, ctx, interaction, playlistName) {
        await interaction.editReply({
            components: [this.buildWorkingContainer(`Removing ${indices.length} song(s)...`)],
            flags: MessageFlags.IsComponentsV2
        });
        for (const i of indices) {
            const song = songs[i];
            if (!song)
                continue;
            const parsed = TrackUtils.deserialize(song.track);
            if (parsed?.encoded)
                await this.client.db.removeSong(ctx.author.id, playlistName, parsed);
        }
        this.invalidateCache(ctx.author.id, playlistName);
        await interaction.editReply({
            components: [this.buildSuccessContainer(`Removed ${indices.length} songs from **${this.escape(playlistName)}**`)],
            flags: MessageFlags.IsComponentsV2
        });
    }
    escape(text) {
        return escapeMarkdown(text);
    }
    isValidName(name) {
        return !!name && name.trim().length > 0;
    }
    async getSongURIs(userId, name) {
        const key = `${userId}-${name}`;
        const cached = this.songCache.get(key);
        if (cached && Date.now() - cached.timestamp < PlaylistCommand.CACHE_TTL)
            return cached.data;
        const songs = await this.client.db.getSongs(userId, name);
        const set = new Set(songs?.map((s) => s.trackUrl).filter((u) => !!u) || []);
        this.songCache.set(key, { data: set, timestamp: Date.now() });
        this.cleanupCache();
        return set;
    }
    updateCache(userId, name, uris) {
        const key = `${userId}-${name}`;
        const cached = this.songCache.get(key);
        if (!cached)
            return;
        uris.forEach(u => cached.data.add(u));
        cached.timestamp = Date.now();
    }
    invalidateCache(userId, name) {
        this.songCache.delete(`${userId}-${name}`);
    }
    cleanupCache() {
        if (this.songCache.size <= PlaylistCommand.MAX_CACHE_SIZE)
            return;
        const now = Date.now();
        for (const [key, value] of this.songCache.entries()) {
            if (now - value.timestamp > PlaylistCommand.CACHE_TTL)
                this.songCache.delete(key);
        }
    }
    buildErrorContainer(msg) {
        return new ContainerBuilder().setAccentColor(this.client.color.red).addTextDisplayComponents(t => t.setContent(msg));
    }
    buildSuccessContainer(msg, f) {
        const c = new ContainerBuilder().setAccentColor(this.client.color.green).addTextDisplayComponents(t => t.setContent(msg));
        if (f)
            c.addSeparatorComponents(s => s).addTextDisplayComponents(t => t.setContent(f));
        return c;
    }
    buildWarningContainer(msg) {
        return new ContainerBuilder().setAccentColor(this.client.color.yellow).addTextDisplayComponents(t => t.setContent(msg));
    }
    buildWorkingContainer(msg) {
        return new ContainerBuilder().setAccentColor(this.client.color.yellow).addTextDisplayComponents(t => t.setContent(msg));
    }
    async sendError(i, m) {
        const options = { components: [this.buildErrorContainer(m || "Error occurred.")], flags: MessageFlags.IsComponentsV2 };
        if (i.deferred || i.replied)
            await i.editReply(options);
        else
            await i.reply(options);
    }
    async sendSuccess(i, m, f) {
        await i.editReply({ components: [this.buildSuccessContainer(m, f)], flags: MessageFlags.IsComponentsV2 });
    }
    async sendWarning(i, m) {
        await i.editReply({ components: [this.buildWarningContainer(m)], flags: MessageFlags.IsComponentsV2 });
    }
    async sendWorking(i, m) {
        await i.editReply({ components: [this.buildWorkingContainer(m)], flags: MessageFlags.IsComponentsV2 });
    }
    autocomplete = async (interaction) => {
        const focused = interaction.options.getFocused().toLowerCase();
        try {
            const playlists = await this.client.db.getUserPlaylists(interaction.user.id);
            if (!playlists?.length)
                return interaction.respond([{ name: "No playlists", value: "none" }]);
            const filtered = playlists.filter((p) => p.name.toLowerCase().includes(focused)).slice(0, 25);
            if (!filtered.length)
                return interaction.respond([{ name: "No matching playlists", value: "none" }]);
            const choices = await Promise.all(filtered.map(async (p) => {
                const uris = await this.getSongURIs(interaction.user.id, p.name);
                const name = `${p.name} (${uris.size} songs)`.substring(0, 100);
                return { name, value: p.name.substring(0, 100) };
            }));
            await interaction.respond(choices);
        }
        catch (error) {
            this.client.logger.debug("Playlist autocomplete failed:", error);
        }
    };
}
