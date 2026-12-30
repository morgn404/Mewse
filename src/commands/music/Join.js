import { Command } from "../../structures/index.js";
import { ContainerBuilder, MessageFlags } from "discord.js";
export default class Join extends Command {
    constructor(client) {
        super(client, {
            name: "join",
            description: "Join the voice channel you are currently in",
            category: "music",
            cooldown: 3,
            player: {
                voice: true,
                dj: false,
            },
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks", "Connect", "Speak"],
                user: [],
            },
            options: [],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.channel)
            return;
        await ctx.interaction.deferReply();
        const member = ctx.member;
        const voiceChannel = member.voice.channel;
        if (!voiceChannel) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("You must be in a voice channel."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        let player = client.queue.get(ctx.guild.id) ?? null;
        if (player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.yellow)
                .addTextDisplayComponents(text => text.setContent("I am already in a voice channel."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        player = await client.queue.create(ctx.guild, voiceChannel, ctx.channel);
        if (!player) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(text => text.setContent("Failed to join the voice channel."));
            return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
        }
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(text => text.setContent(`Successfully joined <#${voiceChannel.id}>.`));
        return await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
}
