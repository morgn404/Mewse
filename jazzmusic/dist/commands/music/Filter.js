import { Command } from "../../structures/index.js";
import { ApplicationCommandOptionType, ContainerBuilder, MessageFlags } from "discord.js";
// Lavalink v4 / Shoukaku v4 filter payloads. Each preset is the full object
// passed to player.setFilters(). "off" clears all filters instead.
const FILTERS = {
    bassboost: {
        label: "Bass Boost",
        payload: {
            equalizer: [
                { band: 0, gain: 0.6 },
                { band: 1, gain: 0.55 },
                { band: 2, gain: 0.45 },
                { band: 3, gain: 0.3 },
                { band: 4, gain: 0.15 },
            ],
        },
    },
    nightcore: {
        label: "Nightcore",
        payload: { timescale: { speed: 1.2, pitch: 1.2, rate: 1 } },
    },
    vaporwave: {
        label: "Vaporwave",
        payload: {
            timescale: { speed: 0.85, pitch: 0.9, rate: 1 },
            equalizer: [
                { band: 0, gain: 0.2 },
                { band: 1, gain: 0.15 },
            ],
        },
    },
    "8d": {
        label: "8D",
        payload: { rotation: { rotationHz: 0.2 } },
    },
    karaoke: {
        label: "Karaoke",
        payload: { karaoke: { level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 } },
    },
    tremolo: {
        label: "Tremolo",
        payload: { tremolo: { frequency: 4, depth: 0.75 } },
    },
    treblebass: {
        label: "Treble + Bass",
        payload: {
            equalizer: [
                { band: 0, gain: 0.6 },
                { band: 1, gain: 0.5 },
                { band: 2, gain: 0.3 },
                { band: 11, gain: 0.3 },
                { band: 12, gain: 0.4 },
                { band: 13, gain: 0.5 },
            ],
        },
    },
};
const CHOICES = [
    ...Object.entries(FILTERS).map(([value, { label }]) => ({ name: label, value })),
    { name: "Off (clear filters)", value: "off" },
];
export default class Filter extends Command {
    constructor(client) {
        super(client, {
            name: "filter",
            description: "Apply an audio filter or equalizer preset to the current playback",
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
                    name: "preset",
                    description: "The filter preset to apply (use 'off' to clear)",
                    type: ApplicationCommandOptionType.String,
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
        if (!player?.player || !activeTrack) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("There is no track currently playing."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const preset = ctx.interaction.options.getString("preset", true).toLowerCase();
        try {
            if (preset === "off" || preset === "reset" || preset === "none") {
                await player.player.clearFilters();
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.green)
                    .addTextDisplayComponents(text => text.setContent("Filters cleared."));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            const filter = Object.hasOwn(FILTERS, preset) ? FILTERS[preset] : null;
            if (!filter) {
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.yellow)
                    .addTextDisplayComponents(text => text.setContent("Unknown filter preset. Use the autocomplete list."));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            await player.player.setFilters(filter.payload);
            const container = new ContainerBuilder()
                .setAccentColor(client.color.green)
                .addTextDisplayComponents(text => text.setContent(`Applied the **${filter.label}** filter. It may take a moment to take effect.`));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        catch (error) {
            client.logger.error("Filter command error:", error);
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("Failed to apply the filter. Please try again."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
    }
    autocomplete = async (interaction) => {
        const focused = interaction.options.getFocused().toString().toLowerCase();
        const filtered = focused
            ? CHOICES.filter(c => c.value.includes(focused) || c.name.toLowerCase().includes(focused))
            : CHOICES;
        await interaction.respond(filtered.slice(0, 25)).catch(() => { });
    };
}
