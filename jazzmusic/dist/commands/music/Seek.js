import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
import { Utils } from "../../utils/Utils.js";
export default class Seek extends Command {
    constructor(client) {
        super(client, {
            name: "seek",
            description: "Seeks to a specific time position in the current song",
            category: "music",
            cooldown: 3,
            player: {
                voice: true,
                dj: true,
            },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [
                {
                    name: "position",
                    description: "Time to seek to (e.g., 2m, +30s, 1:30)",
                    type: 3,
                    required: true,
                    autocomplete: true,
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.interaction.isChatInputCommand())
            return;
        const player = client.queue.get(ctx.guild.id);
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player || !activeTrack) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("There is no track currently playing."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (activeTrack.info.isSeekable === false) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("This track is not seekable."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const timeInput = ctx.interaction.options.getString("position", true).trim();
        let targetTime = Utils.parseTime(timeInput);
        if (!Number.isFinite(targetTime))
            return ctx.sendMessage("Enter a time such as 1:30, 90s or -10s.");
        const isRelative = timeInput.startsWith("+") || timeInput.startsWith("-");
        if (isRelative) {
            targetTime = player.player.position + targetTime;
        }
        if (targetTime < 0)
            targetTime = 0;
        const trackLength = Number.isFinite(activeTrack.info.length) ? activeTrack.info.length : 0;
        if (trackLength <= 0) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("Unable to seek this track right now."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (targetTime >= trackLength) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent(`Cannot seek to or beyond the song duration of ${Utils.formatTime(trackLength)}.`));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        await player.seek(targetTime);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Seeked to ${Utils.formatTime(targetTime)}`));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    autocomplete = async (interaction) => {
        const guildId = interaction.guildId;
        const player = guildId ? this.client.queue.get(guildId) : null;
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!activeTrack) {
            await interaction.respond([{ name: "Please play a song before seeking.", value: "0s" }]).catch(() => { });
            return;
        }
        const focusedValue = interaction.options.getFocused();
        const suggestions = [];
        if (!focusedValue) {
            suggestions.push({ name: "+30s (Forward 30s)", value: "+30s" }, { name: "-10s (Rewind 10s)", value: "-10s" }, { name: "1:00 (Jump to 1m)", value: "1:00" }, { name: "2m 30s", value: "2m 30s" });
        }
        else {
            const num = Number.parseInt(focusedValue, 10);
            if (!isNaN(num)) {
                suggestions.push({ name: `${num}s`, value: `${num}s` }, { name: `${num}m`, value: `${num}m` }, { name: `+${num}s`, value: `+${num}s` }, { name: `-${num}s`, value: `-${num}s` });
            }
        }
        interaction.respond(suggestions.slice(0, 25)).catch(() => { });
    };
}
