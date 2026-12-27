/**
 * Gateway handlers for community features: XP, custom commands, server logs and starboard.
 * Kept separate from the core handlers so a failure here never affects recruitment flows.
 */
import { Client, Events } from 'discord.js';
import { logger } from '../../logging/logger.js';
import { communityForGuild } from '../../services/toolkit/toolkitConfig.js';
import { levels } from '../../services/features/levels.service.js';
import { serverLogs, starboard, customCommands } from '../../services/features/community.service.js';

const communityCache = new Map<string, { at: number; id: string }>();
async function communityOf(guildId: string): Promise<string> {
  const hit = communityCache.get(guildId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.id;
  const id = await communityForGuild(guildId);
  communityCache.set(guildId, { at: Date.now(), id });
  return id;
}

const safe = (where: string, fn: () => Promise<unknown>) => fn().catch((err) => logger.warn(`[Features] ${where}: ${err?.message}`));
const ts = (ms?: number | null) => (ms ? `<t:${Math.floor(ms / 1000)}:R>` : 'unknown');

/** Called from the main MessageCreate handler for every human message in a server. */
export async function onFeatureMessage(message: any) {
  const communityId = await communityOf(message.guild.id);
  const handled = await customCommands.onMessage(communityId, message).catch(() => false);
  if (!handled) await safe('levels', () => levels.onMessage(communityId, message));
}

export function attachFeatureHandlers(client: Client) {
  const nuke = (kind: 'channels' | 'roles' | 'bans' | 'kicks' | 'webhooks' | 'escalations', guildOf: (x: any) => any, idOf: (x: any) => string) => (x: any) => safe(`anti-nuke ${kind}`, async () => {
    const guild = guildOf(x); if (!guild) return;
    const { antiNuke } = await import('../../services/toolkit/antiNuke.service.js');
    await antiNuke.onEvent(await communityOf(guild.id), guild, kind, idOf(x));
  });
  client.on(Events.MessageCreate, (m: any) => safe('embed kit', async () => {
    if (!m.guild) return;
    const { onMessage } = await import('../../services/toolkit/embedKit.service.js');
    await onMessage(await communityOf(m.guild.id), m, client.user?.id);
  }));
  client.on(Events.WebhooksUpdate, nuke('webhooks', (c: any) => c.guild, (c: any) => c.id));
  client.on(Events.GuildRoleUpdate, (o: any, n: any) => {
    const DANGER = ['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'BanMembers', 'KickMembers', 'ManageWebhooks'];
    if (DANGER.some((p) => n.permissions.has(p) && !o.permissions.has(p))) nuke('escalations', (r: any) => r.guild, (r: any) => r.id)(n);
  });
  client.on(Events.GuildMemberAdd, (m: any) => { if (m.user?.bot) nuke('escalations', (x: any) => x.guild, (x: any) => x.id)(m); });
  client.on(Events.ChannelDelete, nuke('channels', (c: any) => c.guild, (c: any) => c.id));
  client.on(Events.GuildRoleDelete, nuke('roles', (r: any) => r.guild, (r: any) => r.id));
  client.on(Events.GuildBanAdd, nuke('bans', (b: any) => b.guild, (b: any) => b.user.id));
  client.on(Events.GuildMemberRemove, nuke('kicks', (m: any) => m.guild, (m: any) => m.id));
  client.on(Events.GuildMemberAdd, (member: any) => safe('growth join', async () => {
    const { growthReports } = await import('../../services/features/growthReports.service.js');
    await growthReports.track(member.guild.id, member.id, 'JOIN', !!member.user?.bot);
  }));
  client.on(Events.GuildMemberRemove, (member: any) => safe('growth leave', async () => {
    const { growthReports } = await import('../../services/features/growthReports.service.js');
    await growthReports.track(member.guild.id, member.id, 'LEAVE', !!member.user?.bot);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('welcome join', async () => {
    const { welcomeOnboardingService } = await import('../../services/welcomeOnboarding.service.js');
    await welcomeOnboardingService.welcomeOnJoin(await communityOf(member.guild.id), member);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('raid protection', async () => {
    const { automod } = await import('../../services/toolkit/automod.service.js');
    await automod.onJoin(await communityOf(member.guild.id), member);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('log join', async () => {
    const c = await communityOf(member.guild.id);
    await serverLogs.send(c, member.guild, 'memberJoin', '📥 Member joined', `<@${member.id}> · ${member.user.username}`, [{ name: 'Account created', value: ts(member.user.createdTimestamp), inline: true }, { name: 'Members', value: String(member.guild.memberCount), inline: true }]);
  }));

  // Bots that join get the bot role chosen in Members & onboarding.
  client.on(Events.GuildMemberAdd, (member: any) => safe('bot role', async () => {
    if (!member.user.bot) return;
    const { getToolkit } = await import('../../services/toolkit/toolkitConfig.js');
    const roleId = ((await getToolkit(await communityOf(member.guild.id))).roleRules as any).botRoleId;
    if (roleId && member.guild.roles.cache.has(roleId)) await member.roles.add(roleId, 'Community Manager: role for bots').catch(() => undefined);
  }));

  // Optional: ask new members for their birthday in a DM (they can skip; nothing is required).
  client.on(Events.GuildMemberAdd, (member: any) => safe('birthday ask', async () => {
    if (member.user.bot) return;
    const c = await communityOf(member.guild.id);
    const cfg = (await (await import('../../services/features/featuresConfig.js')).getFeatures(c)).birthdays;
    if (!cfg.enabled || !cfg.askOnJoin) return;
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = await import('discord.js');
    await new Promise((r) => setTimeout(r, 15_000)); // after the welcome, not on top of it
    await member.send({
      content: `👋 Welcome to [**${member.guild.name || 'the server'}**](https://discord.com/channels/${member.guild.id || ''})! Would you like the server to celebrate your birthday? It’s completely optional; only the day and month are saved.`,
      components: [new ActionRowBuilder<any>().addComponents(
        new ButtonBuilder().setCustomId(`cm:bday:ask:${member.guild.id}`).setLabel('Share my birthday').setEmoji('🎂').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`cm:bday:skip:${member.guild.id}`).setLabel('No thanks').setEmoji('🙅').setStyle(ButtonStyle.Secondary),
      )],
    }).catch(() => undefined); // DMs closed: nothing to do
  }));

  client.on(Events.GuildMemberRemove, (member: any) => safe('invite rewards leave', async () => {
    const { inviteRewards } = await import('../../services/rewards/inviteRewards.service.js');
    await inviteRewards.onMemberLeft(await communityOf(member.guild.id), member.id);
    const { recruiterBoards } = await import('../../services/recruitment/recruiterBoards.service.js');
    await recruiterBoards.removeRecruiter(await communityOf(member.guild.id), member.id);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('apply DM', async () => {
    if (member.user?.bot) return;
    await new Promise((r) => setTimeout(r, 4000)); // let the blacklist check act first
    if (!member.guild.members.cache.has(member.id)) return; // removed meanwhile
    const { discordRecruitment } = await import('../../services/recruitment/discordRecruitment.service.js');
    await discordRecruitment.welcomeDm(await communityOf(member.guild.id), member);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('blacklist join', async () => {
    const { onJoin } = await import('../../services/blacklist/blacklistGuard.service.js');
    await onJoin(await communityOf(member.guild.id), member);
  }));
  client.on(Events.GuildMemberAdd, (member: any) => safe('invite rewards rejoin', async () => {
    if (member.user?.bot) return;
    const { inviteRewards } = await import('../../services/rewards/inviteRewards.service.js');
    await inviteRewards.onMemberJoined(await communityOf(member.guild.id), member.id);
  }));
  client.on(Events.GuildMemberRemove, (member: any) => safe('leave message', async () => {
    const { leaveMessages } = await import('../../services/leaveMessages.service.js');
    await leaveMessages.onMemberLeft(await communityOf(member.guild.id), member);
  }));
  client.on(Events.GuildMemberRemove, (member: any) => safe('log leave', async () => {
    const c = await communityOf(member.guild.id);
    const roles = member.roles?.cache ? Array.from(member.roles.cache.values()).filter((r: any) => r.id !== member.guild.id).map((r: any) => `<@&${r.id}>`).join(' ') : '';
    await serverLogs.send(c, member.guild, 'memberLeave', '📤 Member left', `<@${member.id}> · ${member.user?.username || member.id}`, [{ name: 'Joined', value: ts(member.joinedTimestamp), inline: true }, { name: 'Roles', value: roles || 'None' }]);
  }));

  client.on(Events.MessageDelete, (message: any) => safe('log delete', async () => {
    if (!message.guild || message.author?.bot) return;
    const c = await communityOf(message.guild.id);
    await serverLogs.send(c, message.guild, 'messageDelete', '🗑️ Message deleted', message.content || '*(content not cached)*', [{ name: 'Author', value: message.author ? `<@${message.author.id}>` : 'unknown', inline: true }, { name: 'Channel', value: `<#${message.channel.id}>`, inline: true }]);
  }));

  client.on(Events.MessageUpdate, (before: any, after: any) => safe('log edit', async () => {
    if (!after.guild || after.author?.bot || before.content === after.content || !before.content) return;
    const c = await communityOf(after.guild.id);
    await serverLogs.send(c, after.guild, 'messageEdit', '✏️ Message edited', `[Jump to message](${after.url})`, [{ name: 'Before', value: before.content }, { name: 'After', value: after.content || '—' }, { name: 'Author', value: `<@${after.author.id}>`, inline: true }, { name: 'Channel', value: `<#${after.channel.id}>`, inline: true }]);
  }));

  client.on(Events.GuildMemberUpdate, (before: any, after: any) => safe('log member update', async () => {
    const c = await communityOf(after.guild.id);
    if (before.nickname !== after.nickname) {
      await serverLogs.send(c, after.guild, 'nicknameChange', '🏷️ Nickname changed', `<@${after.id}>`, [{ name: 'Before', value: before.nickname || '*(none)*', inline: true }, { name: 'After', value: after.nickname || '*(none)*', inline: true }]);
    }
    if (!before.roles?.cache || !after.roles?.cache) return;
    const added = after.roles.cache.filter((r: any) => !before.roles.cache.has(r.id));
    const removed = before.roles.cache.filter((r: any) => !after.roles.cache.has(r.id));
    if (added.size || removed.size) {
      await serverLogs.send(c, after.guild, 'roleChange', '🎭 Roles changed', `<@${after.id}>`, [
        ...(added.size ? [{ name: 'Added', value: added.map((r: any) => `<@&${r.id}>`).join(' ') }] : []),
        ...(removed.size ? [{ name: 'Removed', value: removed.map((r: any) => `<@&${r.id}>`).join(' ') }] : []),
      ]);
    }
  }));

  // ---- extra server-log events (each one is a switch in Moderation → Server logs) ----
  const log = (guild: any, event: any, title: string, text: string, fields: { name: string; value: string; inline?: boolean }[] = []) =>
    communityOf(guild.id).then((c) => serverLogs.send(c, guild, event, title, text, fields));
  client.on(Events.VoiceStateUpdate, (a: any, b: any) => safe('log voice', async () => {
    const m = b.member || a.member; if (!m || m.user?.bot) return;
    if (!a.channelId && b.channelId) await log(b.guild, 'voiceJoin', '🔊 Joined voice', `<@${m.id}> joined <#${b.channelId}>`);
    else if (a.channelId && !b.channelId) await log(a.guild, 'voiceLeave', '🔇 Left voice', `<@${m.id}> left <#${a.channelId}>`);
    else if (a.channelId && b.channelId && a.channelId !== b.channelId) await log(b.guild, 'voiceMove', '🔀 Moved voice channel', `<@${m.id}> moved <#${a.channelId}> → <#${b.channelId}>`);
  }));
  client.on(Events.ChannelCreate, (ch: any) => safe('log channel create', async () => { if (ch.guild) await log(ch.guild, 'channelCreate', '➕ Channel created', `<#${ch.id}> · ${ch.name}`); }));
  client.on(Events.ChannelDelete, (ch: any) => safe('log channel delete', async () => { if (ch.guild) await log(ch.guild, 'channelDelete', '➖ Channel deleted', `#${ch.name}`); }));
  client.on(Events.GuildRoleCreate, (r: any) => safe('log role create', async () => { await log(r.guild, 'roleCreate', '➕ Role created', `<@&${r.id}> · ${r.name}`); }));
  client.on(Events.GuildRoleDelete, (r: any) => safe('log role delete', async () => { await log(r.guild, 'roleDelete', '➖ Role deleted', `@${r.name}`); }));
  client.on(Events.GuildBanAdd, (ban: any) => safe('blacklist ban', async () => {
    const full = ban.partial ? await ban.fetch().catch(() => ban) : ban;
    const { addBanEntry } = await import('../../services/blacklist/blacklistGuard.service.js');
    await addBanEntry(await communityOf(ban.guild.id), ban.user, full.reason);
  }));
  client.on(Events.GuildBanAdd, (ban: any) => safe('log ban', async () => { await log(ban.guild, 'ban', '🔨 Member banned', `<@${ban.user.id}> · ${ban.user.username}`, [{ name: 'Reason', value: ban.reason || 'No reason given' }]); }));
  client.on(Events.GuildBanRemove, (ban: any) => safe('log unban', async () => { await log(ban.guild, 'unban', '♻️ Member unbanned', `<@${ban.user.id}> · ${ban.user.username}`); }));
  client.on(Events.InviteCreate, (inv: any) => safe('log invite create', async () => { if (inv.guild) await log(inv.guild, 'inviteCreate', '🔗 Invite created', `Code **${inv.code}** in <#${inv.channelId}>${inv.inviter ? ` by <@${inv.inviter.id}>` : ''}`); }));
  client.on(Events.InviteDelete, (inv: any) => safe('log invite delete', async () => { if (inv.guild) await log(inv.guild, 'inviteDelete', '🔗 Invite deleted', `Code **${inv.code}**`); }));
  // Role-based recruiter-code series: an approved member who was waiting gets their code once they receive one of the chosen roles.
  // Role rules marked "also current members" run by themselves whenever someone's roles change.
  client.on(Events.GuildMemberUpdate, (before: any, after: any) => safe('role rules auto', async () => {
    if (after.user?.bot || before.roles?.cache?.size === after.roles?.cache?.size && [...after.roles.cache.keys()].every((k: string) => before.roles.cache.has(k))) return;
    const { roleRules } = await import('../../services/toolkit/roleRules.service.js');
    await roleRules.syncMember(await communityOf(after.guild.id), after);
  }));

  client.on(Events.GuildMemberUpdate, (before: any, after: any) => safe('code on role', async () => {
    if (!before.roles?.cache || !after.roles?.cache || after.user?.bot) return;
    if (!after.roles.cache.some((r: any) => !before.roles.cache.has(r.id))) return;
    const c = await communityOf(after.guild.id);
    const { issuePendingCodeOnRole } = await import('../../controllers/toolkit.controller.js');
    await issuePendingCodeOnRole(c, after);
  }));
  client.on(Events.GuildMemberUpdate, (a: any, b: any) => safe('log timeout', async () => {
    const was = a.communicationDisabledUntilTimestamp || 0, now = b.communicationDisabledUntilTimestamp || 0;
    if (now > Date.now() && now !== was) await log(b.guild, 'timeout', '⏳ Member timed out', `<@${b.id}> until <t:${Math.floor(now / 1000)}:f>`);
  }));

  client.on(Events.MessageReactionAdd, (reaction: any, user: any) => safe('starboard', async () => {
    if (user.bot) return;
    const guild = reaction.message?.guild;
    if (!guild) return;
    await starboard.onReaction(await communityOf(guild.id), reaction, user);
  }));

  client.on(Events.MessageReactionAdd, (reaction: any, user: any) => safe('reaction xp', async () => {
    if (user.bot || !reaction.message?.guild) return;
    await levels.onReaction(await communityOf(reaction.message.guild.id), reaction, user);
  }));

  logger.info('[Features] Levels, logs, starboard and custom commands are listening.');
}
