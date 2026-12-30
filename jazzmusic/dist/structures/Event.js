export default class Event {
    client;
    one;
    file;
    name;
    constructor(client, file, options) {
        this.client = client;
        this.file = file;
        this.name = options.name;
        this.one = options.one ?? false;
    }
    async run(..._args) {
        return Promise.resolve();
    }
}
