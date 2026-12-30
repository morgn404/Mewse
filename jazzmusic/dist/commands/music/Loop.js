import { voiceError, djError } from "../../utils/PlayerPermissions.js";
import { ApplicationCommandOptionType, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags, ContainerBuilder } from "discord.js";
import { Command } from "../../structures/index.js";
export default class Loop extends Command {
    constructor(client) {
        super(client, {
            name: "loop",
            description: "Loop the current song or the whole queue, or turn looping off",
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
                    name: "mode",
                    description: "Choose the loop mode",
                    type: ApplicationCommandOptionType.String,
                    required: false,
                    choices: [
                        { name: "Track", value: "track" },
                        { name: "Queue", value: "queue" },
                        { name: "Off", value: "off" },
                    ],
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild)
            return;
        const player = client.queue.get(ctx.guild.id);
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player || !activeTrack) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("There is no music playing."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        if (!ctx.interaction.isChatInputCommand())
            return;
        const mode = ctx.interaction.options.getString("mode");
        if (!mode) {
            return this.showLoopInterface(ctx, player);
        }
        return this.executeLoopChange(ctx, player, mode);
    }
    async executeLoopChange(ctx, player, mode, buttonInteraction) {
        if (mode === "queue" && player.queue.length === 0) {
            const message = "The queue is empty, so queue loop cannot be enabled.";
            if (buttonInteraction) {
                return await buttonInteraction.followUp({ content: message, flags: MessageFlags.Ephemeral });
            }
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents(text => text.setContent(message));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const targetLoopState = mode === "track" ? "repeat" : mode;
        if (player.loop === targetLoopState) {
            const message = `Loop mode is already set to **${mode}**.`;
            if (buttonInteraction) {
                return await buttonInteraction.followUp({ content: message, flags: MessageFlags.Ephemeral });
            }
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.main)
                .addTextDisplayComponents(text => text.setContent(message));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        player.setLoop(targetLoopState);
        if (buttonInteraction && buttonInteraction.channelId && player.channelId !== buttonInteraction.channelId) {
            player.updateChannelId(buttonInteraction.channelId);
        }
        else if (!buttonInteraction && ctx.channel && player.channelId !== ctx.channel.id) {
            player.updateChannelId(ctx.channel.id);
        }
        if (buttonInteraction) {
            const { container, row } = this.buildInterfaceComponents(player);
            return await buttonInteraction.editReply({ components: [container, row], flags: MessageFlags.IsComponentsV2 });
        }
        else {
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.green)
                .addTextDisplayComponents(text => text.setContent(`Loop mode has been set to **${mode}**.`));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
    }
    buildInterfaceComponents(player) {
        const isQueueEmpty = player.queue.length === 0;
        const bodyContent = `**Queue Loop**\n` +
            (isQueueEmpty ? "> Queue is empty - cannot enable queue loop" : "> Repeats the entire queue continuously") + `\n\n` +
            `**Track Loop**\n` +
            `> Repeats the current track continuously\n\n` +
            `**No Loop**\n` +
            `> Play tracks normally without repeating`;
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.main)
            .addTextDisplayComponents(text => text.setContent("### Loop Settings"))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent(bodyContent))
            .addSeparatorComponents(sep => sep)
            .addTextDisplayComponents(text => text.setContent("-# Click a button to change the loop mode"));
        const row = new ActionRowBuilder().addComponents(this.createButton("queue", player), this.createButton("track", player), this.createButton("off", player));
        return { container, row };
    }
    createButton(mode, player) {
        const internalMode = mode === "track" ? "repeat" : mode;
        const isActive = player.loop === internalMode;
        const labels = {
            queue: isActive ? "Queue Loop (Enabled)" : "Queue Loop",
            track: isActive ? "Track Loop (Enabled)" : "Track Loop",
            off: isActive ? "Loop Disabled (Enabled)" : "Loop Disabled"
        };
        return new ButtonBuilder()
            .setCustomId(`loop_${mode}`)
            .setLabel(labels[mode])
            .setStyle(isActive ? ButtonStyle.Success : ButtonStyle.Primary)
            .setDisabled(mode === "queue" && player.queue.length === 0);
    }
    async showLoopInterface(ctx, player) {
        const { container, row } = this.buildInterfaceComponents(player);
        if (ctx.channel && player.channelId !== ctx.channel.id) {
            player.updateChannelId(ctx.channel.id);
        }
        const message = await ctx.sendMessage({
            components: [container, row],
            flags: MessageFlags.IsComponentsV2
        });
        if (!message)
            return;
        const collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 120000
        });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({
                    content: "This command interaction is not for you.",
                    flags: MessageFlags.Ephemeral
                }).catch(() => { });
                return;
            }
            const error = voiceError(this.client, interaction.guild, interaction.member)
                ?? await djError(this.client, interaction.guild, interaction.member);
            if (error)
                return interaction.reply({ content: error, flags: MessageFlags.Ephemeral });
            await interaction.deferUpdate();
            if (!ctx.guild) {
                collector.stop();
                return;
            }
            const currentPlayer = this.client.queue.get(ctx.guild.id);
            const currentTrack = currentPlayer ? await currentPlayer.resolveCurrentTrack() : null;
            if (!currentPlayer || !currentTrack) {
                const endedContainer = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents(text => text.setContent("There is no music playing anymore."));
                await interaction.editReply({ components: [endedContainer], flags: MessageFlags.IsComponentsV2 });
                collector.stop();
                return;
            }
            const mode = interaction.customId.split("_")[1];
            await this.executeLoopChange(ctx, currentPlayer, mode, interaction);
        });
        this.listen(collector, "end", async (_, reason) => {
            if (reason === "time" && message.editable) {
                if (!ctx.guild)
                    return;
                const finalPlayer = this.client.queue.get(ctx.guild.id);
                if (!finalPlayer) {
                    const endedContainer = new ContainerBuilder()
                        .setAccentColor(this.client.color.red)
                        .addTextDisplayComponents(text => text.setContent("The music session has ended."));
                    await message.edit({ components: [endedContainer], flags: MessageFlags.IsComponentsV2 });
                    return;
                }
                const { container, row } = this.buildInterfaceComponents(finalPlayer);
                const disabledRow = new ActionRowBuilder().addComponents(...row.components.map(button => button.setDisabled(true)));
                await message.edit({ components: [container, disabledRow], flags: MessageFlags.IsComponentsV2 });
            }
        });
    }
}
