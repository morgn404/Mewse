import { Utils } from "./Utils.js";
export class MetadataClient {
    static TIMEOUT_MS = 6_000;
    static RETRY_DELAY_MS = 200;
    static async fetchJson(url, timeoutMs = MetadataClient.TIMEOUT_MS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok)
                return null;
            return await res.json();
        }
        catch {
            return null;
        }
        finally {
            clearTimeout(timer);
        }
    }
    static asRecord(input) {
        return input && typeof input === "object" ? input : null;
    }
    static asArray(input) {
        return Array.isArray(input) ? input : [];
    }
    static getString(input, key) {
        if (!input)
            return null;
        const value = input[key];
        return typeof value === "string" && value.trim().length > 0 ? value : null;
    }
    static getNumberString(input, key) {
        if (!input)
            return null;
        const value = input[key];
        if (typeof value === "number" && Number.isFinite(value))
            return String(value);
        return typeof value === "string" ? value : null;
    }
    static async fetchOnce(track, client) {
        const sourceName = track.info.sourceName;
        const uri = track.info.uri ?? "";
        try {
            switch (sourceName) {
                case "spotify":
                    return this.fetchSpotify(track);
                case "youtube":
                    return await this.fetchYouTube(track, client);
                case "soundcloud":
                    return uri ? await this.fetchSoundCloud(uri) : null;
                case "applemusic":
                    return uri ? await this.fetchAppleMusic(uri) : null;
                case "jiosaavn":
                    return await this.fetchJioSaavn(track);
                case "deezer":
                    return uri ? await this.fetchDeezer(uri) : null;
                case "tidal":
                    return await this.fetchTidal(track);
                default:
                    return null;
            }
        }
        catch {
            return null;
        }
    }
    static async fetch(track, client) {
        if (!track?.info)
            return null;
        const first = await this.fetchOnce(track, client);
        if (first)
            return first;
        await new Promise((resolve) => setTimeout(resolve, MetadataClient.RETRY_DELAY_MS));
        return await this.fetchOnce(track, client);
    }
    static fetchSpotify(track) {
        const result = {};
        if (typeof track.info.artworkUrl === "string") {
            result.thumb = track.info.artworkUrl;
        }
        else {
            const pluginInfo = this.asRecord(track.pluginInfo);
            const pluginArtwork = this.getString(pluginInfo, "artworkUrl");
            const albumArt = this.getString(track.info, "albumArtUrl");
            const thumb = pluginArtwork ?? albumArt;
            if (thumb)
                result.thumb = thumb;
        }
        return Object.keys(result).length > 0 ? result : null;
    }
    static async fetchYouTube(track, client) {
        const apiKey = client.config.youtube.apiKey?.trim();
        if (!apiKey)
            return null;
        const rawInput = (track.info.uri?.trim() || track.info.identifier?.trim() || "");
        if (!rawInput)
            return null;
        const match = rawInput.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|music\.youtube\.com\/watch\?v=)([^&?#]+)/);
        const id = match ? match[1] : (rawInput.length === 11 && !rawInput.includes("/") ? rawInput : null);
        if (!id)
            return null;
        const data = await this.fetchJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${id}&key=${encodeURIComponent(apiKey)}`, 8_000);
        const root = this.asRecord(data);
        const item = this.asRecord(this.asArray(root?.items)[0]);
        const snippet = this.asRecord(item?.snippet);
        if (!snippet)
            return null;
        const statistics = this.asRecord(item?.statistics);
        const thumbnails = this.asRecord(snippet.thumbnails);
        const maxres = this.asRecord(thumbnails?.maxres);
        const standard = this.asRecord(thumbnails?.standard);
        const high = this.asRecord(thumbnails?.high);
        const thumb = this.getString(maxres, "url")
            || this.getString(standard, "url")
            || this.getString(high, "url");
        const stats = [];
        const viewCount = this.getNumberString(statistics, "viewCount");
        const likeCount = this.getNumberString(statistics, "likeCount");
        if (viewCount)
            stats.push(`Views: ${Utils.formatNumber(Number(viewCount))}`);
        if (likeCount)
            stats.push(`Likes: ${Utils.formatNumber(Number(likeCount))}`);
        const result = {};
        if (thumb)
            result.thumb = thumb;
        const publishedAt = this.getString(snippet, "publishedAt");
        if (publishedAt)
            result.date = publishedAt;
        if (stats.length > 0)
            result.stats = stats.join(" | ");
        return result;
    }
    static async fetchSoundCloud(uri) {
        const data = this.asRecord(await this.fetchJson(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(uri)}`));
        if (!data)
            return null;
        const result = {};
        const thumb = this.getString(data, "thumbnail_url");
        if (thumb)
            result.thumb = thumb;
        return Object.keys(result).length > 0 ? result : null;
    }
    static async fetchAppleMusic(uri) {
        try {
            const urlObj = new URL(uri);
            const idParam = urlObj.searchParams.get("i");
            let id = idParam;
            if (!id) {
                const pathParts = urlObj.pathname.split("/");
                const lastPart = pathParts[pathParts.length - 1];
                if (lastPart && /^\d+$/.test(lastPart)) {
                    id = lastPart;
                }
            }
            if (!id)
                return null;
            const data = this.asRecord(await this.fetchJson(`https://itunes.apple.com/lookup?id=${id}&entity=song`));
            const item = this.asRecord(this.asArray(data?.results)[0]);
            if (!item)
                return null;
            const result = {};
            const artworkUrl100 = this.getString(item, "artworkUrl100");
            if (artworkUrl100) {
                result.thumb = artworkUrl100.replace("100x100", "600x600");
            }
            const releaseDate = this.getString(item, "releaseDate");
            if (releaseDate) {
                result.date = releaseDate;
            }
            return result;
        }
        catch {
            return null;
        }
    }
    static async fetchJioSaavn(track) {
        try {
            const result = {};
            if (typeof track.info.artworkUrl === "string") {
                result.thumb = track.info.artworkUrl;
                return result;
            }
            const pluginInfo = this.asRecord(track.pluginInfo);
            const pluginArtwork = this.getString(pluginInfo, "artworkUrl");
            if (pluginArtwork) {
                result.thumb = pluginArtwork;
                return result;
            }
            const uri = track.info.uri;
            if (!uri)
                return null;
            const id = this.extractJioSaavnId(uri);
            if (!id)
                return null;
            const data = this.asRecord(await this.fetchJson(`https://www.jiosaavn.com/api.php?__call=song.getDetails&pids=${id}&_format=json&_marker=0`));
            if (!data)
                return null;
            const song = this.asRecord(data[id]);
            if (!song)
                return null;
            const image = this.getString(song, "image");
            if (image) {
                result.thumb = image.replace("150x150", "500x500").replace("50x50", "500x500");
            }
            return Object.keys(result).length > 0 ? result : null;
        }
        catch {
            return null;
        }
    }
    static extractJioSaavnId(uri) {
        try {
            const urlObj = new URL(uri);
            const pathParts = urlObj.pathname.split("/");
            const lastPart = pathParts[pathParts.length - 1];
            return lastPart || null;
        }
        catch {
            return null;
        }
    }
    static async fetchDeezer(uri) {
        const result = {};
        const id = this.extractDeezerId(uri);
        if (!id)
            return null;
        const data = this.asRecord(await this.fetchJson(`https://api.deezer.com/track/${id}`));
        if (!data || data.error)
            return null;
        const album = this.asRecord(data.album);
        const coverXl = this.getString(album, "cover_xl");
        const coverBig = this.getString(album, "cover_big");
        if (coverXl)
            result.thumb = coverXl;
        else if (coverBig)
            result.thumb = coverBig;
        const releaseDate = this.getString(data, "release_date");
        if (releaseDate)
            result.date = releaseDate;
        return Object.keys(result).length > 0 ? result : null;
    }
    static extractDeezerId(uri) {
        try {
            const match = uri.match(/\/track\/(\d+)/);
            if (match?.[1])
                return match[1];
            const urlObj = new URL(uri);
            const pathParts = urlObj.pathname.split("/");
            const trackIndex = pathParts.indexOf("track");
            if (trackIndex !== -1 && pathParts[trackIndex + 1]) {
                return pathParts[trackIndex + 1] || null;
            }
            return null;
        }
        catch {
            return null;
        }
    }
    static async fetchTidal(track) {
        try {
            const result = {};
            if (typeof track.info.artworkUrl === "string") {
                result.thumb = track.info.artworkUrl;
                return result;
            }
            const pluginInfo = this.asRecord(track.pluginInfo);
            const pluginArtwork = this.getString(pluginInfo, "artworkUrl");
            if (pluginArtwork) {
                result.thumb = pluginArtwork;
                return result;
            }
            const uri = track.info.uri;
            if (!uri)
                return null;
            const id = this.extractTidalId(uri);
            if (!id)
                return null;
            const data = this.asRecord(await this.fetchJson(`https://api.tidal.com/v1/tracks/${id}?countryCode=US`));
            if (!data || data.error)
                return null;
            const album = this.asRecord(data.album);
            const cover = this.getString(album, "cover");
            if (cover) {
                const coverUuid = cover.replace(/-/g, "/");
                result.thumb = `https://resources.tidal.com/images/${coverUuid}/1280x1280.jpg`;
            }
            const streamStartDate = this.getString(data, "streamStartDate");
            if (streamStartDate)
                result.date = streamStartDate;
            return Object.keys(result).length > 0 ? result : null;
        }
        catch {
            return null;
        }
    }
    static extractTidalId(uri) {
        try {
            const match = uri.match(/\/track\/(\d+)/);
            if (match?.[1])
                return match[1];
            const urlObj = new URL(uri);
            const pathParts = urlObj.pathname.split("/");
            const trackIndex = pathParts.indexOf("track");
            if (trackIndex !== -1 && pathParts[trackIndex + 1]) {
                return pathParts[trackIndex + 1] || null;
            }
            return null;
        }
        catch {
            return null;
        }
    }
}
