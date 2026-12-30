import { PrismaClient } from "@prisma/client";
import { TrackUtils } from "../utils/TrackUtils.js";
const prisma = new PrismaClient();
export default class ServerData {
    client;
    prisma;
    constructor(client) {
        this.client = client;
        this.prisma = prisma;
    }
    async close() {
        await this.prisma.$disconnect();
    }
    async get(guildId) {
        return this.prisma.guild.upsert({
            where: { guildId }, update: {}, create: { guildId }
        });
    }
    async deleteGuildData(guildId) {
        await Promise.allSettled([
            this.prisma.stay.deleteMany({ where: { guildId } }),
            this.prisma.dj.deleteMany({ where: { guildId } }),
            this.prisma.djRole.deleteMany({ where: { guildId } })
        ]);
        await this.prisma.guild.deleteMany({ where: { guildId } });
    }
    async set_247(guildId, textId, voiceId) {
        await this.get(guildId);
        await this.prisma.stay.upsert({
            where: { guildId },
            update: { textId, voiceId },
            create: { guildId, textId, voiceId }
        });
    }
    async delete_247(guildId) {
        await this.prisma.stay.deleteMany({ where: { guildId } });
    }
    async get_247(guildId) {
        if (guildId) {
            return await this.prisma.stay.findUnique({ where: { guildId } });
        }
        return await this.prisma.stay.findMany();
    }
    async setDj(guildId, mode) {
        await this.get(guildId);
        await this.prisma.dj.upsert({
            where: { guildId },
            update: { mode },
            create: { guildId, mode }
        });
    }
    async deleteDj(guildId) {
        await this.prisma.dj.delete({ where: { guildId } }).catch(() => null);
    }
    async getDj(guildId) {
        return await this.prisma.dj.findUnique({ where: { guildId } });
    }
    async getRoles(guildId) {
        return await this.prisma.djRole.findMany({
            where: { guildId },
            select: { id: true, guildId: true, roleId: true }
        });
    }
    async addRole(guildId, roleId) {
        await this.get(guildId);
        await this.prisma.djRole.upsert({
            where: { guildId_roleId: { guildId, roleId } },
            update: {},
            create: { guildId, roleId }
        });
    }
    async removeRole(guildId, roleId) {
        await this.prisma.djRole.deleteMany({ where: { guildId, roleId } });
    }
    async clearRoles(guildId) {
        await this.prisma.djRole.deleteMany({ where: { guildId } });
    }
    async getPlaylist(userId, name) {
        return await this.prisma.playlist.findUnique({
            where: { userId_name: { userId, name } }
        });
    }
    async getUserPlaylists(userId) {
        try {
            return await this.prisma.playlist.findMany({ where: { userId } });
        }
        catch {
            return [];
        }
    }
    async createPlaylist(userId, name) {
        return await this.prisma.playlist.upsert({
            where: { userId_name: { userId, name } },
            update: {},
            create: { userId, name, createdByUserId: userId }
        });
    }
    async renamePlaylist(userId, oldName, newName) {
        await this.prisma.playlist.update({
            where: { userId_name: { userId, name: oldName } },
            data: { name: newName }
        });
    }
    async deletePlaylist(userId, name) {
        await this.prisma.playlist.delete({
            where: { userId_name: { userId, name } }
        });
    }
    async addSong(userId, name, song, trackTitle, trackUrl, addedByUserId) {
        const playlist = await this.getPlaylist(userId, name) || await this.createPlaylist(userId, name);
        const serialized = TrackUtils.serialize(song);
        await this.prisma.playlistTrack.upsert({
            where: {
                track_playlistId: {
                    track: serialized,
                    playlistId: playlist.id
                }
            },
            update: {},
            create: {
                track: serialized,
                trackTitle,
                trackUrl,
                addedByUserId,
                playlistId: playlist.id
            }
        });
    }
    async removeSong(userId, playlistName, song) {
        const playlist = await this.getPlaylist(userId, playlistName);
        if (playlist) {
            const track = TrackUtils.serialize(song);
            await this.prisma.playlistTrack.deleteMany({
                where: { playlistId: playlist.id, track }
            });
        }
    }
    async getSongs(userId, name) {
        const playlist = await this.getPlaylist(userId, name);
        if (!playlist)
            return [];
        return await this.prisma.playlistTrack.findMany({
            where: { playlistId: playlist.id },
            orderBy: { addedAt: "asc" }
        });
    }
    async deleteSongsFromPlaylist(userId, playlistName) {
        const playlist = await this.getPlaylist(userId, playlistName);
        if (playlist) {
            await this.prisma.playlistTrack.deleteMany({ where: { playlistId: playlist.id } });
        }
    }
    async addToUserHistory(userId, song) {
        try {
            const trackString = TrackUtils.serialize(song);
            const existing = await this.prisma.listeningHistory.findFirst({
                where: { userId, track: trackString },
                select: { id: true }
            });
            if (existing) {
                const updated = await this.prisma.listeningHistory.updateMany({
                    where: { id: existing.id },
                    data: { playedAt: new Date() }
                });
                if (updated.count > 0)
                    return;
            }
            await this.prisma.listeningHistory.create({
                data: {
                    userId,
                    track: trackString,
                    trackTitle: song.info?.title || "Unknown",
                    trackUrl: song.info?.uri || null
                }
            });
            const limit = this.client.config.maxHistorySize || 100;
            const count = await this.prisma.listeningHistory.count({ where: { userId } });
            if (count > limit) {
                const diff = count - limit;
                const oldEntries = await this.prisma.listeningHistory.findMany({
                    where: { userId },
                    orderBy: { playedAt: "asc" },
                    take: diff,
                    select: { id: true }
                });
                if (oldEntries.length > 0) {
                    await this.prisma.listeningHistory.deleteMany({
                        where: { id: { in: oldEntries.map(e => e.id) } }
                    });
                }
            }
        }
        catch (error) {
            this.client.logger.debug(`Failed to add history for user ${userId}:`, error);
        }
    }
    async getUserHistory(userId) {
        const limit = this.client.config.maxHistorySize || 100;
        return await this.prisma.listeningHistory.findMany({
            where: { userId },
            orderBy: { playedAt: "desc" },
            take: limit
        });
    }
    async clearUserHistory(userId) {
        await this.prisma.listeningHistory.deleteMany({ where: { userId } });
    }
    isPrismaUniqueViolation(error) {
        if (!error || typeof error !== "object")
            return false;
        const candidate = error;
        return candidate.code === "P2002";
    }
    async addToLikedSongs(userId, song) {
        try {
            const trackString = TrackUtils.serialize(song);
            const exists = await this.prisma.likedTrack.findUnique({
                where: { userId_track: { userId, track: trackString } }
            });
            if (exists)
                return { success: false, alreadyExists: true };
            const limit = this.client.config.maxLikedSongs || 100;
            const count = await this.prisma.likedTrack.count({ where: { userId } });
            let replaced = false;
            if (count >= limit) {
                replaced = true;
                const numToRemove = count - limit + 1;
                const oldestTracks = await this.prisma.likedTrack.findMany({
                    where: { userId },
                    orderBy: { likedAt: 'asc' },
                    take: numToRemove,
                    select: { id: true }
                });
                if (oldestTracks.length > 0) {
                    await this.prisma.likedTrack.deleteMany({
                        where: { id: { in: oldestTracks.map(t => t.id) } }
                    });
                }
            }
            await this.prisma.likedTrack.create({
                data: {
                    userId,
                    track: trackString,
                    trackTitle: song.info?.title || "Unknown",
                    trackUrl: song.info?.uri || null
                }
            });
            return { success: true, replaced };
        }
        catch (error) {
            if (this.isPrismaUniqueViolation(error))
                return { success: false, alreadyExists: true };
            return { success: false, error: "Database error" };
        }
    }
    async isTrackLiked(userId, song) {
        const track = TrackUtils.serialize(song);
        const result = await this.prisma.likedTrack.findUnique({
            where: { userId_track: { userId, track } },
            select: { id: true }
        });
        return Boolean(result);
    }
    async getUserLikedSongs(userId) {
        return await this.prisma.likedTrack.findMany({
            where: { userId },
            orderBy: { likedAt: "desc" }
        });
    }
    async clearUserLikedSongs(userId) {
        await this.prisma.likedTrack.deleteMany({ where: { userId } });
    }
    async removeFromLikedSongs(userId, song) {
        const track = TrackUtils.serialize(song);
        await this.prisma.likedTrack.deleteMany({
            where: { userId, track }
        });
    }
}
