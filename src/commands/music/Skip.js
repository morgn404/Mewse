import { Command } from '../../structures/index.js';
import { ApplicationCommandOptionType, ContainerBuilder, MessageFlags } from 'discord.js';
import { TrackUtils } from '../../utils/TrackUtils.js';
export default class Skip extends Command {
    constructor(client) {
        super(client, {
            name: "skip",
            description: "Skips the current song or jumps to a specific position in the queue",
            category: 'music',
            cooldown: 3,
            player: {
                voice: true,
                dj: true,
            },
            permissions: {
                client: ['SendMessages', 'ViewChannel', 'EmbedLinks'],
                user: [],
            },
            options: [
                {
                    name: 'position',
                    description: 'Jump to a specific track position in the queue',
                    type: ApplicationCommandOptionType.Integer,
                    required: false,
                    autocomplete: true,
                },
            ],
        });
    }
    async run(client, ctx) {
        if (!ctx.guild || !ctx.channel || !ctx.interaction.isChatInputCommand())
            return;
        const player = client.queue.get(ctx.guild.id);
        const activeTrack = player ? await player.resolveCurrentTrack() : null;
        if (!player || !activeTrack) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.red)
                .addTextDisplayComponents(t => t.setContent('No song is currently playing.'));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const position = ctx.interaction.options.getInteger('position', false);
        if (position !== null) {
            await this.skipToPosition(client, ctx, player, position);
        }
        else {
            await this.skipCurrent(client, ctx, player, activeTrack);
        }
    }
    async skipToPosition(client, ctx, player, position) {
        if (position < 1 || position > player.queue.length) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.yellow)
                .addTextDisplayComponents(t => t.setContent(`Invalid position. Queue has ${player.queue.length} song${player.queue.length !== 1 ? 's' : ''}.`));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const targetTrack = player.queue[position - 1];
        if (!targetTrack)
            return;
        const title = TrackUtils.sanitizeText(targetTrack.info.title, 50);
        await player.skip(position, ctx.channel.id);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(t => t.setContent(`Skipped to position ${position}: **${title}**`));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    async skipCurrent(client, ctx, player, activeTrack) {
        if (player.queue.length === 0 && player.loop === "off" && !player.autoplay) {
            const container = new ContainerBuilder()
                .setAccentColor(client.color.yellow)
                .addTextDisplayComponents(t => t.setContent('No more tracks in queue to skip to.'));
            await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
            return;
        }
        const currentTitle = TrackUtils.sanitizeText(activeTrack.info.title, 50);
        await player.skip(1, ctx.channel.id);
        const container = new ContainerBuilder()
            .setAccentColor(client.color.green)
            .addTextDisplayComponents(t => t.setContent(`Skipped **${currentTitle}**`));
        await ctx.sendMessage({ components: [container], flags: MessageFlags.IsComponentsV2 });
    }
    autocomplete = async (interaction) => {
        if (!interaction.guildId)
            return;
        const player = this.client.queue.get(interaction.guildId);
        if (!player || player.queue.length === 0) {
            return interaction.respond([{ name: 'No songs in queue', value: 0 }]).catch(() => { });
        }
        const focusedValue = interaction.options.getFocused().toString().trim();
        const choices = this.getAutocompleteChoices(player, focusedValue);
        interaction.respond(choices).catch(() => { });
    };
    getAutocompleteChoices(player, focusedValue) {
        const createChoice = (track, index) => ({
            name: `${index + 1}. ${track.info.title.slice(0, 80)}`,
            value: index + 1
        });
        if (focusedValue === '') {
            return player.queue.slice(0, 25).map(createChoice);
        }
        const position = Number.parseInt(focusedValue, 10);
        if (!isNaN(position) && position > 0) {
            const startIndex = Math.max(0, Math.min(position - 1, player.queue.length - 25));
            const slice = player.queue.slice(startIndex, startIndex + 25);
            return slice.map((track, i) => createChoice(track, startIndex + i));
        }
        const query = focusedValue.toLowerCase();
        const matches = [];
        for (let i = 0; i < player.queue.length; i++) {
            if (matches.length >= 25)
                break;
            const track = player.queue[i];
            if (!track)
                continue;
            if (track.info.title.toLowerCase().includes(query)) {
                matches.push(createChoice(track, i));
            }
        }
        return matches.length > 0 ? matches : [{ name: 'No matching songs found', value: 0 }];
    }
}
