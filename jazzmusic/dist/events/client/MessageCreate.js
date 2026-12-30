import { voiceError, djError } from "../../utils/PlayerPermissions.js";
import { PermissionsBitField, ContainerBuilder, MessageFlags } from "discord.js";
import { Constants, LoadType } from "shoukaku";
import { Event } from "../../structures/index.js";
import { TrackUtils } from "../../utils/TrackUtils.js";
import { MetadataClient } from "../../utils/MetadataClient.js";
import { getButtons } from "../../utils/ButtonHelpers.js";
import { QueueValidator } from "../../utils/QueueValidator.js";
export default class MessageCreate extends Event {
    constructor(client, file) {
        super(client, file, { name: "messageCreate" });
    }
    async run(message) {
        if (message.author.bot || !message.guild || !message.content)
            return;
        // Check if the bot is mentioned
        const mentionPrefix = `<@${this.client.user.id}>`;
        const mentionPrefixNick = `<@!${this.client.user.id}>`;
        let content = message.content.trim();
        if (content.startsWith(mentionPrefix)) {
            content = content.slice(mentionPrefix.length).trim();
        } else if (content.startsWith(mentionPrefixNick)) {
            content = content.slice(mentionPrefixNick.length).trim();
        } else {
            return; // Not a mention command
        }
        // If empty mention, show help
        if (!content) {
            return void this.sendHelp(message);
        }
        const args = content.split(/\s+/);
        const first = args.shift();
        const cmd = first?.toLowerCase();
        if (!cmd) return;
        try {
            if (!["help", "h", "np", "nowplaying", "now", "queue", "q"].includes(cmd)) {
                const error = voiceError(this.client, message.guild, message.member);
                if (error)
                    return this.reply(message, error);
                if (["pause", "resume", "unpause", "skip", "s", "next", "stop", "dc", "disconnect", "leave",
                    "volume", "vol", "v", "shuffle", "loop", "autoplay", "ap", "prev", "previous", "back"].includes(cmd)) {
                    const reason = await djError(this.client, message.guild, message.member);
                    if (reason)
                        return this.reply(message, reason);
                }
            }
            switch (cmd) {
                case "p":
                case "play":
                    return await this.handlePlay(message, args);
                case "pause":
                    return await this.handlePause(message);
                case "resume":
                case "unpause":
                    return await this.handleResume(message);
                case "skip":
                case "s":
                case "next":
                    return await this.handleSkip(message);
                case "stop":
                    return await this.handleStop(message);
                case "join":
                case "connect":
                    return await this.handleJoin(message);
                case "dc":
                case "disconnect":
                case "leave":
                    return await this.handleDisconnect(message);
                case "np":
                case "nowplaying":
                case "now":
                    return await this.handleNowPlaying(message);
                case "queue":
                case "q":
                    return await this.handleQueue(message);
                case "volume":
                case "vol":
                case "v":
                    return await this.handleVolume(message, args);
                case "shuffle":
                    return await this.handleShuffle(message);
                case "loop":
                    return await this.handleLoop(message, args);
                case "autoplay":
                case "ap":
                    return await this.handleAutoplay(message);
                case "prev":
                case "previous":
                case "back":
                    return await this.handlePrevious(message);
                case "help":
                case "h":
                    return await this.sendHelp(message);
                default:
                    // Treat unknown commands as a play query
                    return await this.handlePlay(message, [first, ...args]);
            }
        } catch (error) {
            this.client.logger.error("MessageCreate Command Error:", error);
            await this.reply(message, "❌ An error occurred while processing your command.");
        }
    }
    // ─── PLAY ───
    async handlePlay(message, args) {
        const member = message.member;
        const voiceChannel = member?.voice?.channel;
        if (!voiceChannel)
            return void this.reply(message, "❌ You must be in a voice channel.");
        const query = args.join(" ");
        if (!query?.trim())
            return void this.reply(message, "❌ Please provide a song name or URL.");
        let player = this.client.queue.get(message.guild.id) ?? null;
        if (!player) {
            player = await this.client.queue.create(message.guild, voiceChannel, message.channel);
        }
        if (!player)
            return void this.reply(message, "❌ Failed to join the voice channel.");
        if (player.channelId !== message.channel.id) {
            player.updateChannelId(message.channel.id);
        }
        const node = player.node.state === Constants.State.CONNECTED
            ? player.node
            : this.client.shoukaku.getIdealNode();
        if (!node)
            return void this.reply(message, "❌ Music services are currently unavailable.");
        const isUrl = /^https?:\/\/.+/.test(query);
        const res = await this.client.queue.search(query, node);
        if (!res?.data || res.loadType === LoadType.EMPTY || res.loadType === LoadType.ERROR) {
            return void this.reply(message, `❌ No results found for "${query}".`);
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
                const singleTrack = loadType === LoadType.SEARCH ? trackData[0] : trackData;
                if (!singleTrack) return void this.reply(message, "❌ No results found.");
                const validation = QueueValidator.validate({ guild: message.guild, author: message.author }, player, 1);
                if (!validation.isValid)
                    return void this.reply(message, `❌ ${validation.error}`);
                const track = player.buildTrack(singleTrack, message.author, false);
                player.addUserTrack(track);
                if (!(await player.resolveCurrentTrack()))
                    await player.play();
                const title = TrackUtils.sanitizeText(track.info.title, 97);
                const uri = track.info.uri?.startsWith("http") ? track.info.uri : null;
                await this.reply(message, `✅ Added ${uri ? `[**${title}**](${uri})` : `**${title}**`} to the queue.`);
                break;
            }
            case LoadType.PLAYLIST: {
                const playlistData = trackData;
                const tracks = playlistData.tracks;
                if (!tracks?.length)
                    return void this.reply(message, "❌ This playlist is empty.");
                const validation = QueueValidator.validate({ guild: message.guild, author: message.author }, player, tracks.length);
                if (!validation.isValid)
                    return void this.reply(message, `❌ ${validation.error}`);
                const tracksToAdd = tracks.map(t => player.buildTrack(t, message.author, false));
                player.addUserTracks(tracksToAdd);
                if (!(await player.resolveCurrentTrack()))
                    await player.play();
                const name = TrackUtils.sanitizeText(playlistData.info?.name ?? "Playlist", 97);
                await this.reply(message, `✅ Added **${tracks.length}** tracks from **${name}** to the queue.`);
                break;
            }
        }
    }
    // ─── PAUSE ───
    async handlePause(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (player.paused)
            return void this.reply(message, "⏸️ Already paused.");
        await player.pause(message.channel.id);
        await this.reply(message, "⏸️ Paused the music.");
    }
    // ─── RESUME ───
    async handleResume(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (!player.paused)
            return void this.reply(message, "▶️ Already playing.");
        await player.pause(message.channel.id);
        await this.reply(message, "▶️ Resumed the music.");
    }
    // ─── SKIP ───
    async handleSkip(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (player.queue.length === 0 && player.loop === "off" && !player.autoplay)
            return void this.reply(message, "❌ No more tracks to skip to.");
        const current = player.current;
        await player.skip(1, message.channel.id);
        const title = current ? TrackUtils.sanitizeText(current.info.title, 50) : "current track";
        await this.reply(message, `⏭️ Skipped **${title}**.`);
    }
    // ─── STOP ───
    async handleStop(message) {
        const member = message.member;
        if (!member?.voice?.channel)
            return void this.reply(message, "❌ You must be in a voice channel.");
        const player = this.client.queue.get(message.guild.id);
        if (!player)
            return void this.reply(message, "❌ No active music session found.");
        if (!player.current && player.queue.length === 0)
            return void this.reply(message, "⏹️ The music is already stopped.");
        await player.stop();
        await player.clearMessages();
        await this.reply(message, "⏹️ Stopped the music and cleared the queue.");
    }
    // ─── DISCONNECT / LEAVE ───
    async handleDisconnect(message) {
        const member = message.member;
        if (!member?.voice?.channel)
            return void this.reply(message, "❌ You must be in a voice channel.");
        const player = this.client.queue.get(message.guild.id);
        if (!player)
            return void this.reply(message, "❌ I'm not in a voice channel.");
        await player.destroy();
        await this.reply(message, "⏹️ Successfully disconnected from the voice channel.");
    }
    // ─── JOIN / CONNECT ───
    async handleJoin(message) {
        const member = message.member;
        const voiceChannel = member?.voice?.channel;
        if (!voiceChannel)
            return void this.reply(message, "❌ You must be in a voice channel.");
        let player = this.client.queue.get(message.guild.id) ?? null;
        if (player)
            return void this.reply(message, "❌ I am already in a voice channel.");
        player = await this.client.queue.create(message.guild, voiceChannel, message.channel);
        if (!player)
            return void this.reply(message, "❌ Failed to join the voice channel.");
        await this.reply(message, `✅ Successfully joined <#${voiceChannel.id}>.`);
    }
    // ─── NOW PLAYING ───
    async handleNowPlaying(message) {
        const player = this.client.queue.get(message.guild.id);
        const track = player ? await player.resolveCurrentTrack() : null;
        if (!player || !track)
            return void this.reply(message, "❌ No song is currently playing.");
        const data = await MetadataClient.fetch(track, this.client);
        const files = TrackUtils.playerFiles(message.channel);
        const embed = TrackUtils.buildEmbed(this.client, player, track, data, true, files.length > 0);
        await message.reply({
            embeds: [embed],
            files,
        }).catch(() => { });
    }
    // ─── QUEUE ───
    async handleQueue(message) {
        const player = this.client.queue.get(message.guild.id);
        if (!player || !player.current)
            return void this.reply(message, "❌ No song is currently playing.");
        const current = player.current;
        const currentTitle = TrackUtils.sanitizeText(current.info.title, 50);
        const lines = [`🎵 **Now Playing:** ${currentTitle}\n`];
        if (player.queue.length === 0) {
            lines.push("Queue is empty.");
        } else {
            const display = player.queue.slice(0, 10);
            display.forEach((t, i) => {
                const title = TrackUtils.sanitizeText(t.info.title, 45);
                const dur = this.client.utils.formatTime(t.info.length || 0);
                lines.push(`**${i + 1}.** ${title} | \`${dur}\``);
            });
            if (player.queue.length > 10)
                lines.push(`\n... and **${player.queue.length - 10}** more.`);
        }
        lines.push(`\n🔁 Loop: **${player.loop}** | 🔊 Volume: **${player.player.volume ?? 100}%**`);
        await this.reply(message, lines.join("\n"));
    }
    // ─── VOLUME ───
    async handleVolume(message, args) {
        const player = this.getPlayer(message);
        if (!player) return;
        const input = parseInt(args[0], 10);
        if (isNaN(input) || input < 10 || input > 200)
            return void this.reply(message, "❌ Please provide a volume between **10** and **200**.\nUsage: `@bot vol 50`");
        const vol = Math.max(10, Math.min(200, input));
        await player.player.setGlobalVolume(vol);
        await this.reply(message, `🔊 Volume set to **${vol}%**`);
    }
    // ─── SHUFFLE ───
    async handleShuffle(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (player.queue.length < 2)
            return void this.reply(message, "❌ Need at least 2 tracks in queue to shuffle.");
        player.toggleShuffle();
        await this.reply(message, "🔀 Queue shuffled!");
    }
    // ─── LOOP ───
    async handleLoop(message, args) {
        const player = this.getPlayer(message);
        if (!player) return;
        const mode = args[0]?.toLowerCase();
        const modes = ["off", "track", "queue"];
        if (!mode || !modes.includes(mode))
            return void this.reply(message, "❌ Usage: `@bot loop off/track/queue`");
        player.setLoop(mode === "track" ? "repeat" : mode);
        const labels = { off: "🔁 Loop disabled.", track: "🔂 Looping current track.", queue: "🔁 Looping entire queue." };
        await this.reply(message, labels[mode]);
    }
    // ─── AUTOPLAY ───
    async handleAutoplay(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (player.autoplay) {
            player.disableAutoplay();
            await this.reply(message, "📻 Autoplay has been disabled.");
        } else {
            player.enableAutoplay();
            await this.reply(message, "📻 Autoplay has been enabled.");
            const referenceTrack = player.current || player.previous || player.sessionHistory[player.sessionHistory.length - 1] || player.history[0];
            if (referenceTrack) {
                try {
                    await player.maintainAutoplayBuffer();
                    if (!(await player.resolveCurrentTrack()) && player.queue.length > 0) {
                        await player.play();
                    }
                } catch (error) {
                    this.client.logger.error("Autoplay Prefix Command Error:", error);
                }
            }
        }
    }
    // ─── PREVIOUS ───
    async handlePrevious(message) {
        const player = this.getPlayer(message);
        if (!player) return;
        if (!(await player.previousTrack(message.channel.id)))
            return void this.reply(message, "❌ No previous tracks available.");
        await this.reply(message, "⏮️ Playing previous track.");
    }
    // ─── HELP ───
    async sendHelp(message) {
        const prefix = `@${this.client.user.username}`;
        const lines = [
            `### 🎵 ${this.client.user.username} - Mention Commands`,
            ``,
            `**Music:**`,
            `\`${prefix} p <song>\` — Play a song`,
            `\`${prefix} pause\` — Pause`,
            `\`${prefix} resume\` — Resume`,
            `\`${prefix} skip\` — Skip track`,
            `\`${prefix} prev\` — Previous track`,
            `\`${prefix} stop\` — Stop music & clear queue`,
            `\`${prefix} join\` — Join voice channel`,
            `\`${prefix} dc\` — Disconnect from voice channel`,
            `\`${prefix} np\` — Now playing`,
            `\`${prefix} q\` — View queue`,
            `\`${prefix} vol <10-200>\` — Set volume`,
            `\`${prefix} shuffle\` — Shuffle queue`,
            `\`${prefix} loop <off/track/queue>\` — Set loop mode`,
            `\`${prefix} autoplay\` — Toggle autoplay`,
            ``,
            `-# You can also use slash commands like /play, /skip, etc.`,
        ];
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(t => t.setContent(lines.join("\n")));
        await message.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        }).catch(() => { });
    }
    // ─── HELPERS ───
    getPlayer(message) {
        const member = message.member;
        if (!member?.voice?.channel) {
            this.reply(message, "❌ You must be in a voice channel.");
            return null;
        }
        const player = this.client.queue.get(message.guild.id);
        if (!player || !player.current) {
            this.reply(message, "❌ No song is currently playing.");
            return null;
        }
        return player;
    }
    async reply(message, content) {
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(t => t.setContent(content));
        await message.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        }).catch(() => { });
    }
}
