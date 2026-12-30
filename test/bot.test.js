import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PermissionsBitField, GatewayIntentBits } from "discord.js";
import yaml from "js-yaml";

Object.assign(process.env, {
    DISCORD_TOKEN: "offline",
    DATABASE_URL: "mongodb://127.0.0.1:27017/offline",
    NODE_ENV: "production",
    LAVALINK_URL: "lavalink:4141",
    LAVALINK_CONFIG_PATH: "",
    LAVALINK_PASSWORD: "offline",
});
const { Mewse, ShoukakuClient, Dispatcher, Queue } = await import("../src/structures/index.js");
const { default: TrackEnd } = await import("../src/events/player/TrackEnd.js");
const { default: MessageCreate } = await import("../src/events/client/MessageCreate.js");
const { default: InteractionCreate } = await import("../src/events/client/InteractionCreate.js");
const { getSocialButtons, getButtons } = await import("../src/utils/ButtonHelpers.js");
const { djError } = await import("../src/utils/PlayerPermissions.js");
const { TrackUtils } = await import("../src/utils/TrackUtils.js");
const { color } = await import("../src/utils/Colors.js");

function track(id) {
    return { encoded: id, info: { identifier: id, title: id, author: "artist", length: 10000,
        sourceName: "test", uri: "https://example.org/" + id, requester: { id: "user" }, isStream: false } };
}

function fixture() {
    const client = {
        queue: new Map(), guildCache: new Map(), color, user: { id: "bot" },
        config: { maxQueueSize: 3 }, shoukaku: new EventEmitter(), db: {},
        logger: { error() {}, debug() {}, info() {} }, utils: { updateStatus() {} },
        updateGuildCache(id, data) { this.guildCache.set(id, { ...data, timestamp: Date.now() }); },
    };
    const player = new EventEmitter();
    player.playTrack = async ({ track }) => { player.track = track.encoded; };
    const d = new Dispatcher({ client, player, guildId: "g", channelId: "text", voiceChannelId: "vc" });
    client.queue.set("g", d);
    const guild = { id: "g", ownerId: "owner", members: { me: { voice: { channelId: "vc" } } } };
    const member = { id: "user", permissions: new PermissionsBitField(), roles: { cache: new Map() },
        voice: { channelId: "vc", channel: { id: "vc", permissionsFor: () => new PermissionsBitField(["ViewChannel", "Connect", "Speak"]) } } };
    return { client, player, d, guild, member };
}

test("Compose, Lavalink and the bot agree on port, password and internal service name", () => {
    const read = file => yaml.load(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
    const { services } = read("docker-compose.yml");
    const config = read("deploy/application.yml");
    const base = read("lavalink.yml");
    assert.equal(services.mewse.environment.LAVALINK_URL, "lavalink:" + config.server.port);
    assert.equal(base.production.nodes[0].url, "127.0.0.1:" + config.server.port);
    assert.equal(config.lavalink.server.password, "${LAVALINK_PASSWORD}");
    assert.equal(config.lavalink.server.sources.soundcloud, false);
    assert.equal(config.plugins.soundy.enabled, true);
    assert.equal(config.plugins.lavasrc.providers[0], "scsearch:%QUERY%");
    assert.equal(services.mewse.environment.SEARCH_ENGINE, "${SEARCH_ENGINE:-scsearch}");
    assert.equal(config.logging.request.enabled, false);
    assert.equal(config.logging.request.includePayload, false);
    assert.equal(services.lavalink.environment.LAVALINK_PASSWORD, services.mewse.environment.LAVALINK_PASSWORD);
    assert.equal(services.lavalink.ports, undefined);
    assert.equal(services.lavalink.environment.DISCORD_TOKEN, undefined);
    assert.equal(services.mewse.depends_on.lavalink.condition, "service_healthy");
});

test("loads all command and event modules without Discord or MongoDB", async t => {
    const bot = new Mewse();
    t.after(async () => { bot.queue.stopCleanup(); await bot.db.close(); await bot.destroy(); });
    bot.shoukaku = new ShoukakuClient(bot, bot.config.lavalink);
    await Promise.all([bot.loadCommands(), bot.loadEvents()]);
    assert.equal(bot.commands.size, 31);
    assert.equal(bot.loadedEvents.size, 9);
    assert.equal(bot.body.length, bot.commands.size);
    assert.equal(bot.options.intents.has(GatewayIntentBits.MessageContent), false);
    assert.equal(bot.config.lavalink[0].url, "lavalink:4141");
    assert.equal(bot.config.lavalink[0].auth, "offline");
    for (const item of bot.body) {
        assert.match(item.name, /^[a-z0-9_-]{1,32}$/);
        assert.ok(item.description.length > 0 && item.description.length <= 100);
        for (const opt of item.options)
            if (opt.autocomplete) assert.equal(typeof bot.commands.get(item.name).autocomplete, "function");
    }
    const filter = bot.commands.get("filter");
    let presets;
    await filter.autocomplete({ options: { getFocused: () => "" }, respond: async data => { presets = data; } });
    assert.equal(presets[0].value, "bassboost");
    assert.equal(presets.length, 8);
});

test("invite uses the current bot, avoids Administrator and renders player controls", () => {
    const invite = new URL(getSocialButtons("1234").toJSON().components.at(-1).url);
    assert.equal(invite.searchParams.get("client_id"), "1234");
    const perms = new PermissionsBitField(BigInt(invite.searchParams.get("permissions")));
    assert.ok(perms.has(["Connect", "Speak", "AttachFiles"]));
    assert.equal(perms.has("Administrator"), false);
    for (const row of getButtons({})) assert.ok(row.toJSON().components.length <= 5);
});

test("voice permissions are checked on the voice channel, including playlist load", async () => {
    const { client, guild, member } = fixture();
    const handler = new InteractionCreate(client);
    const interaction = { guild, guildId: "g", member, options: { getSubcommand: () => "load" },
        channel: { permissionsFor: () => new PermissionsBitField(["ViewChannel", "SendMessages", "EmbedLinks"]) } };
    const play = { name: "play", player: { voice: true }, permissions: { client: ["Connect", "Speak"] } };
    client.queue.clear();
    guild.members.me.voice.channelId = null;
    assert.equal((await handler.checkPermissions(interaction, play)).status, "passed");
    member.voice.channel.permissionsFor = () => new PermissionsBitField();
    assert.equal((await handler.checkPermissions(interaction, play)).status, "failed");
    guild.members.me.voice.channelId = "elsewhere";
    assert.equal((await handler.checkPermissions(interaction, { name: "playlist" })).status, "failed");
});

test("DJ checks deny on database failure, allow configured roles, and respect managers", async () => {
    const { client, guild, member } = fixture();
    client.db.getDj = async () => { throw new Error("offline"); };
    client.db.getRoles = async () => [{ roleId: "dj" }];
    assert.ok(await djError(client, guild, member));
    assert.equal(client.guildCache.size, 0);
    client.db.getDj = async () => ({ mode: true });
    assert.ok(await djError(client, guild, member));
    member.roles.cache.set("dj", true);
    assert.equal(await djError(client, guild, member), null);
    member.roles.cache.clear();
    member.permissions.add("ManageGuild");
    assert.equal(await djError(client, guild, member), null);
});

test("mentions cannot bypass DJ or voice checks and track loop uses repeat mode", async () => {
    const { client, guild, member, d } = fixture();
    const handler = new MessageCreate(client);
    const message = { content: "<@bot> loop track", author: { id: "user" }, guild, member, reply: async () => {} };
    d.current = track("one");
    client.updateGuildCache("g", { djMode: true, djRoles: ["dj"] });
    await handler.run(message);
    assert.equal(d.loop, "off");
    member.roles.cache.set("dj", true);
    member.voice.channel.id = "other";
    await handler.run(message);
    assert.equal(d.loop, "off");
    member.voice.channel.id = "vc";
    await handler.run(message);
    assert.equal(d.loop, "repeat");
});

test("overlapping requests cannot replace the pending first song", async () => {
    const { d, player } = fixture();
    const pending = Promise.withResolvers();
    player.playTrack = () => pending.promise;
    d.queue.push(track("a"), track("b"));
    const started = d.play();
    assert.equal((await d.resolveCurrentTrack()).encoded, "a");
    assert.equal(await d.play(), false);
    pending.resolve();
    assert.equal(await started, true);
    assert.equal(d.queue[0].encoded, "b");
});

test("failed controls propagate errors and leave the queue and pause state intact", async () => {
    const { d, player } = fixture();
    player.stopTrack = player.seekTo = player.setPaused = player.playTrack = async () => { throw new Error("offline"); };
    d.queue.push(track("a"), track("b"));
    for (const action of [() => d.skip(2), () => d.stop(), () => d.seek(100), () => d.setPaused(true), () => d.play()])
        await assert.rejects(action(), /offline/);
    assert.deepEqual(d.queue.map(song => song.encoded), ["a", "b"]);
    assert.equal(d.paused, false);
    assert.equal(d.current, null);
});

function sampleTrack(sourceName, title, author = "Example Artist", length = 214000) {
    const song = track(sourceName + "-" + title);
    Object.assign(song.info, { sourceName, title, author, length });
    return song;
}

test("soundtrack fallbacks broaden the search without queueing clips or unrelated results", async () => {
    const { LoadType } = await import("shoukaku");
    for (const original of [
        sampleTrack("spotify", 'Lantern (North Star [From "Paper Town"])', "Aster, Field"),
        sampleTrack("youtube", "Lantern | Paper Town | Cast | Credits", "Aster - Topic"),
    ]) {
        const { client, d, player } = fixture();
        const attempts = [];
        const match = sampleTrack("soundcloud", "Lantern", "Aster");
        client.queue.resolve = async query => {
            attempts.push(query);
            if (attempts.length === 1) return { loadType: LoadType.SEARCH, data: [
                sampleTrack("soundcloud", "Paper Town - Lantern", "Radio Show", 25359),
                sampleTrack("soundcloud", "Paper Town", "Aster"),
                sampleTrack("soundcloud", "Lantern", "Wrong Artist"),
            ] };
            return { loadType: LoadType.PLAYLIST, data: { tracks: [match] } };
        };
        d.queue.push(track("next"));
        await new TrackEnd(client).run(player, original, d, "loadFailed");
        assert.deepEqual(attempts, ["scsearch:lantern paper town", "scsearch[0,40]:lantern aster"]);
        assert.equal(d.current.encoded, match.encoded);
        assert.equal(d.current.info.requester, original.info.requester);
        assert.equal(d.queue[0].encoded, "next");
    }
});

test("empty fallback results are bounded and a cancelled search never runs a second query", async () => {
    const { LoadType } = await import("shoukaku");
    for (const cancel of [false, true]) {
        const { client, d, player } = fixture();
        const calls = [];
        const logs = [];
        client.logger.info = text => logs.push(text);
        client.channels = { cache: new Map() };
        client.queue.client = client;
        client.queue.resolve = async query => {
            calls.push(query);
            if (cancel) await d.stop();
            return { loadType: LoadType.EMPTY };
        };
        d.queue.push(track("next"));
        const original = sampleTrack("spotify", 'Lantern (North Star [From "Paper Town"])', "Aster");
        await new TrackEnd(client).run(player, original, d, "loadFailed");
        assert.equal(calls.length, cancel ? 1 : 3);
        assert.equal(new Set(calls).size, calls.length);
        assert.equal(d.current?.encoded, cancel ? undefined : "next");
        if (!cancel) assert.match(logs[0], /no results.*3 searches/);
    }
});

test("fallback progress requires two connected updates with increasing positions", () => {
    const { client, d, player } = fixture();
    const logs = [];
    client.logger.info = text => logs.push(text);
    client.db.addToUserHistory = async () => {};
    d.current = { ...sampleTrack("soundcloud", "Lantern"), fallbackFrom: "Spotify" };
    player.emit("start", { track: d.current });
    const update = (position, connected = true) => player.emit("update", { state: { position, connected } });
    update(1000, false);
    update(2000);
    update(2000);
    assert.equal(logs.length, 0);
    update(5000);
    update(8000);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /Spotify.*playback advancing/);
});

test("a YouTube exception and end event trigger one replacement ahead of the queue", async () => {
    const { client, d, player } = fixture();
    const { LoadType } = await import("shoukaku");
    const video = sampleTrack("youtube", "Lantern | Paper Town | Cast | Credits", "Video Channel");
    const match = sampleTrack("soundcloud", "Lantern (From Paper Town)");
    const queries = [];
    client.queue.resolve = async query => {
        queries.push(query);
        return { loadType: LoadType.SEARCH, data: [
            sampleTrack("soundcloud", "Lantern (From Paper Town) Remix"),
            sampleTrack("soundcloud", "Lantern", "Other Artist"),
            sampleTrack("soundcloud", "Lantern (From Paper Town)", "Example Artist", 530000),
            match,
        ] };
    };
    client.channels = { cache: new Map() };
    const handler = new TrackEnd(client);
    const events = [];
    client.shoukaku.on("trackEnd", (...args) => events.push(handler.run(...args)));
    d.loop = "repeat";
    d.current = video;
    d.queue.push(track("next"));
    player.emit("exception", { track: video });
    player.emit("end", { reason: "loadFailed", track: video });
    player.emit("end", { reason: "loadFailed", track: video });
    await Promise.all(events);
    assert.deepEqual(queries, ["scsearch:lantern paper town"]);
    assert.equal(player.track, match.encoded);
    assert.equal(d.current.info.requester, video.info.requester);
    assert.equal(d.current.fallbackFrom, "YouTube");
    assert.equal(d.consecutiveErrors, 0);
    assert.deepEqual(d.queue.map(item => item.encoded), ["next"]);
    player.emit("end", { reason: "loadFailed", track: match });
    await Promise.all(events);
    assert.equal(queries.length, 1);
    assert.equal(player.track, "next");
    assert.equal(d.consecutiveErrors, 1);
});

test("an early failure waits for the original play request before starting the match", async () => {
    const { client, d, player } = fixture();
    const { LoadType } = await import("shoukaku");
    const pending = Promise.withResolvers();
    const video = sampleTrack("youtube", "Winter Bridge");
    const match = sampleTrack("soundcloud", "Winter Bridge");
    client.queue.resolve = async () => ({ loadType: LoadType.SEARCH, data: [match] });
    const attempts = [];
    player.playTrack = async ({ track }) => {
        attempts.push(track.encoded);
        if (track.encoded === video.encoded)
            await pending.promise;
    };
    let ended;
    client.shoukaku.on("trackEnd", (...args) => { ended = new TrackEnd(client).run(...args); });
    d.queue.push(video, track("next"));
    const starting = d.play();
    player.emit("end", { reason: "loadFailed", track: video });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(attempts, [video.encoded]);
    pending.resolve();
    await Promise.all([starting, ended]);
    assert.deepEqual(attempts, [video.encoded, match.encoded]);
    assert.equal(d.queue[0].encoded, "next");
});

test("no match, provider errors and conflicting recordings advance without guessing", async () => {
    const { LoadType } = await import("shoukaku");
    const video = sampleTrack("youtube", "North Crossing (Official Audio)");
    video.info.isrc = "USAAA2100001";
    const other = sampleTrack("soundcloud", "North Crossing");
    other.info.isrc = "USAAA2100002";
    for (const resolve of [
        async () => ({ loadType: LoadType.EMPTY, data: {} }),
        async () => { throw new Error("unavailable"); },
        async () => ({ loadType: LoadType.SEARCH, data: [
            other, sampleTrack("soundcloud", "North Crossing Cover"),
            sampleTrack("soundcloud", "North Crossing", "Unrelated"),
            sampleTrack("soundcloud", "Different Recording"),
        ] }),
    ]) {
        const { client, d, player } = fixture();
        client.queue.resolve = resolve;
        client.channels = { cache: new Map() };
        d.queue.push(track("next"));
        await new TrackEnd(client).run(player, video, d, "loadFailed");
        assert.equal(player.track, "next");
        assert.equal(d.pendingFallback, null);
    }
});

test("stop or skip cancels a pending lookup without resurrecting the failed track", async () => {
    const { LoadType } = await import("shoukaku");
    for (const action of ["stop", "skip"]) {
        const { client, d, player } = fixture();
        const video = sampleTrack("youtube", "Saffron Sunset");
        const handler = new TrackEnd(client);
        const { promise, resolve } = Promise.withResolvers();
        client.queue.resolve = () => promise;
        const events = [];
        client.shoukaku.on("trackEnd", (...args) => events.push(handler.run(...args)));
        const lookup = handler.run(player, video, d, "loadFailed");
        d.queue.push(track("next"));
        assert.equal(await d.resolveCurrentTrack(), video);
        assert.equal(await d.play(), false);
        await d[action]();
        resolve({ loadType: LoadType.SEARCH, data: [sampleTrack("soundcloud", "Saffron Sunset")] });
        await Promise.all([lookup, ...events]);
        assert.equal(d.current?.encoded, action === "skip" ? "next" : undefined);
        assert.equal(d.queue.length, 0);
        assert.equal(d.pendingFallback, null);
    }
});

test("a failed direct YouTube lookup uses only a public video ID and exact metadata", async t => {
    const { MetadataClient } = await import("../src/utils/MetadataClient.js");
    const { LoadType } = await import("shoukaku");
    const { client } = fixture();
    const q = new Queue(client);
    t.after(() => q.stopCleanup());
    const fetch = t.mock.method(MetadataClient, "fetchJson", async url => {
        assert.equal(new URL(url).origin, "https://www.youtube.com");
        assert.equal(new URL(url).searchParams.get("url"), "https://www.youtube.com/watch?v=abcdefghijk");
        return { title: "Silver Harbour (Official Video)", author_name: "Example Artist - Topic" };
    });
    q.resolve = async query => query === "scsearch:silver harbour example artist"
        ? { loadType: LoadType.SEARCH, data: [sampleTrack("soundcloud", "Silver Harbour")] }
        : { loadType: LoadType.ERROR };
    const result = await q.search("https://youtu.be/abcdefghijk?si=private", {});
    assert.equal(result.loadType, LoadType.TRACK);
    assert.equal(result.data.info.sourceName, "soundcloud");
    assert.equal(result.data.fallbackFrom, "YouTube");
    for (const url of ["https://fake.youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk?list=example", "https://soundcloud.com/example/test"])
        assert.equal((await q.search(url, {})).loadType, LoadType.ERROR);
    assert.equal(fetch.mock.callCount(), 1);
});

test("Spotify playback failure retries only the failed playlist entry and prefers an exact ISRC", async () => {
    const { client, d, player } = fixture();
    const { LoadType } = await import("shoukaku");
    const source = sampleTrack("spotify", "Night Harbor", "Aster, River");
    source.info.isrc = "US-ABC-25-00001";
    source.info.uri = "https://open.spotify.com/track/0000000000000000000000?si=private";
    const other = sampleTrack("soundcloud", "Night Harbor", "Aster");
    const match = sampleTrack("soundcloud", "Harbor (original)", "Aster");
    match.info.isrc = "USABC2500001";
    const messages = [];
    const queries = [];
    client.logger.info = text => messages.push(text);
    client.queue.client = client;
    client.queue.resolve = async query => {
        queries.push(query);
        return { loadType: LoadType.SEARCH, data: [other, match] };
    };
    const end = new TrackEnd(client);
    const events = [];
    client.shoukaku.on("trackEnd", (...args) => events.push(end.run(...args)));
    d.current = source;
    const next = sampleTrack("spotify", "Next Track");
    d.queue.push(next);
    player.emit("exception", { track: source });
    await Promise.all(events);
    assert.equal(d.current.encoded, match.encoded);
    assert.equal(d.current.fallbackFrom, "Spotify");
    assert.equal(d.current.info.requester, source.info.requester);
    assert.equal(d.queue[0], next);
    player.emit("end", { reason: "loadFailed", track: source });
    assert.equal(events.length, 1);
    assert.deepEqual(queries, ["scsearch:night harbor aster"]);
    assert.match(messages.join(" "), /Spotify.*match found/);
    assert.doesNotMatch(messages.join(" "), /private|harbor|https/i);
    player.emit("end", { reason: "finished", track: match });
    await Promise.all(events);
    assert.equal(d.current, next);
});

test("Spotify loadFailed without exception skips an unrelated match and keeps moving", async () => {
    const { client, d, player } = fixture();
    const { LoadType } = await import("shoukaku");
    client.channels = { cache: new Map() };
    client.queue.resolve = async () => ({
        loadType: LoadType.SEARCH, data: [sampleTrack("soundcloud", "Harbor", "Someone Else")],
    });
    d.queue.push(track("next"));
    await new TrackEnd(client).run(player, sampleTrack("spotify", "Harbor"), d, "loadFailed");
    assert.equal(player.track, "next");
    assert.equal(d.consecutiveErrors, 1);
});

test("Spotify link recovery strips tracking fields and recovers artist by exact track ID", async t => {
    const { MetadataClient } = await import("../src/utils/MetadataClient.js");
    const { LoadType } = await import("shoukaku");
    const { client } = fixture();
    const q = new Queue(client);
    t.after(() => q.stopCleanup());
    const id = "01234567890123456789ab";
    const canonical = "https://open.spotify.com/track/" + id;
    const fetch = t.mock.method(MetadataClient, "fetchJson", async url => {
        assert.equal(new URL(url).origin, "https://open.spotify.com");
        assert.equal(new URL(url).searchParams.get("url"), canonical);
        return { title: "Drift" };
    });
    const spotify = sampleTrack("spotify", "Drift", "Aster");
    spotify.info.identifier = id;
    const sc = sampleTrack("soundcloud", "Drift", "Aster");
    const queries = [];
    q.resolve = async query => {
        queries.push(query);
        if (query === "spsearch:drift")
            return { loadType: LoadType.SEARCH, data: [sampleTrack("spotify", "Drift", "Other"), spotify] };
        if (query === "scsearch:drift aster")
            return { loadType: LoadType.SEARCH, data: [sc] };
        return { loadType: LoadType.EMPTY };
    };
    const url = canonical.replace("/track/", "/intl-in/track/") + "?si=private";
    const result = await q.search(url, {});
    assert.deepEqual(queries, [url, "spsearch:drift", "scsearch:drift aster"]);
    assert.equal(result.loadType, LoadType.TRACK);
    assert.equal(result.data.fallbackFrom, "Spotify");
    assert.equal(result.data.encoded, sc.encoded);
    for (const invalid of [canonical.replace("track", "playlist"), canonical.replace("track", "album"),
        canonical.replace(".com", ".com.invalid"), canonical + "extra"])
        assert.equal((await q.search(invalid, {})).loadType, LoadType.EMPTY);
    q.resolve = async () => ({ loadType: LoadType.TRACK, data: spotify });
    assert.equal((await q.search(canonical, {})).data, spotify);
    assert.equal(fetch.mock.callCount(), 1);
});

test("failed tracks send one safe notice per streak and stop after six failures", async () => {
    const { d, player, client } = fixture();
    const messages = [];
    const channel = { isTextBased: () => true, send: async ({ components }) => {
        messages.push(components[0].toJSON().components[0].content);
    } };
    client.channels = { cache: new Map([[d.channelId, channel]]) };
    let destroyed = false;
    d.destroy = async () => { destroyed = true; };
    const end = new TrackEnd(client);
    const failed = track("sensitive-url");
    failed.info.sourceName = "youtube";
    for (let i = 0; i < 6; i++) {
        d.current = null;
        d.queue.push(track("next" + i));
        await end.run(player, failed, d, "loadFailed");
        assert.equal(destroyed, i === 5);
        if (i < 5) assert.equal(d.current.encoded, "next" + i);
    }
    assert.equal(messages.length, 2);
    assert.match(messages[0], /YouTube.*sign-in/);
    assert.doesNotMatch(messages[0], /sensitive-url/);
    assert.match(messages[1], /stopped/);
});

test("loop repeats only finished songs and advances on a skip or failed load", async () => {
    for (const reason of ["finished", "stopped", "loadFailed"]) {
        const { d, player, client } = fixture();
        client.channels = { cache: new Map() };
        d.loop = "repeat";
        d.queue.push(track("next"));
        await new TrackEnd(client).run(player, track("last"), d, reason);
        assert.equal(d.current.encoded, reason === "finished" ? "last" : "next");
    }
});

test("stop clears the queue even if the end event arrives before the REST response", async () => {
    const { d, player, client } = fixture();
    d.current = track("one");
    d.queue.push(track("next"));
    d.loop = "queue";
    let ended;
    client.shoukaku.on("trackEnd", (...args) => { ended = new TrackEnd(client).run(...args); });
    player.stopTrack = async () => { player.emit("end", { reason: "stopped" }); };
    await d.stop();
    await ended;
    assert.equal(d.current, null);
    assert.equal(d.queue.length, 0);
    assert.equal(d.loop, "off");
});

test("disabling autoplay cancels pending suggestions", async () => {
    const { d, client } = fixture();
    d.current = track("a");
    d.autoplay = true;
    client.queue.resolveAutoplayBatch = async () => [track("b")];
    const filling = d.maintainAutoplayBuffer();
    d.disableAutoplay();
    await filling;
    assert.equal(d.queue.length, 0);
});

test("saved tracks round-trip without persisting Discord requester details", () => {
    const item = TrackUtils.serialize(track("sample"));
    assert.ok(!item.includes("requester"));
    assert.equal(TrackUtils.deserialize(item).encoded, "sample");
    assert.equal(TrackUtils.deserialize("invalid"), null);
});

test("seek applies a negative sign to the complete duration and rejects invalid input", async () => {
    const { Utils } = await import("../src/utils/Utils.js");
    assert.equal(Utils.parseTime("-1:30"), -90000);
    assert.equal(Utils.parseTime("-1m 30s"), -90000);
    assert.equal(Utils.parseTime("1:02:03"), 3723000);
    assert.ok(Number.isNaN(Utils.parseTime("invalid")));
});

test("player embeds only reference an available attachment", () => {
    const { client, d, guild } = fixture();
    const channel = { guild, permissionsFor: () => new PermissionsBitField() };
    assert.deepEqual(TrackUtils.playerFiles(channel), []);
    assert.equal(TrackUtils.buildEmbed(client, d, track("one"), null).toJSON().thumbnail, undefined);
    channel.permissionsFor = () => new PermissionsBitField(["AttachFiles"]);
    const [file] = TrackUtils.playerFiles(channel);
    assert.equal(readFileSync(file).subarray(0, 3).toString(), "GIF");
    assert.equal(TrackUtils.buildEmbed(client, d, track("one"), null, true, true).toJSON().thumbnail.url,
        "attachment://ncs.gif");
});

test("playlist additions count each URL once, including duplicates in the same batch", async () => {
    const { default: Playlist } = await import("../src/commands/playlist/Playlist.js");
    const { client } = fixture();
    client.config.maxPlaylistSongLimit = 1000;
    client.db.getSongs = async () => [{ trackUrl: track("a").info.uri }];
    const added = [];
    client.db.addSong = async (_user, _name, song) => added.push(song.encoded);
    let reply;
    await new Playlist(client).processTracks(client, { author: { id: "user" } }, {
        deferred: true, editReply: async payload => { reply = JSON.stringify(payload); },
    }, "list", [track("a"), track("b"), track("b")]);
    assert.deepEqual(added, ["b"]);
    assert.match(reply, /2\/1000/);
});

test("slash play resolves a query, starts one track and queues the next", async () => {
    const { default: Play } = await import("../src/commands/music/Play.js");
    const { Constants, LoadType } = await import("shoukaku");
    const { client, d, player, guild, member } = fixture();
    player.node = { state: Constants.State.CONNECTED };
    client.config.searchEngine = "ytmsearch";
    client.queue.client = client;
    client.queue.search = Queue.prototype.search;
    client.queue.resolve = async query => ({ loadType: LoadType.SEARCH, data: [track(query)] });
    const command = new Play(client);
    for (const name of ["one", "two"]) {
        let response;
        const interaction = {
            options: { getString: () => name }, isChatInputCommand: () => true,
            async deferReply() { this.deferred = true; },
            async editReply(data) { response = JSON.stringify(data); },
        };
        await command.run(client, { guild, member, interaction, author: { id: "user" }, channel: { id: "text" } });
        assert.match(response, /Added/);
    }
    assert.equal(d.current.encoded, "ytmsearch:one");
    assert.equal(d.queue[0].encoded, "ytmsearch:two");
});

test("every blank /play suggestion searches SoundCloud even on older deployments", async t => {
    const { default: Play } = await import("../src/commands/music/Play.js");
    const { client } = fixture();
    client.config.searchEngine = "ytmsearch";
    const queue = new Queue(client);
    t.after(() => queue.stopCleanup());
    queue.resolve = async query => query;
    let choices;
    await new Play(client).autocomplete({
        options: { getFocused: () => "" },
        respond: async data => { choices = data; },
    });
    assert.ok(choices.length > 0 && choices.length <= 25);
    for (const { name, value } of choices) {
        assert.ok(name.length <= 100 && value.length <= 100);
        assert.match(await queue.search(value, {}), /^scsearch:[a-z]/i);
    }
});

test("provider prefixes select SoundCloud or Spotify and preserve direct URLs", async t => {
    const { client } = fixture();
    const queue = new Queue(client);
    t.after(() => queue.stopCleanup());
    const node = {};
    queue.resolve = async (query, selected) => {
        assert.equal(selected, node);
        return query;
    };
    assert.equal(await queue.search("sc: Example", node), "scsearch:Example");
    assert.equal(await queue.search("SP: example", node), "spsearch:example");
    assert.equal(await queue.search("sc:   ", node), null);
    for (const url of ["https://soundcloud.com/example/track", "https://open.spotify.com/track/Example", "https://www.youtube.com/watch?v=Example"])
        assert.equal(await queue.search(url, node), url);
});

test("SoundCloud fallback runs only for unsuccessful default searches", async t => {
    const { LoadType } = await import("shoukaku");
    const { client } = fixture();
    const queue = new Queue(client);
    t.after(() => queue.stopCleanup());
    client.config.searchEngine = "ytmsearch";
    const attempts = [];
    queue.resolve = async query => {
        attempts.push(query);
        return query === "ytmsearch:found" ? { loadType: LoadType.SEARCH, data: [track("found")] }
            : { loadType: LoadType.EMPTY, data: {} };
    };
    await queue.search("missing", {});
    await queue.search("found", {});
    await queue.search("sp: missing", {});
    assert.deepEqual(attempts, ["ytmsearch:missing", "scsearch:missing", "ytmsearch:found", "spsearch:missing"]);
});
