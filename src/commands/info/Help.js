import { ContainerBuilder, MessageFlags, ApplicationCommandOptionType } from "discord.js";
import { Command } from "../../structures/index.js";
import { getSocialButtons } from "../../utils/ButtonHelpers.js";
export default class Help extends Command {
    static commandCache = new Map();
    static isCached = false;
    constructor(client) {
        super(client, {
            name: "help",
            description: "Show all commands",
            category: "info",
            cooldown: 3,
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [],
        });
    }
    static async buildCommandCache(client) {
        if (Help.isCached)
            return;
        const commands = client.commands.filter((cmd) => cmd.category !== "dev");
        const categories = [...new Set([...commands.values()].map((cmd) => cmd.category))];
        for (const category of categories) {
            const categoryCommands = [...commands.values()]
                .filter((cmd) => cmd.category === category)
                .map((cmd) => {
                const subcommands = cmd.options?.filter((opt) => opt.type === ApplicationCommandOptionType.Subcommand);
                if (subcommands?.length) {
                    return subcommands
                        .map((sub) => client.cmd(cmd.name, sub.name))
                        .join(", ");
                }
                return client.cmd(cmd.name);
            })
                .filter(Boolean)
                .join(", ");
            if (categoryCommands) {
                Help.commandCache.set(category, categoryCommands);
            }
        }
        Help.isCached = client.commandIdCache.size > 0;
    }
    static capitalizeFirst(value) {
        return value.charAt(0).toUpperCase() + value.slice(1);
    }
    async run(client, ctx) {
        try {
            await Help.buildCommandCache(client);
            const container = new ContainerBuilder()
                .setAccentColor(client.color.main)
                .addTextDisplayComponents((text) => text.setContent(`### ${client.user.username} Help`))
                .addSeparatorComponents((sep) => sep)
                .addTextDisplayComponents((text) => text.setContent("All commands are listed here. Click a command to use it, or mention the app and type the command name.\n"));
            for (const [category, commands] of Help.commandCache) {
                container.addTextDisplayComponents((text) => text.setContent(`- **${Help.capitalizeFirst(category)} Commands**\n${commands}\n`));
            }
            container
                .addSeparatorComponents((sep) => sep)
                .addTextDisplayComponents((text) => text.setContent("-# Click any command to get started."))
                .addActionRowComponents(getSocialButtons(client.user.id));
            return ctx.sendMessage({
                components: [container],
                flags: MessageFlags.IsComponentsV2,
            });
        }
        catch (error) {
            return ctx.sendMessage({
                content: "An error occurred while loading the help menu.",
                flags: MessageFlags.Ephemeral,
            });
        }
    }
}
