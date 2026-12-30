import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Dj extends Command {
    constructor(client) {
        super(client, {
            name: "dj",
            description: "Manage the DJ mode and associated roles",
            category: "config",
            cooldown: 3,
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: ["ManageGuild"],
            },
            options: [
                {
                    name: "add",
                    description: "Add a DJ role",
                    type: 1,
                    options: [{ name: "role", description: "The DJ role to add", type: 8, required: true }]
                },
                {
                    name: "remove",
                    description: "Remove a DJ role",
                    type: 1,
                    options: [{ name: "role", description: "The DJ role to remove", type: 8, required: true }]
                },
                {
                    name: "clear",
                    description: "Clear all DJ roles and disable DJ mode",
                    type: 1
                },
                {
                    name: "toggle",
                    description: "Toggle the DJ mode",
                    type: 1,
                    options: [{ name: "enable", description: "Enable or disable the DJ mode", type: 5, required: true }]
                },
                {
                    name: "info",
                    description: "Display current DJ roles and status",
                    type: 1
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.interaction.isChatInputCommand() || !ctx.guild)
            return;
        const subCommand = ctx.interaction.options.getSubcommand();
        const guildId = ctx.guild.id;
        const djData = await client.db.getDj(guildId);
        const djMode = djData?.mode || false;
        switch (subCommand) {
            case "add": {
                const role = ctx.interaction.options.getRole("role", true);
                const currentRoles = await client.db.getRoles(guildId);
                if (currentRoles.some(r => r.roleId === role.id)) {
                    const container = new ContainerBuilder()
                        .setAccentColor(client.color.main)
                        .addTextDisplayComponents(text => text.setContent(`The DJ role <@&${role.id}> is already added.`));
                    return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
                await client.db.addRole(guildId, role.id);
                if (!djMode)
                    await client.db.setDj(guildId, true);
                client.updateGuildCache(guildId, {
                    djMode: true,
                    djRoles: [...currentRoles.map(r => r.roleId), role.id],
                });
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.green)
                    .addTextDisplayComponents(text => text.setContent(`The DJ role <@&${role.id}> has been added and DJ mode is now enabled.`));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            case "remove": {
                const role = ctx.interaction.options.getRole("role", true);
                const currentRoles = await client.db.getRoles(guildId);
                if (!currentRoles.some(r => r.roleId === role.id)) {
                    const container = new ContainerBuilder()
                        .setAccentColor(client.color.red)
                        .addTextDisplayComponents(text => text.setContent(`The DJ role <@&${role.id}> is not in the DJ list.`));
                    return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
                await client.db.removeRole(guildId, role.id);
                const remainingRoles = await client.db.getRoles(guildId);
                let message = `The DJ role <@&${role.id}> has been removed.`;
                if (remainingRoles.length === 0) {
                    await client.db.setDj(guildId, false);
                    message += " DJ mode has been disabled as no roles remain.";
                }
                client.updateGuildCache(guildId, {
                    djMode: djMode && remainingRoles.length > 0,
                    djRoles: remainingRoles.map(r => r.roleId),
                });
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.green)
                    .addTextDisplayComponents(text => text.setContent(message));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            case "clear": {
                const roles = await client.db.getRoles(guildId);
                if (roles.length === 0 && !djMode) {
                    const container = new ContainerBuilder()
                        .setAccentColor(client.color.main)
                        .addTextDisplayComponents(text => text.setContent("DJ mode is already disabled and no roles are set."));
                    return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
                await client.db.clearRoles(guildId);
                await client.db.setDj(guildId, false);
                client.updateGuildCache(guildId, { djMode: false, djRoles: [] });
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.green)
                    .addTextDisplayComponents(text => text.setContent("All DJ roles have been removed and DJ mode has been disabled."));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            case "toggle": {
                const enable = ctx.interaction.options.getBoolean("enable", true);
                const roles = await client.db.getRoles(guildId);
                if (enable && roles.length === 0) {
                    const container = new ContainerBuilder()
                        .setAccentColor(client.color.red)
                        .addTextDisplayComponents(text => text.setContent("Cannot enable DJ mode without any DJ roles. Add roles first using `/dj add`."));
                    return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
                if (djMode === enable) {
                    const container = new ContainerBuilder()
                        .setAccentColor(client.color.main)
                        .addTextDisplayComponents(text => text.setContent(`DJ mode is already ${enable ? "enabled" : "disabled"}.`));
                    return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
                }
                await client.db.setDj(guildId, enable);
                client.updateGuildCache(guildId, { djMode: enable, djRoles: roles.map(r => r.roleId) });
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.green)
                    .addTextDisplayComponents(text => text.setContent(`DJ mode has been ${enable ? "enabled" : "disabled"}.`));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
            case "info": {
                const roles = await client.db.getRoles(guildId);
                let infoDescription = `**DJ Mode:** \`${djMode ? "Enabled" : "Disabled"}\`\n\n`;
                infoDescription += roles.length === 0
                    ? "No DJ roles have been set."
                    : "**Current DJ Roles:**\n" + roles.map(r => `<@&${r.roleId}>`).join("\n");
                const container = new ContainerBuilder()
                    .setAccentColor(client.color.main)
                    .addTextDisplayComponents(text => text.setContent(infoDescription));
                return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            }
        }
    }
}
