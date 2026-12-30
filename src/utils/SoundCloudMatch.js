import { LoadType } from "shoukaku";
import { MetadataClient } from "./MetadataClient.js";

// Never send a user-supplied URL, playlist parameters or private link tokens to oEmbed.
export async function youtubeMetadata(input) {
    let url;
    try {
        url = new URL(input);
    } catch {
        return null;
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
const versions = /\b(?:remix|cover|karaoke|instrumental|live|slowed|reverb|sped up|nightcore|acoustic|mashup|preview|reaction)\b/g;
const words = text => new Set(text.split(" ").filter(Boolean));
const overlap = (a, b) => [...a].filter(word => b.has(word)).length;
const isrc = info => info.isrc?.replace(/-/g, "").toUpperCase();

// Rank results instead of blindly accepting the first hit, often a remix or cover.
function closestTrack(original, title, candidates) {
    const required = words(title);
    const context = words(clean(original.title + " " + (original.author || "")));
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
        if (delta > Math.min(30000, Math.max(12000, original.length * 0.15)))
            continue;
        const candidate = words(name + " " + clean(info.author));
        const common = overlap(required, candidate);
        if (common < Math.ceil(required.size * 0.8) || !overlap(required, words(name)))
            continue;
        const supporting = overlap(context, candidate) - common;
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

export async function soundCloudMatch(queue, info, node) {
    if (info?.sourceName !== "youtube" || typeof info.title !== "string" || info.isStream)
        return null;
    // Many video titles start with "Song | Film | Cast | Credits".
    const parts = info.title.split(/[|｜]/).map(clean).filter(Boolean);
    const title = parts[0];
    if (!title)
        return null;
    const artist = clean(String(info.author ?? "").replace(/\s*-\s*Topic$/i, ""));
    const extra = parts[1] || (artist && !title.includes(artist) ? artist : "");
    const query = (title + " " + extra).trim().slice(0, 140);
    let timer;
    try {
        const result = await Promise.race([
            queue.resolve("scsearch:" + query, node),
            new Promise(resolve => { timer = setTimeout(() => resolve(null), 6000); }),
        ]);
        const tracks = result?.loadType === LoadType.SEARCH ? result.data
            : result?.loadType === LoadType.TRACK ? [result.data] : [];
        const match = closestTrack(info, title, tracks);
        return match ? { ...match, youtubeFallback: true } : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}
