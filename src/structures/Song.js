export class Song {
    encoded;
    info;
    pluginInfo;
    isAutoplay;
    constructor(track, user, isAutoplay = false) {
        this.encoded = track.encoded;
        this.youtubeFallback = Boolean(track.youtubeFallback);
        const info = {
            identifier: track.info.identifier,
            isSeekable: track.info.isSeekable ?? false,
            author: track.info.author,
            length: track.info.length,
            isStream: track.info.isStream,
            position: track.info.position ?? 0,
            title: track.info.title,
            sourceName: track.info.sourceName,
            requester: user,
        };
        if (track.info.uri)
            info.uri = track.info.uri;
        if (track.info.artworkUrl)
            info.artworkUrl = track.info.artworkUrl;
        if (track.info.isrc)
            info.isrc = track.info.isrc;
        this.info = info;
        this.pluginInfo = track.pluginInfo;
        this.isAutoplay = isAutoplay;
    }
}
