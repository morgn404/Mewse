import { ApplicationCommandOptionType, ContainerBuilder, MessageFlags } from 'discord.js';
import { Constants, LoadType } from 'shoukaku';
import { Command } from '../../structures/index.js';
import { QueueValidator } from "../../utils/QueueValidator.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
export default class PlayNext extends Command {
    constructor(client) {
        super(client, {
            name: "playnext",
            description: "Moves a track from the queue to play next or adds a new song to play next",
            category: 'music',
            cooldown: 3,
            player: {
                voice: true,
                dj: false,
            },
            permissions: {
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks', 'Connect', 'Speak'],
                user: [],
            },
            options: [
                {
                    name: 'select-track-from-queue',
                    description: 'Select a track from the queue to play next',
                    type: ApplicationCommandOptionType.Integer,
                    required: false,
                    autocomplete: true,
                },
                {
                    name: 'add-custom-song',
                    description: 'Search and play a new song next',
                    type: ApplicationCommandOptionType.String,
                    required: false,
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.interaction.isChatInputCommand() || !ctx.guild || !ctx.channel)
            return;
        const interaction = ctx.interaction;
        if (!interaction.deferred && !interaction.replied)
            await interaction.deferReply();
        let player = client.queue.get(ctx.guild.id);
        const trackOption = interaction.options.getInteger('select-track-from-queue');
        const songOption = interaction.options.getString('add-custom-song');
        if (trackOption === null && !songOption) {
            return this.sendError(ctx, 'Kindly provide a track position or a search query.');
        }
        if (trackOption !== null) {
            if (!player || player.queue.length === 0) {
                return this.sendError(ctx, 'There are no songs in the queue.');
            }
            if (trackOption < 1 || trackOption > player.queue.length) {
                return this.sendError(ctx, `Invalid track position. Kindly select a number between 1 and ${player.queue.length}.`);
            }
            const selectedTrack = player.queue[trackOption - 1];
            if (!selectedTrack) {
                return this.sendError(ctx, "Track not found at that position.");
            }
            player.queue.splice(trackOption - 1, 1);
            player.queue.unshift(selectedTrack);
            const title = TrackUtils.sanitizeText(selectedTrack.info.title, 50);
            return this.sendSuccess(ctx, `Moved [**${title}**](${selectedTrack.info.uri}) to play next.`);
        }
        if (songOption) {
            const member = ctx.member;
            const voiceChannel = member.voice.channel;
            if (!voiceChannel) {
                return this.sendError(ctx, "You must be in a voice channel.");
            }
            if (!player) {
                player = await client.queue.create(ctx.guild, voiceChannel, ctx.channel);
                if (!player) {
                    return this.sendError(ctx, 'Failed to join the voice channel.');
                }
            }
            if (player.channelId !== ctx.channel.id) {
                player.updateChannelId(ctx.channel.id);
            }
            const node = player.node.state === Constants.State.CONNECTED ? player.node : client.shoukaku.getIdealNode();
            if (!node) {
                return this.sendError(ctx, "Music services are currently unavailable.");
            }
            try {
                const isUrl = /^https?:\/\/.+/.test(songOption);
                const res = await client.queue.search(songOption, node);
                if (!res || !res.loadType || res.loadType === LoadType.EMPTY || res.loadType === LoadType.ERROR) {
                    return this.sendError(ctx, `No results found for "${TrackUtils.sanitizeText(songOption, 50)}".`);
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
                let tracksToAdd = [];
                let message = "";
                if (loadType === LoadType.PLAYLIST) {
                    const playlist = trackData;
                    tracksToAdd = playlist.tracks;
                    const playlistName = playlist.info?.name ? TrackUtils.sanitizeText(playlist.info.name, 50) : "Playlist";
                    message = `Added **${tracksToAdd.length}** tracks from **${playlistName}** to play next.`;
                }
                else {
                    const track = loadType === LoadType.SEARCH
                        ? trackData[0]
                        : trackData;
                    if (track) {
                        tracksToAdd = [track];
                        const title = TrackUtils.sanitizeText(track.info.title, 50);
                        message = `Added [**${title}**](${track.info.uri}) to play next.`;
                    }
                }
                if (tracksToAdd.length === 0) {
                    return this.sendError(ctx, "No valid tracks found.");
                }
                const validation = QueueValidator.validate(ctx, player, tracksToAdd.length);
                if (!validation.isValid) {
                    return this.sendError(ctx, validation.error);
                }
                const builtTracks = tracksToAdd.map(t => player.buildTrack(t, ctx.author));
                if (loadType === LoadType.PLAYLIST) {
                    player.queue.unshift(...builtTracks);
                }
                else if (builtTracks[0]) {
                    player.queue.unshift(builtTracks[0]);
                }
                if (!(await player.resolveCurrentTrack()))
                    await player.play();
                return this.sendSuccess(ctx, message);
            }
            catch {
                return this.sendError(ctx, "An error occurred while loading the track.");
            }
        }
    }
    autocomplete = async (interaction) => {
        if (!interaction.guildId)
            return;
        const player = this.client.queue.get(interaction.guildId);
        if (!player || player.queue.length === 0) {
            return interaction.respond([{ name: 'Queue is empty', value: 0 }]).catch(() => { });
        }
        const focusedValue = interaction.options.getFocused();
        let startIndex = 0;
        const parsedValue = Number.parseInt(focusedValue, 10);
        if (!Number.isNaN(parsedValue) && parsedValue > 0) {
            startIndex = Math.max(0, Math.min(parsedValue - 1, player.queue.length - 25));
        }
        const endIndex = Math.min(startIndex + 25, player.queue.length);
        const choices = [];
        for (let i = startIndex; i < endIndex; i++) {
            const track = player.queue[i];
            if (track) {
                const title = track.info.title.length > 80 ? `${track.info.title.slice(0, 80)}...` : track.info.title;
                choices.push({
                    name: `${i + 1}. ${title}`,
                    value: i + 1,
                });
            }
        }
        interaction.respond(choices).catch(() => { });
    };
    async sendError(ctx, content) {
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.red)
            .addTextDisplayComponents(text => text.setContent(content));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    async sendSuccess(ctx, content) {
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent(content));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
