import { Command } from "../../structures/index.js";
import { ApplicationCommandOptionType, ContainerBuilder, MessageFlags } from "discord.js";
export default class Volume extends Command {
    constructor(client) {
        super(client, {
            name: "volume",
            description: "Increases, decreases, or sets the volume level",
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
                    name: "number",
                    description: "The volume you want to set (10-200)",
                    type: ApplicationCommandOptionType.Integer,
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
        if (!player?.player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("No active player found. Kindly play a song first."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const input = ctx.interaction.options.getInteger("number", true);
        const newVolume = Math.max(10, Math.min(200, input));
        let message = `Set the volume to ${newVolume}%.`;
        if (input < 10) {
            message = "Volume cannot be lower than 10%. Setting to minimum volume.\n" + message;
        }
        else if (input > 200) {
            message = "Volume cannot be higher than 200%. Setting to maximum volume.\n" + message;
        }
        await player.player.setGlobalVolume(newVolume);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent(message));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    autocomplete = async (interaction) => {
        const presetVolumes = [10, 25, 50, 75, 100, 125, 150, 175, 200];
        const focusedValue = interaction.options.getFocused();
        const filtered = presetVolumes.filter((choice) => choice.toString().startsWith(focusedValue.toString()));
        const value = Number.parseInt(focusedValue.toString(), 10);
        const responseOptions = filtered.length > 0
            ? filtered.map((choice) => ({ name: `${choice}%`, value: choice }))
            : [{ name: "Custom value between 10 and 200", value: !isNaN(value) ? value : 100 }];
        interaction.respond(responseOptions.slice(0, 25)).catch(() => { });
    };
}
