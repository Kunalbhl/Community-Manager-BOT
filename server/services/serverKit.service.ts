/**
 * Server kit: ready-made server templates, an AI builder that turns a sentence into a server plan, and backups.
 * Nothing here ever deletes or edits an existing role or channel. Applying a plan only adds what is missing
 * (a role or channel whose name already matches is reused). Restoring a backup does the same.
 */
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { FirestoreRepository } from '../repositories/firestore.repository.js';
import { getToolkit, saveToolkit, guildFor } from './toolkit/toolkitConfig.js';
import { getFeatures, saveFeatures } from './features/featuresConfig.js';
import { words } from '../integrations/discord/setupProvision.js';
import { logger } from '../logging/logger.js';

export interface PlanRole { name: string; color?: string; hoist?: boolean }
export interface PlanChannel { name: string; type: 'text' | 'voice' | 'announcement'; topic?: string; readOnly?: boolean; staffOnly?: boolean }
export interface PlanCategory { name: string; staffOnly?: boolean; channels: PlanChannel[] }
export interface ServerPlan { title: string; roles: PlanRole[]; categories: PlanCategory[] }

const t = (name: string, topic?: string, o: Partial<PlanChannel> = {}): PlanChannel => ({ name, type: 'text', topic, ...o });
const v = (name: string, o: Partial<PlanChannel> = {}): PlanChannel => ({ name, type: 'voice', ...o });
const INFO: PlanCategory = { name: '📌 INFORMATION', channels: [t('📜・rules', 'Server rules', { readOnly: true }), t('📢・announcements', 'News and updates', { readOnly: true, }), t('👋・welcome', 'Say hello to new members', { readOnly: true })] };
const STAFF: PlanCategory = { name: '🛡️ STAFF', staffOnly: true, channels: [t('🛡️・staff-chat', 'Staff only'), t('📋・mod-log', 'Moderation log', { staffOnly: true })] };

export const TEMPLATES: { id: string; name: string; description: string; plan: ServerPlan }[] = [
  { id: 'gaming-clan', name: 'Gaming clan', description: 'Recruitment, squads, scrims and voice rooms for a clan.', plan: { title: 'Gaming clan', roles: [{ name: 'Leader', color: '#e74c3c', hoist: true }, { name: 'Officer', color: '#e67e22', hoist: true }, { name: 'Member', color: '#2ecc71' }, { name: 'Recruit', color: '#95a5a6' }], categories: [INFO, { name: '💬 COMMUNITY', channels: [t('💬・general'), t('📸・clips', 'Share your best plays'), t('💡・suggestions')] }, { name: '🎯 SQUADS', channels: [t('🎯・scrims', 'Practice matches and times'), t('📅・events'), t('🔎・looking-for-group')] }, { name: '🔊 VOICE', channels: [v('🔊 Lobby'), v('🎮 Squad 1'), v('🎮 Squad 2'), v('🎙️ Strategy')] }, STAFF] } },
  { id: 'esports-team', name: 'Esports team', description: 'Tryouts, roster, scrim schedule and staff rooms.', plan: { title: 'Esports team', roles: [{ name: 'Manager', color: '#9b59b6', hoist: true }, { name: 'Coach', color: '#3498db', hoist: true }, { name: 'Player', color: '#2ecc71', hoist: true }, { name: 'Trial', color: '#f1c40f' }, { name: 'Fan', color: '#95a5a6' }], categories: [INFO, { name: '🏆 TEAM', channels: [t('🏆・roster', 'Current roster', { readOnly: true }), t('📅・schedule', 'Scrims and matches', { readOnly: true }), t('📝・tryouts', 'Apply for a tryout')] }, { name: '💬 COMMUNITY', channels: [t('💬・general'), t('🎥・highlights')] }, { name: '🔊 VOICE', channels: [v('🔊 Lobby'), v('🎮 Scrim room'), v('🎙️ Review room')] }, STAFF] } },
  { id: 'study-group', name: 'Study group', description: 'Cohorts, subjects, study rooms and help desk.', plan: { title: 'Study group', roles: [{ name: 'Mentor', color: '#3498db', hoist: true }, { name: 'Student', color: '#2ecc71' }], categories: [INFO, { name: '📚 LEARNING', channels: [t('❓・questions', 'Ask anything'), t('📚・resources', 'Notes and links'), t('🏅・achievements', 'Celebrate progress')] }, { name: '💬 COMMUNITY', channels: [t('💬・general'), t('☕・off-topic')] }, { name: '🔊 STUDY ROOMS', channels: [v('📖 Study room 1'), v('📖 Study room 2'), v('🔇 Silent focus')] }, STAFF] } },
  { id: 'creator', name: 'Creator community', description: 'Fans, content drops, clips and member perks.', plan: { title: 'Creator community', roles: [{ name: 'Creator', color: '#e91e63', hoist: true }, { name: 'Moderator', color: '#3498db', hoist: true }, { name: 'Supporter', color: '#f1c40f' }, { name: 'Fan', color: '#95a5a6' }], categories: [INFO, { name: '🎬 CONTENT', channels: [t('🎬・new-uploads', 'New videos and streams', { readOnly: true }), t('🖼️・fan-art'), t('📸・clips')] }, { name: '💬 COMMUNITY', channels: [t('💬・general'), t('💡・suggestions'), t('🎉・giveaways', 'Giveaways and contests', { readOnly: true })] }, { name: '🔊 VOICE', channels: [v('🔊 Hangout'), v('🎙️ Stream chat')] }, STAFF] } },
  { id: 'roleplay', name: 'Roleplay server', description: 'Character applications, lore and in-character areas.', plan: { title: 'Roleplay server', roles: [{ name: 'Admin', color: '#e74c3c', hoist: true }, { name: 'Lore Staff', color: '#9b59b6', hoist: true }, { name: 'Citizen', color: '#2ecc71' }, { name: 'Applicant', color: '#95a5a6' }], categories: [INFO, { name: '📖 LORE', channels: [t('📖・world-lore', 'The story so far', { readOnly: true }), t('📝・character-applications'), t('🪪・character-sheets')] }, { name: '🎭 ROLEPLAY', channels: [t('🏙️・city'), t('🍺・tavern'), t('🌲・wilds')] }, { name: '💬 OUT OF CHARACTER', channels: [t('💬・ooc-chat'), t('💡・suggestions')] }, STAFF] } },
  { id: 'business-support', name: 'Business / support', description: 'Customer help, announcements, feedback and a team area.', plan: { title: 'Business / support', roles: [{ name: 'Team', color: '#3498db', hoist: true }, { name: 'Customer', color: '#2ecc71' }], categories: [INFO, { name: '🆘 SUPPORT', channels: [t('🆘・help', 'Ask for help or open a ticket'), t('🐞・bug-reports'), t('💡・feature-requests')] }, { name: '💬 COMMUNITY', channels: [t('💬・general'), t('🤝・partnerships')] }, STAFF] } },
];

const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const hex = (c?: string) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : undefined);

/** Makes sure an AI-written plan is small, valid and safe before anything is created. */
export function cleanPlan(raw: any): ServerPlan {
  const roles: PlanRole[] = (Array.isArray(raw?.roles) ? raw.roles : []).slice(0, 25).map((r: any) => ({ name: clean(r?.name, 60), color: hex(r?.color), hoist: Boolean(r?.hoist) })).filter((r: PlanRole) => r.name && !/^(admin(istrator)?|owner|@everyone|everyone)$/i.test(r.name) || /^admin$/i.test(r.name) && false);
  let n = 0;
  const categories: PlanCategory[] = (Array.isArray(raw?.categories) ? raw.categories : []).slice(0, 10).map((c: any) => ({
    name: clean(c?.name, 90), staffOnly: Boolean(c?.staffOnly),
    channels: (Array.isArray(c?.channels) ? c.channels : []).slice(0, 15).map((ch: any) => ({ name: clean(ch?.name, 90), type: ['voice', 'announcement'].includes(ch?.type) ? ch.type : 'text', topic: clean(ch?.topic, 200) || undefined, readOnly: Boolean(ch?.readOnly), staffOnly: Boolean(ch?.staffOnly) })).filter((ch: PlanChannel) => ch.name).filter(() => ++n <= 60),
  })).filter((c: PlanCategory) => c.name);
  if (!categories.length) throw new Error('The plan has no channels.');
  return { title: clean(raw?.title, 60) || 'Custom server', roles, categories };
}

export async function aiPlan(prompt: string): Promise<ServerPlan> {
  const { AIEngine } = await import('./ai/aiEngine.js');
  const p = AIEngine.getActiveProvider();
  if (!p || !p.isConfigured()) {
    // No AI key: pick the closest ready-made template by keywords.
    const q = words(prompt);
    const score = (tpl: typeof TEMPLATES[number]) => words(`${tpl.name} ${tpl.description} ${tpl.id}`).split(' ').filter((w) => w.length > 3 && q.includes(w)).length;
    return [...TEMPLATES].sort((a, b) => score(b) - score(a))[0].plan;
  }
  const r = await p.generateText(`Design a Discord server for: ${clean(prompt, 400)}`, {
    systemInstruction: 'You design Discord server layouts. Reply with ONLY JSON: {"title":string,"roles":[{"name":string,"color":"#rrggbb","hoist":boolean}],"categories":[{"name":string,"staffOnly":boolean,"channels":[{"name":string,"type":"text"|"voice"|"announcement","topic":string,"readOnly":boolean,"staffOnly":boolean}]}]}. Use an emoji at the start of category names and a emoji then "・" then lowercase-with-dashes for text channel names. At most 8 categories, 12 channels each, 12 roles. Never create Administrator or Owner roles. Include a staff-only category. Keep it useful, not bloated.',
    temperature: 0.4, maxTokens: 3000,
  });
  const m = r.text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The AI did not return a plan. Try describing the server in a different way.');
  return cleanPlan(JSON.parse(m[0]));
}

const chType = (x: PlanChannel) => (x.type === 'voice' ? ChannelType.GuildVoice : x.type === 'announcement' ? ChannelType.GuildAnnouncement : ChannelType.GuildText);
const same = (a: string, b: string) => words(a) === words(b);

export function previewPlan(guild: any, plan: ServerPlan) {
  const roleHas = (n: string) => guild.roles.cache.some((r: any) => same(r.name, n));
  const cats = Array.from(guild.channels.cache.values()).filter((c: any) => c.type === ChannelType.GuildCategory) as any[];
  return {
    title: plan.title,
    roles: plan.roles.map((r) => ({ ...r, exists: roleHas(r.name) })),
    categories: plan.categories.map((c) => {
      const cat = cats.find((x) => same(x.name, c.name));
      const kids = cat ? Array.from(guild.channels.cache.values()).filter((x: any) => x.parentId === cat.id) as any[] : [];
      return { ...c, exists: Boolean(cat), channels: c.channels.map((ch) => ({ ...ch, exists: Array.from(guild.channels.cache.values()).some((x: any) => x.type !== ChannelType.GuildCategory && same(x.name, ch.name) && (kids.includes(x) || true)) })) };
    }),
  };
}

export async function applyPlan(communityId: string, plan: ServerPlan) {
  const guild: any = await guildFor(communityId);
  if (!guild) throw new Error('The bot is not connected to this server.');
  const me = guild.members.me;
  if (!me?.permissions.has(P.ManageChannels) || !me.permissions.has(P.ManageRoles)) throw new Error('The bot needs “Manage Channels” and “Manage Roles” (or Administrator) to build the server.');
  const made = { roles: 0, categories: 0, channels: 0 }; const reused = { roles: 0, categories: 0, channels: 0 }; const errors: string[] = [];
  const roleOf = new Map<string, any>();
  for (const r of plan.roles) {
    let role = guild.roles.cache.find((x: any) => same(x.name, r.name));
    if (role) reused.roles++; else {
      role = await guild.roles.create({ name: r.name, color: hex(r.color) as any, hoist: Boolean(r.hoist), mentionable: false, reason: 'Community Manager: server template' }).catch((e: any) => { errors.push(`Role ${r.name}: ${e?.message}`); return null; });
      if (role) made.roles++;
    }
    if (role) roleOf.set(r.name, role);
  }
  const staffRoles = [...roleOf.entries()].filter(([n]) => /(staff|admin|mod|team|manager|leader|officer|coach|lore|mentor|creator)/i.test(n)).map(([, r]) => r);
  const everyone = guild.roles.everyone;
  for (const c of plan.categories) {
    const staffOnly = Boolean(c.staffOnly);
    const ow = (staff: boolean, readOnly: boolean) => [
      ...(staff ? [{ id: everyone.id, deny: [P.ViewChannel] }, ...staffRoles.map((r: any) => ({ id: r.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] }))] : readOnly ? [{ id: everyone.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] }] : []),
      ...(staff || readOnly ? [{ id: me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] }] : []),
    ];
    let cat = guild.channels.cache.find((x: any) => x.type === ChannelType.GuildCategory && same(x.name, c.name));
    if (cat) reused.categories++; else {
      cat = await guild.channels.create({ name: c.name, type: ChannelType.GuildCategory, permissionOverwrites: staffOnly ? ow(true, false) : [], reason: 'Community Manager: server template' }).catch((e: any) => { errors.push(`Category ${c.name}: ${e?.message}`); return null; });
      if (cat) made.categories++;
    }
    if (!cat) continue;
    for (const ch of c.channels) {
      if (guild.channels.cache.some((x: any) => x.type !== ChannelType.GuildCategory && same(x.name, ch.name))) { reused.channels++; continue; }
      const ok = await guild.channels.create({ name: ch.name, type: chType(ch), parent: cat.id, topic: ch.type === 'voice' ? undefined : ch.topic, permissionOverwrites: staffOnly ? undefined : ch.staffOnly ? ow(true, false) : ch.readOnly ? ow(false, true) : undefined, reason: 'Community Manager: server template' }).then(() => true).catch((e: any) => { errors.push(`Channel ${ch.name}: ${e?.message}`); return false; });
      if (ok) made.channels++;
    }
  }
  return { made, reused, errors };
}

// ---------------------------------------------------------------- backups
export interface BackupDoc { id: string; communityId: string; createdAt: string; label: string; auto: boolean; counts: { roles: number; channels: number }; data: string }
export const backupsRepository = new FirestoreRepository<BackupDoc>('serverBackups');

export async function snapshot(communityId: string, label: string, auto: boolean): Promise<Omit<BackupDoc, 'data'>> {
  const guild: any = await guildFor(communityId);
  if (!guild) throw new Error('The bot is not connected to this server.');
  const roles = Array.from(guild.roles.cache.values()).filter((r: any) => r.id !== guild.id && !r.managed).map((r: any) => ({ name: r.name, color: r.hexColor, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield.toString(), position: r.position }));
  const nameOf = (id: string) => (id === guild.id ? '@everyone' : guild.roles.cache.get(id)?.name);
  const channels = Array.from(guild.channels.cache.values()).filter((c: any) => !c.isThread?.()).map((c: any) => ({
    name: c.name, type: c.type, topic: c.topic || undefined, nsfw: c.nsfw || undefined, slowmode: c.rateLimitPerUser || undefined, position: c.rawPosition,
    parent: c.parent?.name, overwrites: Array.from(c.permissionOverwrites?.cache?.values?.() || []).filter((o: any) => o.type === 0 && nameOf(o.id)).map((o: any) => ({ role: nameOf(o.id), allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
  }));
  const [tk, ft] = await Promise.all([getToolkit(communityId), getFeatures(communityId, true)]);
  const data = JSON.stringify({ guildName: guild.name, roles, channels, settings: { toolkit: tk, features: ft } });
  if (data.length > 900_000) throw new Error('This server is too large to back up in one piece.');
  const id = `bk_${communityId}_${Date.now()}`;
  const doc: BackupDoc = { id, communityId, createdAt: new Date().toISOString(), label: clean(label, 60) || (auto ? 'Automatic backup' : 'Backup'), auto, counts: { roles: roles.length, channels: channels.length }, data };
  await backupsRepository.create(id, doc as any);
  // Keep the newest 7 automatic backups and 20 manual ones.
  const all = (await backupsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const [flag, keep] of [[true, 7], [false, 20]] as const) for (const old of all.filter((b) => b.auto === flag).slice(keep)) await backupsRepository.delete(old.id).catch(() => undefined);
  const { data: _d, ...meta } = doc; return meta;
}

export async function listBackups(communityId: string) {
  return (await backupsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(({ data, ...m }) => m);
}

/** Puts back what is missing (roles, categories, channels, permissions). Never deletes or edits what is there. Optionally restores the bot settings. */
export async function restore(communityId: string, backupId: string, withSettings: boolean) {
  const b = await backupsRepository.getById(backupId).catch(() => null);
  if (!b || b.communityId !== communityId) throw new Error('Backup not found.');
  const guild: any = await guildFor(communityId);
  if (!guild) throw new Error('The bot is not connected to this server.');
  const me = guild.members.me;
  if (!me?.permissions.has(P.ManageChannels) || !me.permissions.has(P.ManageRoles)) throw new Error('The bot needs “Manage Channels” and “Manage Roles” to restore.');
  const d = JSON.parse(b.data);
  const out = { roles: 0, channels: 0, errors: [] as string[], settings: false };
  const top = me.roles.highest.position;
  for (const r of [...d.roles].sort((a: any, b2: any) => b2.position - a.position)) {
    if (guild.roles.cache.some((x: any) => x.name === r.name)) continue;
    let perms = BigInt(r.permissions); if (perms & P.Administrator) perms &= ~P.Administrator; // never bring back admin powers by restore
    await guild.roles.create({ name: r.name, color: r.color === '#000000' ? undefined : r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: perms & me.permissions.bitfield, reason: 'Community Manager: restore' }).then(() => out.roles++).catch((e: any) => out.errors.push(`Role ${r.name}: ${e?.message}`));
  }
  const roleId = (name: string) => (name === '@everyone' ? guild.id : guild.roles.cache.find((x: any) => x.name === name)?.id);
  const ow = (list: any[]) => (list || []).map((o) => ({ id: roleId(o.role), allow: BigInt(o.allow), deny: BigInt(o.deny) })).filter((o) => o.id);
  const cats = [...d.channels].filter((c: any) => c.type === ChannelType.GuildCategory).sort((a: any, b2: any) => a.position - b2.position);
  for (const c of cats) {
    if (guild.channels.cache.some((x: any) => x.type === ChannelType.GuildCategory && x.name === c.name)) continue;
    await guild.channels.create({ name: c.name, type: ChannelType.GuildCategory, permissionOverwrites: ow(c.overwrites), reason: 'Community Manager: restore' }).then(() => out.channels++).catch((e: any) => out.errors.push(`Category ${c.name}: ${e?.message}`));
  }
  for (const c of [...d.channels].filter((x: any) => x.type !== ChannelType.GuildCategory).sort((a: any, b2: any) => a.position - b2.position)) {
    const parent = c.parent ? guild.channels.cache.find((x: any) => x.type === ChannelType.GuildCategory && x.name === c.parent) : undefined;
    if (guild.channels.cache.some((x: any) => x.type === c.type && x.name === c.name && (x.parentId || null) === (parent?.id || null))) continue;
    if (![ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice].includes(c.type)) continue;
    await guild.channels.create({ name: c.name, type: c.type, parent: parent?.id, topic: c.topic, nsfw: c.nsfw, rateLimitPerUser: c.slowmode, permissionOverwrites: ow(c.overwrites), reason: 'Community Manager: restore' }).then(() => out.channels++).catch((e: any) => out.errors.push(`Channel ${c.name}: ${e?.message}`));
  }
  void top;
  if (withSettings && d.settings) {
    // Channel and role ids in the settings only make sense if they still exist; the dashboard shows any that no longer do.
    const { id, communityId: _c, ...tk } = d.settings.toolkit || {}; const { id: _i, communityId: _c2, ...ft } = d.settings.features || {};
    await saveToolkit(communityId, tk as any).catch((e: any) => out.errors.push(`Settings: ${e?.message}`));
    await saveFeatures(communityId, ft as any).catch((e: any) => out.errors.push(`Features: ${e?.message}`));
    out.settings = true;
  }
  return out;
}

export async function autoBackupSweep() {
  try {
    const { communitiesRepository } = await import('../repositories/index.js');
    for (const c of await communitiesRepository.list({ limit: 500 } as any)) {
      const cfg: any = ((await getToolkit(c.id)) as any).serverKit;
      if (!cfg?.enabled || !cfg?.autoBackup) continue;
      const last = (await listBackups(c.id)).find((b) => b.auto);
      if (last && Date.now() - Date.parse(last.createdAt) < 24 * 3600_000) continue;
      await snapshot(c.id, 'Automatic backup', true).catch((e: any) => logger.warn(`[Backup] ${c.id}: ${e?.message}`));
    }
  } catch (e: any) { logger.warn(`[Backup] sweep: ${e?.message}`); }
}
