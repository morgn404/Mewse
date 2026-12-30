import { djError } from "./PlayerPermissions.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ContainerBuilder, PermissionsBitField, escapeMarkdown, } from "discord.js";
export const Emojis = {
    PREVIOUS_PLAYER: "⏮️",
    PREVIOUS_PAGINATION: "◀️",
    PLAY: "▶️",
    PAUSE: "⏸️",
    NEXT: "⏭️",
    HEART: "❤️",
    STOP: "⏹️",
    PAGINATION_NEXT: "▶️",
};
const buttonCooldowns = new Map();
const BUTTON_COOLDOWN_PRUNE_SIZE = 10_000;
const BUTTON_COOLDOWN_TTL_MS = 10 * 60_000;
function pruneButtonCooldowns(now) {
    if (buttonCooldowns.size < BUTTON_COOLDOWN_PRUNE_SIZE)
        return;
    const cutoff = now - BUTTON_COOLDOWN_TTL_MS;
    for (const [id, ts] of buttonCooldowns) {
        if (ts < cutoff)
            buttonCooldowns.delete(id);
    }
}
export function getButtons(player, isStream = false, isLiked = false) {
    const isPaused = player?.paused || false;
    const isShuffle = player?.shuffle || false;
    const isAutoplay = player?.autoplay || false;
    return [
        new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId("PREV_BUT")
            .setEmoji(Emojis.PREVIOUS_PLAYER)
            .setStyle(ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("PAUSE_BUT")
            .setEmoji(isPaused ? Emojis.PLAY : Emojis.PAUSE)
            .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("SKIP_BUT")
            .setEmoji(Emojis.NEXT)
            .setStyle(ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("FAVOURITE_BUT")
            .setEmoji(Emojis.HEART)
            .setStyle(isLiked ? ButtonStyle.Success : ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("STOP_BUT")
            .setEmoji(Emojis.STOP)
            .setStyle(ButtonStyle.Danger)),
        new ActionRowBuilder().addComponents(new ButtonBuilder()
            .setCustomId("SHUFFLE_BUT")
            .setEmoji("🔀")
            .setStyle(isShuffle ? ButtonStyle.Success : ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("AUTOPLAY_BUT")
            .setEmoji("📻")
            .setStyle(isAutoplay ? ButtonStyle.Success : ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("VOL_DOWN")
            .setEmoji("🔉")
            .setStyle(ButtonStyle.Secondary), new ButtonBuilder()
            .setCustomId("VOL_UP")
            .setEmoji("🔊")
            .setStyle(ButtonStyle.Secondary)),
    ];
}
export async function handlePlayerInteraction(interaction, player, client) {
    try {
        const now = Date.now();
        pruneButtonCooldowns(now);
        const lastUsed = buttonCooldowns.get(interaction.user.id) || 0;
        if (now - lastUsed < 2000) {
            return await interaction
                .reply({ content: "You're clicking too fast!", flags: MessageFlags.Ephemeral })
                .then(() => { });
        }
        buttonCooldowns.set(interaction.user.id, now);
        const member = interaction.member;
        const botId = client.user?.id;
        const botVoice = botId ? interaction.guild?.voiceStates.cache.get(botId)?.channelId : null;
        const memberVoice = member.voice.channelId;
        if (!botVoice || memberVoice !== botVoice) {
            const c = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents((t) => t.setContent("You must be in my voice channel."));
            return await interaction
                .reply({ components: [c], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral })
                .then(() => { });
        }
        const reason = await djError(client, interaction.guild, member);
        if (reason) {
            const c = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents((t) => t.setContent(reason));
            return await interaction
                .reply({ components: [c], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral })
                .then(() => { });
        }
        await interaction.deferUpdate();
        let res = null;
        const current = player.current;
        switch (interaction.customId) {
            case "PREV_BUT":
                if (!(await player.previousTrack(interaction.channelId))) {
                    res = "No previous tracks available.";
                }
                break;
            case "PAUSE_BUT":
                await player.pause(interaction.channelId);
                break;
            case "STOP_BUT":
                await player.stop();
                return;
            case "SKIP_BUT":
                if (current?.info.isStream) {
                    const hasUserQueuedTrack = player.queue.some((track) => !track.isAutoplay);
                    if (!hasUserQueuedTrack) {
                        res = "Live streams can be skipped only when a user-added track is queued.";
                        break;
                    }
                    await player.skip(1, interaction.channelId);
                }
                else if (player.queue.length === 0 && player.loop === "off" && !player.autoplay) {
                    res = "No more tracks in queue to skip to.";
                }
                else {
                    await player.skip(1, interaction.channelId);
                }
                break;
            case "SHUFFLE_BUT":
                player.toggleShuffle();
                res = player.shuffle ? "🔀 Shuffle enabled. Queue shuffled!" : "🔀 Shuffle disabled.";
                break;
            case "AUTOPLAY_BUT":
                if (player.autoplay) {
                    player.disableAutoplay();
                    res = "📻 Autoplay has been disabled.";
                }
                else {
                    player.enableAutoplay();
                    res = "📻 Autoplay has been enabled.";
                    const referenceTrack = player.current || player.previous || player.sessionHistory[player.sessionHistory.length - 1] || player.history[0];
                    if (referenceTrack) {
                        try {
                            await player.maintainAutoplayBuffer();
                            if (!(await player.resolveCurrentTrack()) && player.queue.length > 0) {
                                await player.play();
                            }
                        }
                        catch (error) {
                            client.logger.error("Autoplay Button Recommendation Error:", error);
                        }
                    }
                }
                break;
            case "FAVOURITE_BUT":
                if (current) {
                    const isLiked = await client.db.isTrackLiked(interaction.user.id, current).catch(() => false);
                    if (isLiked) {
                        await client.db.removeFromLikedSongs(interaction.user.id, current);
                        res = `**${escapeMarkdown(current.info.title)}** removed from favorites.`;
                    }
                    else {
                        const r = await client.db.addToLikedSongs(interaction.user.id, current);
                        if (r.success) {
                            const baseMsg = `**${escapeMarkdown(current.info.title)}** added to favorites.`;
                            res = r.replaced
                                ? `${baseMsg} Since the limit was reached, your oldest favorite was replaced.`
                                : baseMsg;
                        }
                        else if (r.alreadyExists) {
                            res = `**${escapeMarkdown(current.info.title)}** is already in your favorites.`;
                        }
                        else {
                            res = "Failed to add to favorites. Please try again later.";
                        }
                    }
                }
                else {
                    res = "No track is currently playing.";
                }
                break;
            case "VOL_DOWN": {
                const currentVol1 = player.player.volume ?? 100;
                const newVol1 = Math.max(10, currentVol1 - 10);
                await player.player.setGlobalVolume(newVol1);
                res = `🔉 Volume set to **${newVol1}%**`;
                break;
            }
            case "VOL_UP": {
                const currentVol2 = player.player.volume ?? 100;
                const newVol2 = Math.min(200, currentVol2 + 10);
                await player.player.setGlobalVolume(newVol2);
                res = `🔊 Volume set to **${newVol2}%**`;
                break;
            }
        }
        await player.updateAllMessages().catch((e) => client.logger.error("Player Update Error:", e));
        if (res) {
            const channel = interaction.channel;
            if (channel?.isTextBased() && "send" in channel && typeof channel.send === "function") {
                const c = new ContainerBuilder()
                    .setAccentColor(client.color.main)
                    .addTextDisplayComponents((t) => t.setContent(res));
                const m = await channel
                    .send({ components: [c], flags: MessageFlags.IsComponentsV2 })
                    .catch(() => null);
                if (m) {
                    const deleteTimer = setTimeout(() => m.delete().catch(() => { }), 3000);
                    deleteTimer.unref();
                }
            }
        }
    }
    catch (err) {
        client.logger.error("handlePlayerInteraction Error:", err);
    }
}
export function getPaginationButtons(currentPage, totalPages, prefix, prevEmoji = Emojis.PREVIOUS_PAGINATION, nextEmoji = Emojis.PAGINATION_NEXT, disabled = false) {
    const isFirstPage = currentPage === 1;
    const isLastPage = currentPage >= totalPages;
    return new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId(`${prefix}_${currentPage - 1}`)
        .setEmoji(prevEmoji)
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled || isFirstPage)
        .setLabel("Previous"), new ButtonBuilder()
        .setCustomId(`${prefix}_${currentPage + 1}`)
        .setEmoji(nextEmoji)
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled || isLastPage)
        .setLabel("Next"));
}
export function getSocialButtons(botId) {
    const permissions = PermissionsBitField.resolve(["ViewChannel", "SendMessages", "EmbedLinks",
        "AttachFiles", "ReadMessageHistory", "Connect", "Speak", "SendMessagesInThreads"]);
    return new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Website")
        .setURL("https://fluxnat.com"), new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Report")
        .setURL("https://forms.gle/pjWWdFJu69wAZcD39"), new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Top.gg")
        .setURL(`https://top.gg/bot/${botId}`), new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Invite")
        .setURL(`https://discord.com/oauth2/authorize?client_id=${botId}&permissions=${permissions}&integration_type=0&scope=bot+applications.commands`));
}
