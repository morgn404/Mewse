import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ApplicationCommandType, Client, Collection, Events, PermissionsBitField, REST, Routes, ContainerBuilder, GatewayIntentBits, Partials, MessageFlags, } from "discord.js";
import CONFIG from "../config.js";
import ServerData from "../database/DB.js";
import loadPlugins from "../plugin/index.js";
import { Utils } from "../utils/Utils.js";
import { getSocialButtons } from "../utils/ButtonHelpers.js";
import Logger from "../utils/Logger.js";
import { Queue, ShoukakuClient } from "./index.js";
import { color } from "../utils/Colors.js";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default class Jazzmusic extends Client {
    commands = new Collection();
    db = new ServerData(this);
    config = CONFIG;
    logger = new Logger();
    color = color;
    shoukaku;
    utils = Utils;
    queue = new Queue(this);
    guildCache = new Map();
    musicReady = false;
    loadedEvents = new Map();
    body = [];
    commandIdCache = new Map();
    isShuttingDown = false;
    mentionPayload = null;
    constructor() {
        super({
            shards: "auto",
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.GuildVoiceStates,
            ],
            partials: [Partials.Message, Partials.Channel, Partials.Reaction],
            allowedMentions: { parse: ["users"], repliedUser: false },
        });
        this.setMaxListeners(50);
        this.ws.setMaxListeners(50);
    }
    updateGuildCache(guildId, data) {
        const existing = this.guildCache.get(guildId);
        const timestamp = Date.now();
        if (existing) {
            Object.assign(existing, data, { timestamp });
        }
        else {
            this.guildCache.set(guildId, {
                djRoles: data.djRoles ?? [],
                djMode: data.djMode ?? false,
                timestamp,
            });
        }
    }
    cmd(name, subcommand) {
        const id = this.commandIdCache.get(name);
        if (!id)
            return `/${name}${subcommand ? ` ${subcommand}` : ""}`;
        return `</${name}${subcommand ? ` ${subcommand}` : ""}:${id}>`;
    }
    async start(token) {
        try {
            if (!Array.isArray(this.config.lavalink) || this.config.lavalink.length === 0) {
                throw new Error("No Lavalink nodes configured. Check lavalink.yml.");
            }
            await this.db.prisma.$connect();
            await this.db.prisma.$runCommandRaw({ ping: 1 });
            this.shoukaku = new ShoukakuClient(this, this.config.lavalink);
            this.setupHandlers();
            await Promise.all([this.loadCommands(), this.loadEvents()]);
            this.logger.info("Core systems loaded.");
            await loadPlugins(this);
            process.stdout.write("\n");
            await this.login(token || this.config.token);
        }
        catch (error) {
            this.logger.error("Startup failed:", error);
            process.exit(1);
        }
    }
    setupHandlers() {
        this.once(Events.ClientReady, async () => {
            if (this.config.applicationId && this.user.id !== this.config.applicationId) {
                this.logger.error("DISCORD_TOKEN belongs to a different application. Skipping registration.");
                return this.gracefulShutdown(1);
            }
            this.logger.info(`Logged in as ${this.user?.tag}`);
            this.logger.start(`Active on ${this.guilds.cache.size} guilds | ${this.shard?.count || 1} shard(s)`);
            process.stdout.write("\n");
            this.utils.updateStatus(this);
            await this.registerCommands();
            this.buildMentionPayload();
        });
        // Message mention commands are handled by events/client/MessageCreate.js
        this.on(Events.ShardReady, (id) => {
            this.logger.start(`Shard ${id} connected.`);
        });
        this.on(Events.Error, (error) => {
            this.logger.error("Discord client error:", error);
        });
        this.on(Events.ShardError, (error, shardId) => {
            this.logger.error(`Shard ${shardId} error:`, error);
        });
    }
    buildMentionPayload() {
        const container = new ContainerBuilder()
            .setAccentColor(this.color.main)
            .addTextDisplayComponents(t => t.setContent("### Hey there! Did you mention me?"))
            .addSeparatorComponents(s => s)
            .addTextDisplayComponents(t => t.setContent(`Use ${this.cmd("help")} to see all commands or ${this.cmd("play")} to play music.`))
            .addSeparatorComponents(s => s)
            .addTextDisplayComponents(t => t.setContent(`-# Thanks for inviting ${this.user?.username || "Mewse"}.`))
            .addActionRowComponents(row => {
            const socialButtons = getSocialButtons(this.user.id);
            return row.addComponents(...socialButtons.components);
        });
        this.mentionPayload = {
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        };
    }
    walkDir(base, subdir) {
        const dir = path.join(base, subdir);
        if (!fs.existsSync(dir))
            return [];
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter(f => f.isFile() && f.name.endsWith(".js"))
            .map(f => f.name);
    }
    getSubdirs(base) {
        if (!fs.existsSync(base))
            return [];
        return fs.readdirSync(base, { withFileTypes: true })
            .filter(d => d.isDirectory())
            .map(d => d.name);
    }
    async loadCommands() {
        const cmdPath = path.join(__dirname, "../commands");
        for (const dir of this.getSubdirs(cmdPath)) {
            for (const file of this.walkDir(cmdPath, dir)) {
                try {
                    const Mod = await import(`../commands/${dir}/${file}`);
                    const cmd = new Mod.default(this);
                    cmd.category = dir;
                    this.commands.set(cmd.name, cmd);
                    const userPermissions = cmd.permissions?.user ?? [];
                    this.body.push({
                        name: cmd.name,
                        description: cmd.description,
                        type: ApplicationCommandType.ChatInput,
                        options: cmd.options,
                        name_localizations: cmd.nameLocalizations,
                        description_localizations: cmd.descriptionLocalizations,
                        default_member_permissions: userPermissions.length
                            ? PermissionsBitField.resolve(userPermissions).toString()
                            : undefined,
                    });
                }
                catch (e) {
                    throw new Error(`Failed command ${dir}/${file}`, { cause: e });
                }
            }
        }
    }
    async registerCommands() {
        if (!this.body.length) {
            this.logger.warn("No commands to register.");
            return;
        }
        try {
            const rest = new REST({ version: "10" }).setToken(this.config.token);
            const res = await rest.put(Routes.applicationCommands(this.user.id), { body: this.body });
            res.forEach(c => this.commandIdCache.set(c.name, c.id));
            this.logger.info(`Registered ${res.length} commands.`);
        }
        catch (e) {
            this.logger.error("Command registration failed:", e);
        }
    }
    async loadEvents() {
        const evtPath = path.join(__dirname, "../events");
        for (const dir of this.getSubdirs(evtPath)) {
            for (const file of this.walkDir(evtPath, dir)) {
                try {
                    const Mod = await import(`../events/${dir}/${file}`);
                    const Evt = Mod.default || Mod;
                    const evt = new Evt(this, file);
                    if (!evt.name)
                        continue;
                    this.loadedEvents.set(`${dir}/${file}`, evt);
                    const exec = (...args) => {
                        Promise.resolve(evt.run(...args)).catch((e) => {
                            this.logger.error(`Event ${evt.name} error:`, e);
                        });
                    };
                    if (dir === "player") {
                        evt.one
                            ? this.shoukaku.once(evt.name, exec)
                            : this.shoukaku.on(evt.name, exec);
                    }
                    else {
                        evt.one
                            ? this.once(evt.name, exec)
                            : this.on(evt.name, exec);
                    }
                }
                catch (e) {
                    throw new Error(`Failed event ${dir}/${file}`, { cause: e });
                }
            }
        }
    }
    async gracefulShutdown(exitCode = 0) {
        if (this.isShuttingDown)
            return;
        this.isShuttingDown = true;
        this.logger.info("Graceful shutdown initiated...");
        this.queue.stopCleanup();
        await Promise.allSettled([...this.queue.values()].map(p => p.destroy()));
        for (const [, evt] of this.loadedEvents) {
            if (evt.onDestroy) {
                await Promise.resolve(evt.onDestroy()).catch((e) => {
                    this.logger.error("Error destroying event:", e);
                });
            }
        }
        if (this.shoukaku) {
            this.shoukaku.cleanup();
            this.shoukaku.removeAllListeners();
        }
        if (this.db?.close)
            await this.db.close().catch((e) => this.logger.error("DB close error:", e));
        this.removeAllListeners();
        this.destroy();
        setTimeout(() => process.exit(exitCode), 1000);
    }
}
