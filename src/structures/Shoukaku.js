import { Connectors, Constants, Shoukaku } from "shoukaku";
import Logger from "../utils/Logger.js";
const logger = new Logger();
export default class ShoukakuClient extends Shoukaku {
    client;
    restore247InProgress = false;
    reconnectInfo = new Map();
    reconnectTimers = new Map();
    constructor(client, nodes) {
        super(new Connectors.DiscordJS(client), nodes, {
            moveOnDisconnect: false,
            resume: false,
            resumeByLibrary: true,
            reconnectTries: 1,
            reconnectInterval: 1,
            restTimeout: 60,
            userAgent: "Mewse",
        });
        this.client = client;
        this.setupEventListeners();
    }
    emit(event, ...args) {
        if (event === "error" && this.listenerCount("error") === 0)
            return false;
        return super.emit(event, ...args);
    }
    addNode(options) {
        super.addNode(options);
        const node = this.nodes.get(options.name);
        if (!node)
            return;
        node.removeAllListeners("disconnect");
        node.once("disconnect", () => {
            this.updateAvailability();
            this.migrateOrDestroyPlayers(options.name).catch((err) => {
                logger.error(`Migration error during node disconnect: ${err instanceof Error ? err.message : String(err)}`);
            });
            const existingTimer = this.reconnectTimers.get(options.name);
            if (existingTimer)
                clearTimeout(existingTimer);
            const attempts = this.reconnectInfo.get(options.name)?.attempts ?? 0;
            const delay = Math.min(5000 * 2 ** Math.max(0, attempts - 1), 300_000);
            const timer = setTimeout(() => {
                this.reconnectTimers.delete(options.name);
                this.removeNode(options.name);
                this.addNode(options);
            }, delay);
            this.reconnectTimers.set(options.name, timer);
        });
    }
    async leaveVoiceChannelLocal(guildId) {
        this.connections.get(guildId)?.disconnect();
        this.connections.delete(guildId);
        const player = this.players.get(guildId);
        if (player) {
            await player.destroy().catch(() => { });
            player.clean();
            this.players.delete(guildId);
        }
    }
    setupEventListeners() {
        this.on("ready", (name) => {
            logger.info(`Lavalink node ${name} connected successfully`);
            this.reconnectInfo.delete(name);
            this.updateAvailability();
        });
        this.on("error", (name, error) => {
            const msg = error instanceof Error ? error.message : String(error ?? "");
            if (msg)
                logger.debug(`Lavalink node ${name} error: ${msg}`);
        });
        this.on("reconnecting", (name) => {
            const now = Date.now();
            const state = this.reconnectInfo.get(name) ?? { attempts: 0, lastLogAt: 0 };
            state.attempts++;
            if (state.attempts <= 3 || now - state.lastLogAt >= 15_000) {
                state.lastLogAt = now;
                logger.warn(`Lavalink node ${name} reconnecting (attempt ${state.attempts})`);
            }
            this.reconnectInfo.set(name, state);
        });
        this.on("close", () => {
            // Shoukaku sets DISCONNECTING immediately after emitting close.
            queueMicrotask(() => this.updateAvailability());
        });
    }
    hasConnectedNodes() {
        return [...this.nodes.values()].some(n => n.state === Constants.State.CONNECTED);
    }
    async migrateOrDestroyPlayers(nodeName) {
        const affected = [...this.client.queue.values()].filter(d => d.node.name === nodeName && !d.isDestroying);
        if (affected.length === 0)
            return;
        const targetNode = [...this.nodes.values()].find(n => n.state === Constants.State.CONNECTED && n.name !== nodeName);
        if (!targetNode) {
            await Promise.allSettled(affected.map(d => d.destroy()));
            return;
        }
        await Promise.allSettled(affected.map(async (dispatcher) => {
            try {
                dispatcher.player.node = targetNode;
                await dispatcher.player.resume();
                logger.info(`Migrated player in guild ${dispatcher.guildId} to node ${targetNode.name}`);
            }
            catch (err) {
                logger.error(`Failed to migrate player in guild ${dispatcher.guildId}: ${err instanceof Error ? err.message : String(err)}`);
                await dispatcher.destroy().catch(() => { });
            }
        }));
    }
    updateAvailability() {
        const available = this.hasConnectedNodes();
        const was = this.client.musicReady;
        this.client.musicReady = available;
        if (available && !was)
            void this.restore247();
    }
    async restore247() {
        if (this.restore247InProgress)
            return;
        this.restore247InProgress = true;
        try {
            await this.reconnectPlayers();
        }
        finally {
            this.restore247InProgress = false;
        }
    }
    async reconnectPlayers() {
        try {
            const data = await this.client.db.get_247();
            if (!data)
                return;
            const entries = Array.isArray(data) ? data : [data];
            await Promise.allSettled(entries.map(entry => this.createPlayerConnection(entry).catch(err => logger.error(`Failed to restore 24/7 in guild ${entry.guildId}: ${err instanceof Error ? err.message : String(err)}`))));
        }
        catch (error) {
            logger.error(`Failed to fetch 24/7 data: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    async createPlayerConnection(entry) {
        const guild = this.client.guilds.cache.get(entry.guildId);
        if (!guild)
            return;
        const channel = guild.channels.cache.get(entry.textId);
        const vc = guild.channels.cache.get(entry.voiceId);
        if (!channel?.isTextBased() || channel.isVoiceBased())
            return;
        if (!vc?.isVoiceBased())
            return;
        if (this.client.queue.get(guild.id))
            return;
        const dispatcher = await this.client.queue.create(guild, vc, channel);
        if (!dispatcher)
            throw new Error("Could not join the saved voice channel.");
        logger.info(`Reconnected 24/7 player in ${guild.name}`);
    }
    cleanup() {
        for (const timer of this.reconnectTimers.values())
            clearTimeout(timer);
        this.reconnectTimers.clear();
        this.reconnectInfo.clear();
        this.restore247InProgress = false;
        this.removeAllListeners();
    }
}
