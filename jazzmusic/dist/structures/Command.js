export default class Command {
    client;
    name;
    nameLocalizations;
    description;
    descriptionLocalizations;
    cooldown;
    player;
    permissions;
    options;
    category;
    constructor(client, options) {
        this.client = client;
        this.name = options.name;
        this.nameLocalizations = options.nameLocalizations;
        this.description = options.description || "No description provided";
        this.descriptionLocalizations = options.descriptionLocalizations;
        this.cooldown = options.cooldown || 3;
        this.player = {
            voice: options.player?.voice ?? false,
            dj: options.player?.dj ?? false,
        };
        this.permissions = {
            client: options.permissions?.client ?? ["SendMessages", "ViewChannel", "EmbedLinks"],
            user: options.permissions?.user ?? [],
        };
        this.options = options.options ?? [];
        this.category = options.category ?? "general";
    }
    listen(collector, event, handle) {
        collector.on(event, (...args) => {
            Promise.resolve().then(() => handle(...args)).catch(error => {
                this.client.logger.error(`/${this.name} ${event} failed:`, error);
            });
        });
    }
    async run(_client, _ctx, _args) {
        return Promise.resolve();
    }
    autocomplete;
}
