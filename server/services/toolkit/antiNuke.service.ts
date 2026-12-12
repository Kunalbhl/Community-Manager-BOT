/**
 * Anti-nuke: protects the server from a compromised or rogue admin.
 * Watches channel deletions, role deletions, bans and kicks. When one person does too many of them in a short time
 * the bot removes that person's powerful roles (or bans them) and alerts the staff. The server owner, the bot,
 * and people on the trusted list are never touched.
 */
import { AuditLogEvent } from 'discord.js';
import { getToolkit } from './toolkitConfig.js';
import { activity } from '../activityLog.service.js';
import { serverLogs } from '../features/community.service.js';
import { logger } from '../../logging/logger.js';

type Kind = 'channels' | 'roles' | 'bans' | 'kicks' | 'webhooks' | 'escalations';
const LABEL: Record<Kind, string> = { channels: 'deleted channels', roles: 'deleted roles', bans: 'banned members', kicks: 'kicked members', webhooks: 'created or deleted webhooks', escalations: 'tried to hand out powerful permissions or add bots' };
const AUDIT: Record<Kind, AuditLogEvent> = { channels: AuditLogEvent.ChannelDelete, roles: AuditLogEvent.RoleDelete, bans: AuditLogEvent.MemberBanAdd, kicks: AuditLogEvent.MemberKick, webhooks: AuditLogEvent.WebhookCreate, escalations: AuditLogEvent.RoleUpdate };
const hits = new Map<string, number[]>();
const handled = new Map<string, number>();
const DANGEROUS = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'BanMembers', 'KickMembers', 'ManageWebhooks'] as const;

async function executorOf(guild: any, kind: Kind, targetId: string): Promise<string | null> {
  if (kind === 'webhooks') {
    for (const type of [AuditLogEvent.WebhookCreate, AuditLogEvent.WebhookDelete]) {
      const l = await guild.fetchAuditLogs({ type, limit: 3 }).catch(() => null);
      const e = l?.entries?.find((x: any) => Date.now() - x.createdTimestamp < 15_000); if (e?.executorId) return e.executorId;
    }
    return null;
  }
  if (kind === 'escalations') {
    for (const type of [AuditLogEvent.RoleUpdate, AuditLogEvent.BotAdd]) {
      const l = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
      const e = l?.entries?.find((x: any) => x.targetId === targetId && Date.now() - x.createdTimestamp < 15_000); if (e?.executorId) return e.executorId;
    }
    return null;
  }
  const logs = await guild.fetchAuditLogs({ type: AUDIT[kind], limit: 5 }).catch(() => null);
  const entry = logs?.entries?.find((e: any) => (kind === 'channels' || kind === 'roles' ? e.targetId === targetId : e.targetId === targetId) && Date.now() - e.createdTimestamp < 15_000);
  return entry?.executorId || null;
}

export const antiNuke = {
  /** Called by the gateway handlers when something is deleted, banned or kicked. */
  async onEvent(communityId: string, guild: any, kind: Kind, targetId: string) {
    const cfg: any = (await getToolkit(communityId)).automod.antiNuke;
    if (!cfg?.enabled || cfg[kind] === false) return;
    const who = await executorOf(guild, kind, targetId);
    if (!who || who === guild.ownerId || who === guild.client.user.id || (cfg.trustedUserIds || []).includes(who)) return;
    const key = `${communityId}_${who}_${kind}`;
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < cfg.seconds * 1000);
    list.push(now); hits.set(key, list);
    if (list.length < (kind === 'escalations' ? Math.min(2, cfg.limit) : cfg.limit) || now - (handled.get(`${communityId}_${who}`) || 0) < 60_000) return;
    handled.set(`${communityId}_${who}`, now);

    const member = await guild.members.fetch(who).catch(() => null);
    let did = 'Alert only';
    if (member && cfg.action === 'BAN') {
      did = await member.ban({ reason: `Anti-nuke: ${list.length} ${LABEL[kind]} in ${cfg.seconds}s` }).then(() => 'Banned').catch(() => 'Could not ban (check the bot’s role is above theirs)');
    } else if (member && cfg.action === 'STRIP') {
      const remove = member.roles.cache.filter((r: any) => !r.managed && r.id !== guild.id && DANGEROUS.some((p) => r.permissions.has(p)));
      did = remove.size
        ? await member.roles.remove(remove, 'Anti-nuke').then(() => `Removed ${remove.size} powerful role(s): ${remove.map((r: any) => r.name).join(', ')}`).catch(() => 'Could not remove roles (check the bot’s role is above theirs)')
        : 'Has no removable powerful role (their power may come from a bot or an integration role)';
    }
    activity.record({ communityId, source: 'BOT', actorId: 'ANTINUKE', area: 'Moderation', summary: `Anti-nuke: ${who} ${LABEL[kind]} ×${list.length}. ${did}`.slice(0, 280) });
    import('../push.service.js').then((m) => m.pushService.toStaff(communityId, 'alert', 'Anti-nuke triggered', `${LABEL[kind]} ×${list.length} by one person. ${did}`)).catch(() => undefined);
    await serverLogs.send(communityId, guild, 'moderation', '🚨 Anti-nuke triggered', `<@${who}> ${LABEL[kind]} **${list.length}** in ${cfg.seconds} seconds.\n**${did}**`, [{ name: 'What to do', value: 'Check the server’s audit log. If this was a mistake, add them to the trusted people in Moderation → Auto-moderation.' }]).catch((e: any) => logger.warn(`[AntiNuke] log: ${e?.message}`));
  },
};
