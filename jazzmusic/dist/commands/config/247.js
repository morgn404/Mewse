import { ContainerBuilder, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
export default class _247 extends Command {
    constructor(client) {
        super(client, {
            name: "247",
            description: "Toggle the app to stay in the voice channel 24/7",
            category: "config",
            cooldown: 3,
            player: {
                voice: true,
                dj: true,
            },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: ["ManageGuild"],
            },
            options: [],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild)
            return;
        await ctx.interaction.deferReply();
        const guildId = ctx.guild.id;
        const data = await client.db.get_247(guildId);
        if (data) {
            await client.db.delete_247(guildId);
            const container = new ContainerBuilder()
                .setAccentColor(client.color.green)
                .addTextDisplayComponents(text => text.setContent("24/7 has been disabled."));
            return await ctx.sendMessage({
                components: [container],
                flags: MessageFlags.IsComponentsV2,
            });
        }
        const member = ctx.member;
        const voiceChannel = member.voice.channel;
        if (!client.queue.has(guildId) && !await client.queue.create(ctx.guild, voiceChannel, ctx.channel))
            return ctx.sendMessage("I couldn't join the voice channel. 24/7 was not enabled.");
        await client.db.set_247(guildId, ctx.channel.id, voiceChannel.id);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent("24/7 has been enabled."));
        return await ctx.sendMessage({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        });
    }
}
