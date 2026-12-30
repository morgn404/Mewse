import { Events } from "discord.js";
import { Event } from "../../structures/index.js";
export default class GuildDataDelete extends Event {
    constructor(client, file) {
        super(client, file, {
            name: Events.GuildDelete,
        });
    }
    async run(guild) {
        if (!guild?.id || !guild.available)
            return;
        try {
            this.client.guildCache.delete(guild.id);
            const dispatcher = this.client.queue.get(guild.id);
            if (dispatcher && !dispatcher.isDestroying) {
                await dispatcher.destroy().catch(() => null);
            }
            await this.client.db.deleteGuildData(guild.id);
        }
        catch (error) {
            this.client.logger.error(`Failed to clean up data for guild ${guild.name ?? "Unknown"} (${guild.id})`, error);
        }
    }
}
