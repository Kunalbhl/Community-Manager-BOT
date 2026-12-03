/** Moderator commands: /timeout /untimeout /kick /ban /unban /purge /slowmode /lockdown /unlock. */
import { SlashCommandBuilder, ChatInputCommandInteraction, PermissionFlagsBits } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';
import { automod, tempBanRepository } from '../../../services/toolkit/automod.service.js';
import { activity, mentionNames } from '../../../services/activityLog.service.js';
import { serverLogs } from '../../../services/features/community.service.js';

type P = bigint;
const reply = (i: ChatInputCommandInteraction, content: string) => i.reply({ content, ephemeral: true, allowedMentions: { parse: [] } });

/** Builds a command that needs a Discord permission, checks it again at run time, then runs `run`. */
function mod(name: string, desc: string, perm: P, permName: string, build: (b: SlashCommandBuilder) => any, run: (i: ChatInputCommandInteraction, c: CommandContext) => Promise<void>): SlashCommandDefinition {
  return {
    data: build(new SlashCommandBuilder().setName(name).setDescription(desc).setDefaultMemberPermissions(perm).setDMPermission(false)),
    category: 'SECURITY_MODERATION', minimumRole: 'MEMBER', status: 'ACTIVE',
    async execute(i, c) {
      if (!i.memberPermissions?.has(perm)) { await reply(i, `⛔ You need the **${permName}** permission.`); return; }
      await run(i, c);
    },
  };
}
const why = (i: ChatInputCommandInteraction) => i.options.getString('reason') || 'No reason given';
const reasonOpt = (o: any) => o.setName('reason').setDescription('Reason (the member sees it)').setMaxLength(300);
const log = (c: CommandContext, i: ChatInputCommandInteraction, title: string, text: string) => {
  activity.record({ communityId: c.communityId, source: 'DISCORD', actorId: i.user.id, area: 'Moderation', summary: `${title.replace(/^\S+\s/, '')}: ${mentionNames(i.guild, text).replace(/\*\*/g, '').replace(/\n/g, ' · ')}`.slice(0, 280) });
  return serverLogs.send(c.communityId, i.guild, 'moderation', title, text).catch(() => undefined);
};
async function target(i: ChatInputCommandInteraction) {
  const user = i.options.getUser('member', true);
  if (user.id === i.user.id || user.bot && user.id === i.client.user?.id) { await reply(i, '⚠️ You can’t do that to this member.'); return null; }
  const m = await i.guild!.members.fetch(user.id).catch(() => null);
  return { user, m };
}
async function dm(user: any, text: string) { await user.send(text).catch(() => undefined); }

export const timeoutCommand = mod('timeout', 'Time a member out (they can’t talk or join voice)', PermissionFlagsBits.ModerateMembers, 'Timeout Members',
  (b) => b.addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('minutes').setDescription('How long, in minutes (max 40320 = 28 days)').setRequired(true).setMinValue(1).setMaxValue(40320)).addStringOption(reasonOpt),
  async (i, c) => {
    const t = await target(i); if (!t) return;
    if (!t.m?.moderatable) { await reply(i, '⚠️ I can’t time out that member (their role is above mine, or they are the owner).'); return; }
    const min = i.options.getInteger('minutes', true);
    await t.m.timeout(min * 60_000, `${why(i)} · by ${i.user.tag}`);
    await dm(t.user, `⏳ You were timed out in **${i.guild!.name}** for ${min} minute(s). Reason: ${why(i)}`);
    await log(c, i, '⏳ Member timed out', `<@${t.user.id}> for **${min} min** by <@${i.user.id}>\nReason: ${why(i)}`);
    await i.reply({ content: `⏳ <@${t.user.id}> timed out for **${min} min**. Reason: ${why(i)}`, allowedMentions: { parse: [] } });
  });

export const untimeoutCommand = mod('untimeout', 'End a member’s timeout', PermissionFlagsBits.ModerateMembers, 'Timeout Members',
  (b) => b.addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true)),
  async (i, c) => {
    const t = await target(i); if (!t) return;
    await t.m?.timeout(null, `Timeout ended by ${i.user.tag}`);
    await log(c, i, '✅ Timeout ended', `<@${t.user.id}> by <@${i.user.id}>`);
    await i.reply({ content: `✅ Timeout ended for <@${t.user.id}>.`, allowedMentions: { parse: [] } });
  });

export const kickCommand = mod('kick', 'Remove a member from the server (they can rejoin)', PermissionFlagsBits.KickMembers, 'Kick Members',
  (b) => b.addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true)).addStringOption(reasonOpt),
  async (i, c) => {
    const t = await target(i); if (!t) return;
    if (!t.m?.kickable) { await reply(i, '⚠️ I can’t kick that member (their role is above mine, or they are the owner).'); return; }
    await dm(t.user, `👢 You were removed from **${i.guild!.name}**. Reason: ${why(i)}`);
    await t.m.kick(`${why(i)} · by ${i.user.tag}`);
    await log(c, i, '👢 Member kicked', `<@${t.user.id}> by <@${i.user.id}>\nReason: ${why(i)}`);
    await i.reply({ content: `👢 <@${t.user.id}> was kicked. Reason: ${why(i)}`, allowedMentions: { parse: [] } });
  });

export const banCommand = mod('ban', 'Ban a member, for ever or for a set number of days', PermissionFlagsBits.BanMembers, 'Ban Members',
  (b) => b.addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true)).addIntegerOption((o) => o.setName('days').setDescription('Ban length in days (leave empty = permanent)').setMinValue(1).setMaxValue(365)).addStringOption(reasonOpt).addIntegerOption((o) => o.setName('delete_messages_days').setDescription('Also delete their messages from the last N days (0–7)').setMinValue(0).setMaxValue(7)),
  async (i, c) => {
    const t = await target(i); if (!t) return;
    if (t.m && !t.m.bannable) { await reply(i, '⚠️ I can’t ban that member (their role is above mine, or they are the owner).'); return; }
    const days = i.options.getInteger('days');
    await dm(t.user, `🔨 You were banned from **${i.guild!.name}**${days ? ` for ${days} day(s)` : ''}. Reason: ${why(i)}`);
    await i.guild!.members.ban(t.user.id, { reason: `${why(i)} · by ${i.user.tag}`, deleteMessageSeconds: (i.options.getInteger('delete_messages_days') || 0) * 86400 });
    if (days) await tempBanRepository.create(`${i.guildId}_${t.user.id}`, { id: `${i.guildId}_${t.user.id}`, communityId: c.communityId, guildId: i.guildId!, userId: t.user.id, unbanAt: new Date(Date.now() + days * 86_400_000).toISOString() }).catch(() => undefined);
    await log(c, i, '🔨 Member banned', `<@${t.user.id}> ${days ? `for **${days} day(s)**` : '**permanently**'} by <@${i.user.id}>\nReason: ${why(i)}`);
    await i.reply({ content: `🔨 <@${t.user.id}> was banned${days ? ` for **${days} day(s)**` : ''}. Reason: ${why(i)}`, allowedMentions: { parse: [] } });
  });

export const unbanCommand = mod('unban', 'Remove a ban (use the person’s Discord ID)', PermissionFlagsBits.BanMembers, 'Ban Members',
  (b) => b.addStringOption((o) => o.setName('user_id').setDescription('Discord ID of the banned person').setRequired(true)).addStringOption(reasonOpt),
  async (i, c) => {
    const id = i.options.getString('user_id', true).trim();
    const ok = await i.guild!.members.unban(id, `${why(i)} · by ${i.user.tag}`).then(() => true).catch(() => false);
    if (!ok) { await reply(i, '⚠️ That person is not banned, or the ID is wrong.'); return; }
    await tempBanRepository.delete(`${i.guildId}_${id}`).catch(() => undefined);
    await log(c, i, '♻️ Member unbanned', `<@${id}> by <@${i.user.id}>`);
    await i.reply({ content: `♻️ <@${id}> was unbanned.`, allowedMentions: { parse: [] } });
  });

export const purgeCommand = mod('purge', 'Delete the latest messages in this channel', PermissionFlagsBits.ManageMessages, 'Manage Messages',
  (b) => b.addIntegerOption((o) => o.setName('count').setDescription('How many messages (1–100)').setRequired(true).setMinValue(1).setMaxValue(100)).addUserOption((o) => o.setName('member').setDescription('Only this member’s messages')),
  async (i, c) => {
    const ch: any = i.channel;
    if (!ch?.bulkDelete) { await reply(i, '⚠️ I can’t delete messages here.'); return; }
    await i.deferReply({ ephemeral: true });
    const only = i.options.getUser('member');
    let msgs = Array.from((await ch.messages.fetch({ limit: 100 })).values()) as any[];
    if (only) msgs = msgs.filter((m) => m.author.id === only.id);
    const del = await ch.bulkDelete(msgs.slice(0, i.options.getInteger('count', true)), true).catch(() => null);
    const n = del?.size || 0;
    await log(c, i, '🧹 Messages purged', `**${n}** message(s) in <#${ch.id}>${only ? ` from <@${only.id}>` : ''} by <@${i.user.id}>`);
    await i.editReply(`🧹 Deleted **${n}** message(s).${n === 0 ? ' (Discord can only bulk-delete messages newer than 14 days.)' : ''}`);
  });

export const slowmodeCommand = mod('slowmode', 'Set how often members can post in this channel', PermissionFlagsBits.ManageChannels, 'Manage Channels',
  (b) => b.addIntegerOption((o) => o.setName('seconds').setDescription('Seconds between messages (0 = off, max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600)),
  async (i, c) => {
    const s = i.options.getInteger('seconds', true);
    await (i.channel as any).setRateLimitPerUser(s, `Slowmode by ${i.user.tag}`);
    await log(c, i, '🐢 Slowmode changed', `<#${i.channelId}> → **${s ? `${s}s` : 'off'}** by <@${i.user.id}>`);
    await i.reply({ content: s ? `🐢 Slowmode: one message every **${s}s**.` : '🐇 Slowmode is off.' });
  });

export const lockdownCommand = mod('lockdown', 'Stop everyone from writing (this channel, or the whole server)', PermissionFlagsBits.ManageChannels, 'Manage Channels',
  (b) => b.addStringOption((o) => o.setName('where').setDescription('Where to lock').setRequired(true).addChoices({ name: 'This channel only', value: 'channel' }, { name: 'The whole server', value: 'server' })).addIntegerOption((o) => o.setName('minutes').setDescription('Unlock automatically after N minutes (empty = until /unlock)').setMinValue(1).setMaxValue(1440)).addStringOption(reasonOpt),
  async (i, c) => {
    await i.deferReply();
    const only = i.options.getString('where', true) === 'channel';
    const n = await automod.lock(c.communityId, i.guild, i.user.id, i.options.getInteger('minutes') || 0, why(i), only ? i.channelId : undefined);
    await log(c, i, '🔒 Lockdown', `${only ? `<#${i.channelId}>` : `**${n} channels**`} locked by <@${i.user.id}>\nReason: ${why(i)}`);
    await i.editReply(`🔒 ${only ? 'This channel is' : `**${n} channels are**`} locked. Use **/unlock** to open ${only ? 'it' : 'them'} again.${i.options.getInteger('minutes') ? ` (Unlocks by itself in ${i.options.getInteger('minutes')} min.)` : ''}`);
  });

export const unlockCommand = mod('unlock', 'Open everything that /lockdown locked', PermissionFlagsBits.ManageChannels, 'Manage Channels',
  (b) => b,
  async (i, c) => {
    await i.deferReply();
    const n = await automod.unlock(c.communityId, i.guild, `Unlocked by ${i.user.tag}`);
    await log(c, i, '🔓 Unlocked', `${n} channel(s) by <@${i.user.id}>`);
    await i.editReply(n ? `🔓 Unlocked **${n}** channel(s).` : 'Nothing was locked.');
  });

export const modToolCommands: SlashCommandDefinition[] = [timeoutCommand, untimeoutCommand, kickCommand, banCommand, unbanCommand, purgeCommand, slowmodeCommand, lockdownCommand, unlockCommand];

/** /temprole add | remove | list */
export const tempRoleCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder().setName('temprole').setDescription('Give a role for a limited time').setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles).setDMPermission(false)
    .addSubcommand((s) => s.setName('add').setDescription('Give a member a role for some time')
      .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Role to give').setRequired(true))
      .addIntegerOption((o) => o.setName('amount').setDescription('How long').setRequired(true).setMinValue(1).setMaxValue(10000))
      .addStringOption((o) => o.setName('unit').setDescription('Minutes, hours or days').setRequired(true).addChoices({ name: 'minutes', value: 'minutes' }, { name: 'hours', value: 'hours' }, { name: 'days', value: 'days' }))
      .addStringOption(reasonOpt))
    .addSubcommand((s) => s.setName('remove').setDescription('Take a temporary role back now')
      .addUserOption((o) => o.setName('member').setDescription('Member').setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)))
    .addSubcommand((s) => s.setName('list').setDescription('Show active temporary roles')),
  category: 'SECURITY_MODERATION', minimumRole: 'MEMBER', status: 'ACTIVE',
  async execute(i, c) {
    if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) { await reply(i, '⛔ You need the **Manage Roles** permission.'); return; }
    const svc = await import('../../../services/toolkit/tempRoles.service.js');
    const sub = i.options.getSubcommand();
    if (sub === 'list') {
      const rows = (await svc.tempRoles.list(c.communityId)).slice(0, 25);
      await i.reply({ content: rows.length ? rows.map((r) => `<@${r.userId}> · <@&${r.roleId}> · ends <t:${Math.floor(Date.parse(r.expiresAt) / 1000)}:R>`).join('\n') : 'No temporary roles right now.', ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    const user = i.options.getUser('member', true); const role = i.options.getRole('role', true);
    if (sub === 'remove') {
      const ok = await svc.tempRoles.end(c.communityId, `${c.communityId}_${user.id}_${role.id}`, `ended by ${i.user.tag}`);
      await reply(i, ok ? `✅ Took **${role.name}** back from <@${user.id}>.` : '⚠️ That member has no active temporary role like that.');
      return;
    }
    try {
      const r = await svc.tempRoles.grant({ communityId: c.communityId, userIds: [user.id], roleId: role.id, ms: svc.toMs(i.options.getInteger('amount', true), i.options.getString('unit', true)), by: i.user.id, reason: i.options.getString('reason') || undefined });
      await i.reply({ content: r.given ? `🎭 <@${user.id}> has **${role.name}** until <t:${Math.floor(Date.parse(r.expiresAt) / 1000)}:f>.` : '⚠️ I couldn’t give that role (the member left, or the bot’s role is below it).', allowedMentions: { parse: [] } });
    } catch (e: any) { await reply(i, `⚠️ ${e.message}`); }
  },
};
modToolCommands.push(tempRoleCommand);
