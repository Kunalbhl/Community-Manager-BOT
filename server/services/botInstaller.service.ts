import { AuditLogEvent } from 'discord.js';
import { logger } from '../logging/logger.js';
import { platformServersRepository, usersRepository, platformUsersRepository } from '../repositories/index.js';
import { discordService } from '../integrations/discord/discord.service.js';

/**
 * Who added the bot to a server, and who authorized it in the dashboard.
 *  - "Added by": Discord's audit log entry for the bot joining (Discord keeps these ~45 days).
 *  - "Authorized by": the dashboard user who connected the server.
 */
function liveClient(): any {
  try { return discordService.isConnected() ? (discordService as any)['client'] : null; } catch { return null; }
}

export async function findBotAdder(guild: any): Promise<{ id: string; name: string } | null> {
  try {
    const botId = guild.client?.user?.id;
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 50 });
    const entry = logs.entries.find((e: any) => e.target?.id === botId);
    const ex = entry?.executor;
    if (!ex) return null;
    return { id: ex.id, name: ex.globalName || ex.username || ex.id };
  } catch (err) {
    logger.warn(`[BotInstaller] audit log unavailable for ${guild?.id}: ${(err as Error).message}`);
    return null;
  }
}

async function platformServerByGuild(guildId: string): Promise<any | null> {
  const rows = await platformServersRepository.list({ where: [{ field: 'guildId', operator: '==', value: guildId }], limit: 1 });
  return rows[0] || null;
}

/** Called when the bot joins/registers: remember who added it (only once). */
export async function captureAdder(guild: any): Promise<void> {
  try {
    const ps = await platformServerByGuild(guild.id);
    if (!ps || ps.addedByDiscordId || ps.addedByCheckedAt) return;
    const a = await findBotAdder(guild);
    await platformServersRepository.update(ps.id, { addedByDiscordId: a?.id, addedByName: a?.name, addedByCheckedAt: new Date().toISOString() } as any);
  } catch (err) { logger.warn(`[BotInstaller] captureAdder failed: ${(err as Error).message}`); }
}

/** Called when a dashboard user connects a server: remember who authorized it (only once). */
export async function captureAuthorizer(guildId: string, userId?: string): Promise<void> {
  if (!userId) return;
  try {
    const ps = await platformServerByGuild(guildId);
    if (!ps || ps.authorizedByUserId) return;
    const u: any = await usersRepository.getById(userId).catch(() => null);
    await platformServersRepository.update(ps.id, {
      authorizedByUserId: userId,
      authorizedByName: u?.username || u?.displayName || undefined,
      authorizedByDiscordId: u?.discordId || u?.discordUserId || undefined,
      authorizedAt: new Date().toISOString(),
    } as any);
  } catch (err) { logger.warn(`[BotInstaller] captureAuthorizer failed: ${(err as Error).message}`); }
}

/** For servers that existed before this was recorded: look once (a few at a time), then remember the answer. */
export async function backfillAdders(servers: any[], max = 5): Promise<void> {
  const client = liveClient();
  if (!client) return;
  const todo = servers.filter((s) => s.guildId && s.guildId !== 'unlinked' && !s.addedByDiscordId && !s.addedByCheckedAt).slice(0, max);
  await Promise.all(todo.map(async (s) => {
    try {
      const guild = client.guilds.cache.get(s.guildId);
      if (!guild) return;
      const a = await findBotAdder(guild);
      const patch: any = { addedByDiscordId: a?.id, addedByName: a?.name, addedByCheckedAt: new Date().toISOString() };
      await platformServersRepository.update(s.id, patch).catch(() => undefined);
      Object.assign(s, patch);
    } catch { /* ignore */ }
  }));
}

/** Discord id -> display name, from what we already know, then Discord itself. */
export async function nameForDiscordIds(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return out;
  try {
    const [pus, us] = await Promise.all([platformUsersRepository.list(), usersRepository.list()]);
    for (const p of pus as any[]) if (want.includes(p.discordId || p.id) && p.username) out.set(p.discordId || p.id, p.username);
    for (const u of us as any[]) { const d = u.discordId || u.discordUserId; if (d && want.includes(d) && u.username && !out.has(d)) out.set(d, u.username); }
  } catch { /* ignore */ }
  const client = liveClient();
  if (client) {
    await Promise.all(want.filter((i) => !out.has(i)).slice(0, 20).map(async (i) => {
      try { const u = await client.users.fetch(i); out.set(i, u.globalName || u.username); } catch { /* ignore */ }
    }));
  }
  return out;
}
