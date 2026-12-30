export default class Context {
    ctx;
    interaction;
    client;
    id;
    channelId;
    author;
    channel;
    guild;
    createdAt;
    createdTimestamp;
    member;
    args = [];
    msg = null;
    constructor(ctx, args) {
        this.ctx = ctx;
        this.interaction = ctx;
        this.client = ctx.client;
        this.id = ctx.id;
        this.channelId = ctx.channelId;
        this.author = ctx.user;
        this.channel = ctx.channel;
        this.guild = ctx.guild;
        this.createdAt = ctx.createdAt;
        this.createdTimestamp = ctx.createdTimestamp;
        this.member = ctx.member;
        this.args = args.map(a => a.value);
    }
    async sendMessage(content) {
        try {
            if (this.interaction.replied || this.interaction.deferred) {
                this.msg = await this.interaction.editReply(content);
            }
            else {
                const payload = typeof content === "string" ? { content } : content;
                await this.interaction.reply(payload);
                this.msg = await this.interaction.fetchReply().catch(() => null);
            }
            return this.msg;
        }
        catch {
            return null;
        }
    }
    async editMessage(content) {
        try {
            this.msg = await this.interaction.editReply(content);
            return this.msg;
        }
        catch {
            return null;
        }
    }
    async sendDeferMessage() {
        try {
            if (this.interaction.deferred || this.interaction.replied)
                return this.msg;
            await this.interaction.deferReply();
            this.msg = await this.interaction.fetchReply().catch(() => null);
            return this.msg;
        }
        catch {
            return null;
        }
    }
    get deferred() {
        return this.interaction.deferred;
    }
}
