import { Event } from "../../structures/index.js";
export default class QueueEnd extends Event {
    constructor(client, file) {
        super(client, file, { name: "queueEnd" });
    }
    async run(_player, _track, dispatcher) {
        await dispatcher.clearMessages();
        if (dispatcher.current || dispatcher.isDestroying)
            return;
        dispatcher.previous = null;
        dispatcher.consecutiveErrors = 0;
        this.client.utils.updateStatus(this.client);
        const stay = await this.client.db.get_247(dispatcher.guildId).catch(() => null);
        const is247 = Array.isArray(stay) ? stay.length > 0 : Boolean(stay?.voiceId);
        if (is247) {
            dispatcher.setAutoplaySuppressed(false);
            dispatcher.clearIdleDisconnectTimer();
            return;
        }
        const humans = dispatcher.getHumanCount();
        dispatcher.setAutoplaySuppressed(humans === 0);
        if (humans === 0)
            dispatcher.scheduleIdleDisconnect(30_000);
        else
            dispatcher.clearIdleDisconnectTimer();
    }
}
