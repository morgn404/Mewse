import { ContainerBuilder, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
import { Utils } from "../../utils/Utils.js";
export default class Status extends Command {
    constructor(client) {
        super(client, {
            name: "status",
            description: "Show app stats",
            category: "info",
            cooldown: 3,
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [],
        });
    }
    async getStats(client) {
        if (!client.shard) {
            return {
                totalGuilds: client.guilds.cache.size,
                totalMembers: client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0),
            };
        }
        try {
            const results = await client.shard.broadcastEval((c) => ({
                guilds: c.guilds.cache.size,
                members: c.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0),
            }));
            return {
                totalGuilds: results.reduce((acc, r) => acc + r.guilds, 0),
                totalMembers: results.reduce((acc, r) => acc + r.members, 0),
            };
        }
        catch {
            return {
                totalGuilds: client.guilds.cache.size,
                totalMembers: client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0),
            };
        }
    }
    async run(client, ctx) {
        try {
            await ctx.sendDeferMessage();
            const stats = await this.getStats(client);
            const lastRestart = Math.floor((Date.now() - (client.uptime || 0)) / 1000);
            const container = new ContainerBuilder()
                .setAccentColor(client.color.main)
                .addTextDisplayComponents((t) => t.setContent(`### ${client.user?.username} Stats`))
                .addSeparatorComponents((s) => s)
                .addTextDisplayComponents((t) => t.setContent(`> Servers: \`${Utils.formatNumber(stats.totalGuilds)}\`\n> Members: \`${Utils.formatNumber(stats.totalMembers)}\``))
                .addSeparatorComponents((s) => s)
                .addTextDisplayComponents((t) => t.setContent(`> Ping: \`${Math.round(client.ws.ping)}ms\`\n> Last Restart: <t:${lastRestart}:R>`))
                .addSeparatorComponents((s) => s)
                .addTextDisplayComponents((t) => t.setContent(client.musicReady ? "-# Connected to Lavalink." : "-# Music unavailable. Waiting for Lavalink."));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        catch {
            await ctx.sendMessage({ content: "Error loading stats.", flags: MessageFlags.Ephemeral });
        }
    }
}
