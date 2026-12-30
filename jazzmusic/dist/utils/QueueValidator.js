import CONFIG from "../config.js";
export class QueueValidator {
    static validate(_ctx, player, tracksToAdd) {
        const currentSize = player
            ? (player.queue.length + (player.current ? 1 : 0))
            : 0;
        if (currentSize + tracksToAdd > CONFIG.maxQueueSize) {
            return {
                isValid: false,
                error: `Queue limit reached. You cannot add more than ${CONFIG.maxQueueSize} songs.`,
            };
        }
        return { isValid: true };
    }
    static validatePlaylistGrowth(currentPlaylistSize, tracksToAdd) {
        if (currentPlaylistSize + tracksToAdd > CONFIG.maxPlaylistSongLimit) {
            return {
                isValid: false,
                error: `Playlist limit reached. You cannot add more than ${CONFIG.maxPlaylistSongLimit} songs.`,
            };
        }
        return { isValid: true };
    }
}
