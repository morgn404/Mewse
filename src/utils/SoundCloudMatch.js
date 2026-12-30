import { LoadType } from "shoukaku";
import { MetadataClient } from "./MetadataClient.js";

function sourceLabel(info) {
    if (info?.sourceName === "youtube") return "YouTube";
    if (info?.sourceName === "spotify") return "Spotify";
    return null;
}

export function canRetryOnSoundCloud(track) {
    return Boolean(sourceLabel(track?.info) && !track.info.isStream && !track.isAutoplay && !track.fallbackFrom);
}

async function boundedResolve(queue, query, node, timeout) {
    let timer;
    try {
        return await Promise.race([
            queue.resolve(query, node),
            new Promise(resolve => { timer = setTimeout(() => resolve("timeout"), timeout); }),
        ]);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// Only send canonical, single-item URLs to the provider's own metadata endpoint.
export async function linkMetadata(input, queue, node) {
    let url;
    try {
        url = new URL(input);
    } catch {
        return null;
    }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port)
        return null;
    if (url.hostname === "open.spotify.com") {
        const id = /^\/(?:intl-[a-z]{2}\/)?(?:embed\/)?track\/([a-zA-Z0-9]{22})\/?$/i.exec(url.pathname)?.[1];
        if (!id) return null;
        const track = encodeURIComponent("https://open.spotify.com/track/" + id);
        const data = await MetadataClient.fetchJson("https://open.spotify.com/oembed?url=" + track, 3000);
        if (typeof data?.title !== "string" || !data.title.trim()) return null;
        // oEmbed may omit the artist. Never borrow credits from a different recording.
        if (!data.author_name) {
            const search = await boundedResolve(queue, "spsearch:" + clean(data.title).slice(0, 140), node, 2500);
            if (search?.loadType === LoadType.SEARCH && Array.isArray(search.data)) {
                const exact = search.data.find(item => item?.info?.sourceName === "spotify" && item.info.identifier === id);
                if (exact?.info.title) return exact.info;
            }
        }
        return { title: data.title, author: data.author_name || "", sourceName: "spotify", identifier: id };
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id;
    if (host === "youtu.be")
        id = url.pathname.slice(1);
    else if (["youtube.com", "music.youtube.com", "m.youtube.com"].includes(host))
        id = url.pathname === "/watch" ? url.searchParams.get("v")
            : /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id) || url.searchParams.has("list"))
        return null;
    const video = encodeURIComponent("https://www.youtube.com/watch?v=" + id);
    const data = await MetadataClient.fetchJson("https://www.youtube.com/oembed?format=json&url=" + video, 3000);
    if (typeof data?.title !== "string")
        return null;
    return { title: data.title, author: data.author_name || "", sourceName: "youtube" };
}

const clean = text => String(text ?? "").normalize("NFKC").toLowerCase()
    .replace(/\b(?:official(?: music)? (?:video|audio|visuali[sz]er)|lyrics?(?: video)?|full video|hd|4k)\b/g, " ")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
const versions = /\b(?:remix|cover|karaoke|instrumental|live|slowed|reverb|sped up|nightcore|acoustic|mashup|preview|snippet|teaser|reaction)\b/g;
const words = text => new Set(text.split(" ").filter(Boolean));
const overlap = (a, b) => [...a].filter(word => b.has(word)).length;
const isrc = info => typeof info.isrc === "string" ? info.isrc.replace(/-/g, "").toUpperCase() : "";

// Rank results instead of blindly accepting the first hit, often a remix or cover.
function closestTrack(original, title, candidates) {
    const required = words(title);
    const context = words(clean(original.title + " " + (original.author || "")));
    for (const word of ["from", "the", "feat", "ft", "music", "song", "topic", "video", "official"])
        if (!required.has(word)) context.delete(word);
    const originalVersions = new Set(clean(original.title).match(versions));
    let best = null;
    let bestScore = -1;
    for (const track of candidates) {
        const info = track?.info;
        if (!track?.encoded || info?.sourceName !== "soundcloud" || !info.title || info.isStream)
            continue;
        if (isrc(original) && isrc(info)) {
            if (isrc(original) === isrc(info)) return track;
            continue;
        }
        const name = clean(info.title);
        const variants = new Set(name.match(versions));
        if (variants.size !== originalVersions.size || overlap(variants, originalVersions) !== variants.size)
            continue;
        const durationKnown = original.length > 0 && info.length > 0;
        const delta = durationKnown ? Math.abs(original.length - info.length) : 0;
        if ((!durationKnown && info.length > 0 && info.length <= 30000) ||
            delta > Math.min(30000, Math.max(12000, original.length * 0.15)))
            continue;
        const candidate = words(name + " " + clean(info.author));
        const common = overlap(required, candidate);
        if (common < Math.ceil(required.size * 0.8) || !overlap(required, words(name)))
            continue;
        const supporting = overlap(context, candidate) - common;
        // A one-word title buried in an unrelated long upload is too ambiguous.
        if (required.size === 1 && supporting < 2 && words(name).size > 5)
            continue;
        if (!supporting && (required.size < 2 || (required.size < 3 && (!durationKnown || context.size > required.size))))
            continue;
        const score = common * 3 + supporting * 2 + (name === title ? 1 : 0) - delta / 15000;
        if (score > bestScore) {
            best = track;
            bestScore = score;
        }
    }
    return best;
}

function searchPlan(info) {
    const youtube = info.sourceName === "youtube";
    const parts = youtube ? info.title.split(/[|｜]/) : [info.title];
    const film = parts[0].match(/\bfrom\s+["“]([^"”]+)["”]/i)?.[1];
    // For soundtrack metadata, the words inside brackets are useful context,
    // but requiring every word hides recordings released with a shorter title.
    const base = film ? parts[0].split(/[\[(]|\bfrom\s+["“]/i)[0] : parts[0];
    const title = clean(base) || clean(parts[0]);
    const author = String(info.author ?? "").replace(/\s*-\s*Topic$/i, "");
    const artist = clean(youtube ? author : author.split(",")[0]);
    const extra = clean(film || parts[1]);
    const subtitle = film ? clean(parts[0].split(/\bfrom\s+["“]/i)[0]) : "";
    const queries = new Set();
    const add = text => queries.add(text.trim().slice(0, 140));
    if (extra) add(title + " " + extra);
    if (artist && !title.includes(artist)) add(title + " " + artist);
    if (subtitle && subtitle !== title) add(subtitle);
    add(title);
    return { title, queries: [...queries].slice(0, 3) };
}

export async function soundCloudMatch(queue, info, node, active = () => true) {
    const source = sourceLabel(info);
    if (!source || typeof info.title !== "string" || info.isStream)
        return null;
    const { title, queries } = searchPlan(info);
    if (!title) return null;
    const deadline = Date.now() + 6000;
    let checked = 0;
    let attempts = 0;
    const report = status => queue.client?.logger?.info?.(
        `SoundCloud fallback for ${source} — ${status} (${attempts} searches, ${checked} results)`);
    for (const query of queries) {
        if (!active()) return null;
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            report("search timed out");
            return null;
        }
        // Soundy returns at most ten results by default. Broaden only after a miss.
        const prefix = attempts === 0 ? "scsearch:" : "scsearch[0,40]:";
        attempts++;
        const result = await boundedResolve(queue, prefix + query, node, remaining);
        if (!active()) return null;
        if (result === "timeout" || !result || result.loadType === LoadType.ERROR) {
            report(result === "timeout" ? "search timed out" : "search failed");
            return null;
        }
        const tracks = result.loadType === LoadType.SEARCH ? result.data
            : result.loadType === LoadType.TRACK ? [result.data]
            : result.loadType === LoadType.PLAYLIST ? result.data?.tracks : [];
        if (!Array.isArray(tracks)) continue;
        checked += tracks.length;
        const match = closestTrack(info, title, tracks);
        if (match) {
            report("match found");
            return { ...match, fallbackFrom: source };
        }
    }
    report(checked ? "no close match" : "no results");
    return null;
}
