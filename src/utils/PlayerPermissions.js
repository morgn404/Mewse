import { PermissionFlagsBits } from "discord.js";

export function canManage(guild, member) {
    return guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

export async function djError(client, guild, member) {
    if (canManage(guild, member))
        return null;
    let settings = client.guildCache.get(guild.id);
    if (!settings || Date.now() - settings.timestamp > 60_000) {
        try {
            const [dj, roles] = await Promise.all([client.db.getDj(guild.id), client.db.getRoles(guild.id)]);
            settings = { djMode: Boolean(dj?.mode), djRoles: roles.map(role => role.roleId) };
            client.updateGuildCache(guild.id, settings);
        }
        catch {
            return "I couldn't verify DJ permissions. Please try again.";
        }
    }
    if (!settings.djMode || settings.djRoles.some(id => member.roles.cache.has(id)))
        return null;
    return "You need a DJ role or Manage Server permission.";
}

export function voiceError(client, guild, member) {
    const channel = member?.voice?.channel;
    if (!channel)
        return "You must be in a voice channel.";
    const active = guild.members.me?.voice.channelId ?? client.queue.get(guild.id)?.voiceChannelId;
    if (active && active !== channel.id)
        return "You must be in my voice channel.";
    return null;
}
