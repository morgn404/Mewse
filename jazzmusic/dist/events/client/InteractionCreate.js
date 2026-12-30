import { canManage, djError } from "../../utils/PlayerPermissions.js";
import { PermissionsBitField, DiscordAPIError, ContainerBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, } from "discord.js";
import { Event, Context } from "../../structures/index.js";
export default class InteractionCreate extends Event {
    static COOLDOWN_CLEANUP_INTERVAL_MS = 60_000;
    static MAX_COOLDOWN_ENTRIES = 10_000;
    cooldowns = new Map();
    lastCooldownCleanupAt = 0;
    constructor(client, file) {
        super(client, file, { name: "interactionCreate" });
    }
    async run(interaction) {
        if (!interaction.inCachedGuild() || !interaction.channel) {
            if (interaction.isRepliable()) {
                await this.safeReply(interaction, "This command can only be used in servers.", true);
            }
            return;
        }
        if (interaction.isAutocomplete())
            return this.handleAutocomplete(interaction);
        if (interaction.isChatInputCommand())
            return this.handleCommand(interaction);
    }
    async handleAutocomplete(interaction) {
        const command = this.client.commands.get(interaction.commandName);
        if (!command?.autocomplete)
            return;
        try {
            await command.autocomplete(interaction);
        }
        catch (err) {
            this.client.logger.error(`Autocomplete Error[${interaction.commandName}]:`, err);
        }
    }
    async handleCommand(interaction) {
        const command = this.client.commands.get(interaction.commandName);
        if (!command)
            return;
        const key = `${interaction.user.id}:${command.name}`;
        const now = Date.now();
        const cooldownMs = (command.cooldown ?? 3) * 1000;
        const expiresAt = this.cooldowns.get(key);
        if (expiresAt && now < expiresAt) {
            const remaining = Math.ceil((expiresAt - now) / 1000);
            return void this.safeReply(interaction, `Please wait ${remaining}s before reusing this command.`, true);
        }
        this.cleanupCooldowns(now);
        if (command.player?.voice && !this.client.musicReady) {
            return void this.safeReply(interaction, "Music services are currently unavailable.", true);
        }
        const permResult = await this.checkPermissions(interaction, command);
        if (permResult.status === "failed") {
            return void this.safeReply(interaction, permResult.reason, true);
        }
        if (permResult.status === "different_vc") {
            const { botVoice, userVoice } = permResult;
            const container = new ContainerBuilder()
                .setAccentColor(this.client.color.red)
                .addTextDisplayComponents((t) => t.setContent(`I am already active in <#${botVoice}>. Want me to reconnect here and continue?`))
                .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder()
                .setCustomId("RECONNECT_AND_CONTINUE")
                .setLabel("Reconnect & Continue")
                .setStyle(ButtonStyle.Success)));
            await interaction.reply({
                components: [container],
                flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
            });
            const response = await interaction.fetchReply();
            let confirmation;
            try {
                confirmation = await response.awaitMessageComponent({
                    filter: (i) => i.user.id === interaction.user.id && i.customId === "RECONNECT_AND_CONTINUE",
                    time: 15_000,
                    componentType: ComponentType.Button,
                });
                const dispatcher = this.client.queue.get(interaction.guildId);
                const botMember = interaction.guild.members.me;
                if (!dispatcher || !botMember || botMember.voice.channelId !== botVoice ||
                    confirmation.member.voice.channelId !== userVoice || !canManage(interaction.guild, confirmation.member))
                    throw new Error("Voice state changed");
                await confirmation.deferUpdate();
                await botMember.voice.setChannel(userVoice);
                dispatcher.updateVoiceChannelId(userVoice);
                dispatcher.updateChannelId(interaction.channelId);
                const doneContainer = new ContainerBuilder()
                    .setAccentColor(this.client.color.main)
                    .addTextDisplayComponents((t) => t.setContent(`Reconnected to <#${userVoice}>. Please run ${this.client.cmd(command.name)} again to continue.`));
                await confirmation.editReply({ components: [doneContainer] });
            }
            catch {
                const timeoutContainer = new ContainerBuilder()
                    .setAccentColor(this.client.color.red)
                    .addTextDisplayComponents((t) => t.setContent(`I am already active in <#${botVoice}>. Command execution cancelled.`));
                return void interaction.editReply({ components: [timeoutContainer] }).catch(() => { });
            }
            return;
        }
        this.cooldowns.set(key, now + cooldownMs);
        try {
            const ctx = new Context(interaction, [...interaction.options.data]);
            await command.run(this.client, ctx, ctx.args);
        }
        catch (err) {
            if (err instanceof DiscordAPIError)
                return;
            this.client.logger.error(`Command Error[${command.name}]:`, err);
            await this.safeReply(interaction, "An internal error occurred while executing this command.", true);
        }
    }
    cleanupCooldowns(now) {
        if (now - this.lastCooldownCleanupAt < InteractionCreate.COOLDOWN_CLEANUP_INTERVAL_MS && this.cooldowns.size <= InteractionCreate.MAX_COOLDOWN_ENTRIES)
            return;
        this.lastCooldownCleanupAt = now;
        for (const [k, exp] of this.cooldowns) {
            if (exp <= now)
                this.cooldowns.delete(k);
        }
        if (this.cooldowns.size > InteractionCreate.MAX_COOLDOWN_ENTRIES) {
            this.cooldowns.clear();
        }
    }
    async checkPermissions(interaction, command) {
        const member = interaction.member;
        const botMember = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
        const channel = interaction.channel;
        if (!channel || !("permissionsFor" in channel))
            return { status: "failed", reason: "Channel access error." };
        const botPerms = channel.permissionsFor(botMember);
        if (!botPerms)
            return { status: "failed", reason: "Permission calculation error." };
        const requiredBotPerms = new PermissionsBitField([
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
            ...(command.permissions?.client || []).filter(p => p !== "Connect" && p !== "Speak"),
        ]);
        if (!botPerms.has(requiredBotPerms)) {
            const missing = botPerms
                .missing(requiredBotPerms)
                .map((permission) => `**${permission}**`)
                .join(", ");
            return { status: "failed", reason: `Missing permissions: ${missing}.` };
        }
        if (command.permissions?.user?.length) {
            const userPerms = command.permissions.user;
            if (!member.permissions.has(userPerms)) {
                return { status: "failed", reason: `You are missing: ${member.permissions.missing(userPerms).join(", ")}` };
            }
        }
        if (command.player?.dj) {
            const reason = await djError(this.client, interaction.guild, member);
            if (reason)
                return { status: "failed", reason };
        }
        if (command.player?.voice || (command.name === "playlist" && interaction.options.getSubcommand() === "load")) {
            const memberVoice = member.voice.channelId;
            if (!memberVoice)
                return { status: "failed", reason: "You must be in a voice channel." };
            const botVoice = botMember.voice.channelId ?? this.client.queue.get(interaction.guildId)?.voiceChannelId;
            if ((!botVoice || botVoice !== memberVoice) && !member.voice.channel?.permissionsFor(botMember)?.has(["ViewChannel", "Connect", "Speak"]))
                return { status: "failed", reason: "I need View Channel, Connect and Speak in your voice channel." };
            if (botVoice && botVoice !== memberVoice) {
                if (!canManage(interaction.guild, member))
                    return { status: "failed", reason: "You must be in my voice channel." };
                return { status: "different_vc", botVoice, userVoice: memberVoice };
            }
        }
        return { status: "passed" };
    }
    async safeReply(interaction, message, ephemeral) {
        if (!interaction.isRepliable())
            return;
        const container = new ContainerBuilder()
            .setAccentColor(this.client.color.red)
            .addTextDisplayComponents(t => t.setContent(message));
        const flags = ephemeral
            ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
            : MessageFlags.IsComponentsV2;
        const payload = { components: [container], flags };
        try {
            if (interaction.replied || interaction.deferred) {
                await interaction.editReply(payload);
            }
            else {
                await interaction.reply(payload);
            }
        }
        catch (err) {
            if (err instanceof DiscordAPIError)
                return;
            this.client.logger.error("Reply Error:", err);
        }
    }
}
