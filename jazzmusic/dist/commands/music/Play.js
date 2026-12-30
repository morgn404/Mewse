import { ContainerBuilder, MessageFlags, DiscordAPIError, } from "discord.js";
import { Constants, LoadType } from "shoukaku";
import { Command } from "../../structures/index.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { LOFI_DEFAULT_SUGGESTIONS } from "../../constants/LofiData.js";
export default class Play extends Command {
    static URL_REGEX = /^https?:\/\/.+/;
    constructor(client) {
        super(client, {
            name: "play",
            description: "Plays a song from a specified URL or searches by title",
            category: "music",
            cooldown: 3,
            player: { voice: true, dj: false },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks", "Connect", "Speak"],
                user: [],
            },
            options: [
                {
                    name: "song",
                    description: "Enter a title or URL. Use sc: for SoundCloud or sp: for Spotify.",
                    type: 3,
                    required: true,
                    autocomplete: true,
                },
            ],
        });
    }
    async run(client, ctx, args = []) {
        if (!ctx.guild || !ctx.channel)
            return;
        const query = ctx.interaction.isChatInputCommand()
            ? ctx.interaction.options.getString("song", true)
            : args.join(" ");
        if (!query?.trim())
            return void this.sendError(ctx, "Kindly provide a song name or URL.");
        const member = ctx.member;
        const voiceChannel = member.voice.channel;
        if (!voiceChannel)
            return void this.sendError(ctx, "You must be in a voice channel.");
        if (!ctx.interaction.deferred && !ctx.interaction.replied) {
            await ctx.interaction.deferReply().catch(() => { });
        }
        try {
            let player = client.queue.get(ctx.guild.id) ?? null;
            if (!player) {
                player = await client.queue.create(ctx.guild, voiceChannel, ctx.channel);
            }
            if (!player)
                return void this.sendError(ctx, "Failed to join the voice channel.");
            if (player.channelId !== ctx.channel.id) {
                player.updateChannelId(ctx.channel.id);
            }
            const node = player.node.state === Constants.State.CONNECTED ? player.node : client.shoukaku.getIdealNode();
            if (!node)
                return void this.sendError(ctx, "Music services are currently unavailable.");
            const isUrl = Play.URL_REGEX.test(query);
            const res = await client.queue.search(query, node);
            if (!res?.data || res.loadType === LoadType.EMPTY || res.loadType === LoadType.ERROR) {
                return void this.sendError(ctx, `No results found for "${TrackUtils.sanitizeText(query, 50)}".`);
            }
            let loadType = res.loadType;
            let trackData = res.data;
            if (!isUrl && loadType === LoadType.PLAYLIST) {
                const firstTrack = res.data.tracks?.[0];
                if (firstTrack) {
                    loadType = LoadType.SEARCH;
                    trackData = [firstTrack];
                }
            }
            switch (loadType) {
                case LoadType.TRACK:
                case LoadType.SEARCH: {
                    const track = loadType === LoadType.SEARCH ? trackData[0] : trackData;
                    if (!track)
                        return this.sendError(ctx, "No tracks found.");
                    await this.handleTrack(ctx, player, track);
                    break;
                }
                case LoadType.PLAYLIST: {
                    await this.handlePlaylist(ctx, player, trackData);
                    break;
                }
            }
        }
        catch (error) {
            client.logger.error("Error in Play command run:", error);
            return void this.sendError(ctx, "Failed to load the track. Please try again.");
        }
    }
    async handleTrack(ctx, player, trackData) {
        const validation = QueueValidator.validate(ctx, player, 1);
        if (!validation.isValid)
            return void this.sendError(ctx, validation.error);
        const track = player.buildTrack(trackData, ctx.author, false);
        player.addUserTrack(track);
        if (!(await player.resolveCurrentTrack()))
            await player.play();
        const title = TrackUtils.sanitizeText(track.info.title, 97);
        const uri = track.info.uri?.startsWith("http") ? track.info.uri : null;
        await this.sendSuccess(ctx, `Added ${uri ? `[**${title}**](${uri})` : `**${title}**`} to the queue.`);
    }
    async handlePlaylist(ctx, player, playlistDataRaw) {
        const playlistData = playlistDataRaw;
        const { tracks } = playlistData;
        if (!tracks?.length)
            return void this.sendError(ctx, "This playlist is empty.");
        const validation = QueueValidator.validate(ctx, player, tracks.length);
        if (!validation.isValid)
            return void this.sendError(ctx, validation.error);
        const tracksToAdd = tracks.map(t => player.buildTrack(t, ctx.author, false));
        player.addUserTracks(tracksToAdd);
        if (!(await player.resolveCurrentTrack()))
            await player.play();
        const playlistName = TrackUtils.sanitizeText(playlistData.info?.name ?? "Playlist", 97);
        await this.sendSuccess(ctx, `Added **${tracks.length}** tracks from **${playlistName}** to the queue.`);
    }
    autocomplete = async (interaction) => {
        const query = interaction.options.getFocused();
        if (!query)
            return void interaction.respond(LOFI_DEFAULT_SUGGESTIONS).catch(() => { });
        try {
            const node = this.client.shoukaku.getIdealNode();
            if (!node)
                return void interaction.respond([{ name: "Service Unavailable", value: "none" }]).catch(() => { });
            const res = await this.client.queue.search(query, node);
            if (res?.loadType === LoadType.SEARCH || res?.loadType === LoadType.TRACK) {
                const tracks = Array.isArray(res.data) ? res.data : [res.data];
                const suggestions = tracks.slice(0, 25).map((t) => {
                    const label = `${t.info.title.substring(0, 50)} by ${t.info.author.substring(0, 30)}`;
                    return {
                        name: label.length > 100 ? `${label.substring(0, 97)}...` : label,
                        value: t.info.uri || t.info.identifier,
                    };
                }).filter(choice => choice.value.length <= 100);
                return interaction.respond(suggestions).catch(() => { });
            }
        }
        catch (error) {
            if (error instanceof DiscordAPIError)
                return;
        }
        await interaction.respond([]).catch(() => { });
    };
    async sendError(ctx, content) {
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.red)
            .addTextDisplayComponents(text => text.setContent(content));
        await this.safeReply(ctx, { components: [container] }, true);
    }
    async sendSuccess(ctx, content) {
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(content));
        await this.safeReply(ctx, { components: [container] }, false);
    }
    async safeReply(ctx, options, ephemeral) {
        const interaction = ctx.interaction;
        try {
            if (ephemeral && (interaction.deferred || interaction.replied)) {
                // A public deferReply() can't be converted to ephemeral via
                // editReply, so clear the pending public reply and deliver the
                // (error) message as an ephemeral follow-up instead.
                await interaction.deleteReply().catch(() => { });
                await interaction.followUp({
                    ...options,
                    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
                });
                return;
            }
            const flags = ephemeral && !interaction.deferred && !interaction.replied
                ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
                : MessageFlags.IsComponentsV2;
            const payload = { ...options, flags };
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload);
            }
            else {
                await interaction.reply(payload);
            }
        }
        catch (error) {
            if (error instanceof DiscordAPIError)
                return;
            this.client.logger.error("SafeReply Error:", error);
        }
    }
}
