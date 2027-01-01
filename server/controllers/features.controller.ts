/**
 * Dashboard API for community features: levels, giveaways, button roles, verification,
 * server logs, starboard, birthdays and custom commands.
 */
import { BONUS_KEYS } from '../services/features/featuresConfig.js';
import { Request, Response } from 'express';
import { getFeatures, saveFeatures, FeaturesConfig } from '../services/features/featuresConfig.js';
import { levels } from '../services/features/levels.service.js';
import { birthdays, giveaways, buttonRoles, buttonRolePanelsRepository, verification } from '../services/features/community.service.js';
import { guildFor, isSnowflake } from '../services/toolkit/toolkitConfig.js';
import { serverStats } from '../services/features/serverStats.service.js';
import { auditService } from '../services/audit.service.js';

const actor = (req: Request) => String((req as any).user?.userId || 'unknown');
const fail = (res: Response, err: any, code = 400) => res.status(code).json({ success: false, error: { message: err?.message || String(err) } });
const ok = (res: Response, data: unknown) => res.json({ success: true, data });
const ids = (v: unknown, max = 25) => (Array.isArray(v) ? v.filter(isSnowflake).slice(0, max) : []);
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown, min: number, max: number, def: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const snow = (v: unknown) => (isSnowflake(v) ? v : undefined);
const bool = (v: unknown) => Boolean(v);
const url = (v: unknown) => (/^https:\/\/\S{4,500}$/i.test(String(v || '').trim()) ? String(v).trim() : '');

async function channel(communityId: string, channelId: unknown) {
  const guild = await guildFor(communityId);
  if (!guild) throw new Error('The bot is not connected to this server right now.');
  const ch = isSnowflake(channelId) ? guild.channels.cache.get(channelId) : null;
  if (!ch) throw new Error('Pick a channel.');
  return ch;
}

export async function getFeaturesHandler(req: Request, res: Response) {
  try { ok(res, await getFeatures(req.params.communityId, true)); } catch (err) { fail(res, err, 500); }
}

export async function saveFeatureSectionHandler(req: Request, res: Response) {
  try {
    const { communityId, section } = req.params;
    const b = req.body || {};
    const cur = await getFeatures(communityId, true);
    let patch: Partial<FeaturesConfig>;
    if (section === 'levels') {
      const minXp = int(b.minXp, 1, 500, 15);
      patch = { levels: {
        enabled: bool(b.enabled), minXp, maxXp: Math.max(minXp, int(b.maxXp, 1, 500, 25)), cooldownSeconds: int(b.cooldownSeconds, 0, 3600, 60),
        announce: ['SAME_CHANNEL', 'CHANNEL', 'DM', 'OFF'].includes(b.announce) ? b.announce : 'SAME_CHANNEL', channelId: snow(b.channelId),
        message: str(b.message, 500) || cur.levels.message, noXpChannelIds: ids(b.noXpChannelIds, 100), noXpRoleIds: ids(b.noXpRoleIds, 50),
        rewards: (Array.isArray(b.rewards) ? b.rewards : []).filter((r: any) => isSnowflake(r?.roleId)).slice(0, 50).map((r: any) => ({ level: int(r.level, 1, 500, 5), roleId: r.roleId })).sort((x: any, y: any) => x.level - y.level),
        keepOldRewards: b.keepOldRewards !== false,
        highlights: { channelId: snow(b.highlights?.channelId), weekly: bool(b.highlights?.weekly), monthly: bool(b.highlights?.monthly), hour: int(b.highlights?.hour, 0, 23, 9), timezone: str(b.highlights?.timezone, 40) || 'Asia/Kolkata', lastWeekly: (cur.levels as any).highlights?.lastWeekly, lastMonthly: (cur.levels as any).highlights?.lastMonthly },
        cardImage: b.cardImage !== false, voiceTrack: b.voiceTrack !== false, voiceXpPerMinute: int(b.voiceXpPerMinute, 0, 100, 0), bonuses: Object.fromEntries(BONUS_KEYS.map((k) => [k, Boolean(b.bonuses?.[k])])), reactionXp: int(b.reactionXp, 0, 50, 0), reactionDailyLimit: int(b.reactionDailyLimit, 1, 500, 20), voiceRequireOthers: b.voiceRequireOthers !== false, voiceIgnoreMuted: b.voiceIgnoreMuted !== false,
      } };
    } else if (section === 'logs') {
      const e = b.events || {};
      patch = { logs: { enabled: bool(b.enabled), channelId: snow(b.channelId), events: {
        memberJoin: bool(e.memberJoin), memberLeave: bool(e.memberLeave), messageDelete: bool(e.messageDelete), messageEdit: bool(e.messageEdit),
        roleChange: bool(e.roleChange), nicknameChange: bool(e.nicknameChange), moderation: bool(e.moderation),
        voiceJoin: bool(e.voiceJoin), voiceLeave: bool(e.voiceLeave), voiceMove: bool(e.voiceMove), channelCreate: bool(e.channelCreate), channelDelete: bool(e.channelDelete), roleCreate: bool(e.roleCreate), roleDelete: bool(e.roleDelete), ban: bool(e.ban), unban: bool(e.unban), timeout: bool(e.timeout), inviteCreate: bool(e.inviteCreate), inviteDelete: bool(e.inviteDelete),
      } } };
    } else if (section === 'starboard') {
      patch = { starboard: { enabled: bool(b.enabled), channelId: snow(b.channelId), emoji: str(b.emoji, 64) || '⭐', threshold: int(b.threshold, 1, 100, 3), allowSelfStar: bool(b.allowSelfStar) } };
    } else if (section === 'birthdays') {
      const tz = str(b.timezone, 60) || 'Asia/Kolkata';
      try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw new Error('Unknown time zone.'); }
      patch = { birthdays: { ...cur.birthdays, enabled: bool(b.enabled), channelId: snow(b.channelId), roleId: snow(b.roleId), message: str(b.message, 500) || cur.birthdays.message, hour: int(b.hour, 0, 23, 9), timezone: tz, askOnJoin: bool(b.askOnJoin) } };
    } else if (section === 'verification') {
      patch = { verification: { enabled: bool(b.enabled), roleId: snow(b.roleId), removeRoleId: snow(b.removeRoleId), mode: b.mode === 'MATH' ? 'MATH' : 'BUTTON', message: str(b.message, 1000) || cur.verification.message, checks: { minAccountAgeDays: int(b.checks?.minAccountAgeDays, 0, 365, 0), requireAvatar: bool(b.checks?.requireAvatar), requireNickname: bool(b.checks?.requireNickname), requiredRoleIds: (Array.isArray(b.checks?.requiredRoleIds) ? b.checks.requiredRoleIds : []).map((x: any) => snow(x)).filter(Boolean).slice(0, 20) as string[], blockSuspicious: b.checks?.blockSuspicious !== false } } };
    } else if (section === 'customCommands') {
      const seen = new Set<string>();
      const commands = (Array.isArray(b.commands) ? b.commands : []).slice(0, 100).map((c: any) => ({
        name: str(c.name, 32).toLowerCase().replace(/[^a-z0-9_-]/g, ''), response: str(c.response, 2000), embed: bool(c.embed), deleteTrigger: bool(c.deleteTrigger),
      })).filter((c: any) => c.name && c.response && !seen.has(c.name) && seen.add(c.name));
      patch = { customCommands: { enabled: bool(b.enabled), prefix: str(b.prefix, 3) || '!', commands } };
    } else {
      return fail(res, 'Unknown section', 404);
    }
    const saved = await saveFeatures(communityId, patch);
    // Switching Server logs on without a channel creates our own Community Manager log channel.
    if (section === 'logs' && saved.logs.enabled && !saved.logs.channelId) await import('../integrations/discord/setupProvision.js').then(({ provisionForFeature }) => provisionForFeature(communityId, 'logs')).catch(() => undefined);
    await auditService.log({ communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'FEATURE_SETTINGS_UPDATED' as any, targetType: 'features', targetId: section }).catch(() => undefined);
    ok(res, saved);
  } catch (err) { fail(res, err); }
}

// ---------- levels ----------
export async function leaderboardHandler(req: Request, res: Response) {
  try {
    if (req.query.type === 'voice') return ok(res, await levels.voiceBoard(req.params.communityId, (['week', 'month'].includes(String(req.query.period)) ? req.query.period : 'all') as any, 100));
    const { restyleNames } = await import('../services/displayName.service.js');
    ok(res, await restyleNames(req.params.communityId, await levels.leaderboard(req.params.communityId, 100), 'userId', ['username']));
  } catch (err) { fail(res, err, 500); }
}
export async function setXpHandler(req: Request, res: Response) {
  try {
    if (!isSnowflake(req.body?.userId)) throw new Error('Enter a Discord user ID.');
    ok(res, await levels.setXp(req.params.communityId, req.body.userId, str(req.body.username, 80) || req.body.userId, int(req.body.xp, 0, 10_000_000, 0), req.body.countAsGain === false));
  } catch (err) { fail(res, err); }
}

export async function refreshHighlightsHandler(req: Request, res: Response) {
  try {
    const communityId = req.params.communityId;
    const f: any = await getFeatures(communityId);
    const chId = f.levels?.highlights?.channelId;
    if (!isSnowflake(chId)) throw new Error('Pick the channel for the highlights first and press Save.');
    const guild = await guildFor(communityId);
    const ch: any = guild?.channels?.cache?.get(chId);
    if (!ch?.send) throw new Error('The bot cannot reach that channel.');
    const { xpHighlights, jobs } = await import('../services/features/xpHighlights.service.js');
    const period = req.body?.period === 'month' ? 'month' : 'week';
    // Rebuilding past days can take a while, so it runs in the background and the answer comes from the status call.
    if (jobs.get(communityId)?.state !== 'running') {
      jobs.set(communityId, { state: 'running', startedAt: Date.now() });
      xpHighlights.refreshLatest(communityId, guild, ch, period)
        .then((result: any) => jobs.set(communityId, { state: 'done', result, ...(xpHighlights.lastStat.get(communityId) ? { backfill: xpHighlights.lastStat.get(communityId) } : {}) }))
        .catch((e: any) => jobs.set(communityId, { state: 'error', error: String(e?.message || e) }));
    }
    ok(res, { started: true });
  } catch (err) { fail(res, err); }
}
export async function highlightsStatusHandler(req: Request, res: Response) {
  try { const { jobs } = await import('../services/features/xpHighlights.service.js'); ok(res, jobs.get(req.params.communityId) || { state: 'idle' }); } catch (err) { fail(res, err, 500); }
}

// ---------- verification ----------
export async function postVerifyPanelHandler(req: Request, res: Response) {
  try { await verification.postPanel(req.params.communityId, await channel(req.params.communityId, req.body?.channelId)); ok(res, { posted: true }); }
  catch (err) { fail(res, err); }
}

// ---------- birthdays ----------
export async function listBirthdaysHandler(req: Request, res: Response) {
  try { ok(res, await birthdays.list(req.params.communityId)); } catch (err) { fail(res, err, 500); }
}

// ---------- button roles ----------
export async function listPanelsHandler(req: Request, res: Response) {
  try { ok(res, await buttonRolePanelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: req.params.communityId }] })); }
  catch (err) { fail(res, err, 500); }
}
export async function savePanelHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const buttons = (Array.isArray(b.buttons) ? b.buttons : []).filter((x: any) => isSnowflake(x?.roleId)).slice(0, 25).map((x: any) => ({ roleId: x.roleId, label: str(x.label, 80) || 'Role', emoji: str(x.emoji, 64) || undefined, style: ['AUTO', 'BLUE', 'GREEN', 'RED', 'GREY'].includes(x.style) ? x.style : 'AUTO', description: str(x.description, 200) || undefined, buttonText: str(x.buttonText, 40) || undefined, requiredRoleIds: (Array.isArray(x.requiredRoleIds) ? x.requiredRoleIds : []).filter(isSnowflake).slice(0, 10), blockedRoleIds: (Array.isArray(x.blockedRoleIds) ? x.blockedRoleIds : []).filter(isSnowflake).slice(0, 10) }));
    if (!buttons.length) throw new Error('Add at least one role button.');
    const data = { communityId, title: str(b.title, 200) || 'Pick your roles', description: str(b.description, 4000), mode: b.mode === 'ONE_ONLY' ? 'ONE_ONLY' : 'TOGGLE', layout: b.layout === 'CARDS' ? 'CARDS' : 'BUTTONS', thumbnailUrl: url(b.thumbnailUrl), imageUrl: url(b.imageUrl), footerText: str(b.footerText, 200), footerIconUrl: url(b.footerIconUrl), color: /^#?[0-9a-f]{6}$/i.test(String(b.color || '')) ? String(b.color).replace(/^#?/, '#') : '', buttons, requiredRoleIds: (Array.isArray(b.requiredRoleIds) ? b.requiredRoleIds : []).filter(isSnowflake).slice(0, 10), blockedRoleIds: (Array.isArray(b.blockedRoleIds) ? b.blockedRoleIds : []).filter(isSnowflake).slice(0, 10) };
    let panel: any;
    if (b.id) {
      const existing = await buttonRolePanelsRepository.getById(String(b.id)).catch(() => null);
      if (!existing || existing.communityId !== communityId) throw new Error('Panel not found.');
      panel = await buttonRolePanelsRepository.update(existing.id, data as any);
    } else {
      panel = await buttonRolePanelsRepository.create({ ...data, createdAt: new Date().toISOString() } as any);
    }
    if (isSnowflake(b.channelId)) panel = await buttonRoles.post(panel, await channel(communityId, b.channelId));
    ok(res, panel);
  } catch (err) { fail(res, err); }
}
export async function deletePanelHandler(req: Request, res: Response) {
  try {
    const p = await buttonRolePanelsRepository.getById(req.params.panelId).catch(() => null);
    if (!p || p.communityId !== req.params.communityId) throw new Error('Panel not found.');
    await buttonRolePanelsRepository.delete(p.id);
    ok(res, { deleted: true });
  } catch (err) { fail(res, err); }
}

// ---------- giveaways ----------
export async function listGiveawaysHandler(req: Request, res: Response) {
  try { ok(res, await giveaways.list(req.params.communityId)); } catch (err) { fail(res, err, 500); }
}
export async function startGiveawayHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    ok(res, await giveaways.start({
      communityId: req.params.communityId, channel: await channel(req.params.communityId, b.channelId), prize: str(b.prize, 200), description: str(b.description, 1000) || undefined,
      winners: int(b.winners, 1, 20, 1), durationMinutes: int(b.durationMinutes, 1, 43200, 60), hostId: actor(req).replace(/^usr_/, ''), requiredRoleId: snow(b.requiredRoleId),
    }));
  } catch (err) { fail(res, err); }
}
async function ownGiveaway(req: Request) {
  const list = await giveaways.list(req.params.communityId);
  const g = list.find((x) => x.id === req.params.giveawayId);
  if (!g) throw new Error('Giveaway not found.');
  return g;
}
export async function endGiveawayHandler(req: Request, res: Response) {
  try { const g = await ownGiveaway(req); ok(res, await giveaways.end(g.id, req.query.reroll === '1')); } catch (err) { fail(res, err); }
}
export async function cancelGiveawayHandler(req: Request, res: Response) {
  try { const g = await ownGiveaway(req); ok(res, await giveaways.cancel(g.id)); } catch (err) { fail(res, err); }
}

// ---------- dashboard home summary ----------
export async function homeSummaryHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const where = [{ field: 'communityId', operator: '==' as const, value: communityId }];
    const [{ applicationsRepository, interviewsRepository }, { ticketsRepository }, { strikesRepository }, { getToolkit }] = await Promise.all([
      import('../repositories/index.js'), import('../services/toolkit/tickets.service.js'), import('../services/toolkit/warningPolicy.service.js'), import('../services/toolkit/toolkitConfig.js'),
    ]);
    const [apps, interviews, tickets, strikes, gws, top, feat, kit, guild] = await Promise.all([
      applicationsRepository.list({ where } as any).catch(() => []),
      interviewsRepository.list({ where } as any).catch(() => []),
      ticketsRepository.list({ where } as any).catch(() => []),
      strikesRepository.list({ where } as any).catch(() => []),
      giveaways.list(communityId).catch(() => []),
      levels.leaderboard(communityId, 3).catch(() => []),
      getFeatures(communityId),
      getToolkit(communityId),
      guildFor(communityId),
    ]);
    const now = Date.now();
    const DAY = 86_400_000;
    const at = (x: any) => Date.parse(x.submittedAt || x.createdAt || '') || 0;
    const days = Array.from({ length: 14 }, (_, i) => {
      const start = new Date(now - (13 - i) * DAY); start.setHours(0, 0, 0, 0);
      const s = start.getTime();
      return { date: start.toISOString().slice(0, 10), count: (apps as any[]).filter((a) => at(a) >= s && at(a) < s + DAY).length };
    });
    const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    ok(res, {
      server: guild ? { name: guild.name, icon: guild.iconURL?.({ size: 128 }) || null, memberCount: guild.memberCount, online: true } : { online: false },
      waiting: (apps as any[]).filter((a) => ['SUBMITTED', 'UNDER_REVIEW', 'ESCALATED'].includes(a.status)).length,
      approved30d: (apps as any[]).filter((a) => a.status === 'APPROVED' && now - Date.parse(a.updatedAt || a.createdAt || '') < 30 * DAY).length,
      interviewsToday: (interviews as any[]).filter((i) => i.status === 'SCHEDULED' && Date.parse(i.scheduledAt || '') >= startToday.getTime() && Date.parse(i.scheduledAt || '') < startToday.getTime() + DAY).length,
      openTickets: (tickets as any[]).filter((t) => t.status !== 'CLOSED').length,
      warnings7d: (strikes as any[]).filter((s) => now - Date.parse(s.createdAt) < 7 * DAY).length,
      runningGiveaways: (gws as any[]).filter((g) => g.status === 'RUNNING').length,
      applicationsByDay: days,
      topMembers: top,
      features: {
        Tickets: kit.tickets.enabled, Warnings: kit.warnings.enabled, 'Role rules': kit.roleRules.enabled && kit.roleRules.rules.length > 0, 'Review rooms': kit.reviewRooms.enabled,
        Levels: feat.levels.enabled, Verification: feat.verification.enabled, Logs: feat.logs.enabled, Starboard: feat.starboard.enabled, Birthdays: feat.birthdays.enabled, 'Custom commands': feat.customCommands.enabled,
      },
    });
  } catch (err) { fail(res, err, 500); }
}

// ---------- server stats counters ----------
export async function listStatsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    ok(res, { counters: await serverStats.list(communityId), kinds: serverStats.kinds, existing: await serverStats.suggestExisting(communityId) });
  } catch (err) { fail(res, err, 500); }
}
export async function previewStatHandler(req: Request, res: Response) {
  try { ok(res, await serverStats.preview(req.params.communityId, req.body || {})); } catch (err) { fail(res, err); }
}
export async function saveStatHandler(req: Request, res: Response) {
  try {
    const saved = await serverStats.save(req.params.communityId, req.body || {});
    ok(res, saved);
  } catch (err) { fail(res, err); }
}
export async function refreshStatsHandler(req: Request, res: Response) {
  try { ok(res, await serverStats.refreshCommunity(req.params.communityId)); } catch (err) { fail(res, err); }
}
export async function deleteStatHandler(req: Request, res: Response) {
  try { ok(res, await serverStats.remove(req.params.communityId, req.params.id, req.query.channel === '1')); } catch (err) { fail(res, err); }
}

// ---------- growth reports ----------
export async function growthReportHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const { growthReports } = await import('../services/features/growthReports.service.js');
    if (req.method === 'PUT') return ok(res, await growthReports.save(communityId, req.body || {}));
    if (req.method === 'POST') return ok(res, await growthReports.send(communityId, req.body || {}));
    const s = await growthReports.get(communityId);
    const preview = await growthReports.build(communityId, ({ WEEKLY: 7, BIWEEKLY: 14, MONTHLY: 30 } as any)[String(req.query.frequency || s.frequency)] || 7).then((d) => ({ joins: d.joins, leaves: d.leaves, net: d.net, members: d.members, stayed: d.stayed, growthPct: d.growthPct, top: d.top, apps: d.apps, approved: d.approved, rejected: d.rejected })).catch(() => null);
    ok(res, { settings: s, preview });
  } catch (err) { fail(res, err); }
}

/**
 * Bring a member's current XP / level and reward balance over from another bot.
 * Each value goes to its own place (XP -> Levels, balance -> Rewards wallet); running the same file twice changes nothing.
 */
export async function importMembersHandler(req: Request, res: Response) {
  try {
    const communityId = req.params.communityId;
    const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 100) : [];
    const guild: any = await guildFor(communityId);
    const { wallet } = await import('../services/rewards/wallet.service.js');
    const results: { row: number; label: string; result: string; message?: string }[] = [];
    const { curveOf, levelFromXp, xpForLevel: xpForLv } = await import('../services/features/levels.service.js');
    const curve = await curveOf(req.params.communityId);
    const xpForLevel = (lv: number) => xpForLv(lv, curve);
    // Reward items are read once, not for every row.
    const allItems = rows.some((r) => String(r.rewardBalance ?? '').trim() !== '') ? await wallet.items(communityId, true) : [];
    const work = async (r: any, i: number) => {
      const row = Number(r.__row) || i + 2;
      let label = String(r.discordId || r.username || '').trim();
      if (['xp', 'level', 'nickname', 'rewardBalance'].every((k) => String(r[k] ?? '').trim() === '')) { results.push({ row, label, result: 'skipped', message: 'Nothing to change' }); return; }
      try {
        let id = String(r.discordId || '').trim();
        let name = String(r.username || '').trim().replace(/^@/, '');
        if (!isSnowflake(id) && name && guild) {
          const q = name.toLowerCase();
          const f = (await guild.members.fetch({ query: q, limit: 5 }).catch(() => null))?.find((m: any) => m.user.username.toLowerCase() === q || m.displayName.toLowerCase() === q);
          if (f) id = f.id;
        }
        if (!isSnowflake(id)) throw new Error('Member not found: add their Discord ID or exact username.');
        const member: any = guild ? (guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null)) : null;
        name = member?.user?.username || name || id; label = name;
        const did: string[] = [];
        const hasXp = String(r.xp ?? '').trim() !== '', hasLevel = String(r.level ?? '').trim() !== '';
        if (hasXp || hasLevel) {
          // Level is the one that counts: XP is kept only when it really belongs to that level, otherwise XP is worked out from the Level.
          let xp = hasXp ? Number(r.xp) : xpForLevel(Number(r.level));
          if (hasLevel) {
            const lv = Math.round(Number(r.level));
            if (!Number.isFinite(lv) || lv < 0 || lv > 1000) throw new Error('Level must be a number.');
            if (!hasXp || !Number.isFinite(xp) || levelFromXp(Math.max(0, xp), curve).level !== lv) xp = xpForLevel(lv);
          }
          if (!Number.isFinite(xp) || xp < 0) throw new Error('XP / Level must be a number.');
          const out: any = await levels.setXp(communityId, id, name, Math.min(10_000_000, Math.round(xp)), true);
          if (member) await levels.syncLevelRoles(communityId, member, out.level ?? 0).catch(() => undefined);
          did.push(`XP ${Math.round(xp)}`);
        }
        const nick = String(r.nickname ?? '').trim().slice(0, 32);
        if (nick && member && member.manageable && member.nickname !== nick && !(member.nickname == null && (nick === member.displayName || nick === member.user?.username || nick === member.user?.globalName))) { await member.setNickname(nick, 'Imported nickname').catch(() => { throw new Error('Could not set the nickname (is the member above the bot?).'); }); did.push(`nickname ${nick}`); }
        else if (nick && member && !member.manageable && member.nickname !== nick) throw new Error('The bot cannot change this member’s nickname (their role is above the bot’s).');
        const bal = String(r.rewardBalance ?? '').trim();
        if (bal !== '') {
          const target = Math.round(Number(bal));
          if (!Number.isFinite(target) || target < 0) throw new Error('Reward balance must be a number.');
          const items = allItems;
          const nm = String(r.rewardItem || '').trim();
          const item = nm ? items.find((x) => x.name.toLowerCase() === nm.toLowerCase()) : items.length === 1 ? items[0] : null;
          if (!item) throw new Error(nm ? `Reward item “${nm}” not found. Create it in Rewards → Wallet first.` : 'Write the reward item name (you have more than one).');
          const cur = await wallet.balance(communityId, id, item.id);
          const delta = target - cur.available;
          if (delta) await wallet.adjust(communityId, { itemId: item.id, memberId: id, memberName: name, amount: delta, note: 'Balance carried over from the old bot', by: 'import', silent: true });
          did.push(`${item.name} ${target}`);
        }
        if (!did.length) { results.push({ row, label, result: 'skipped', message: 'Nothing to change' }); return; }
        results.push({ row, label, result: 'updated', message: did.join(', ') });
      } catch (e: any) { results.push({ row, label, result: 'error', message: e.message }); }
    };
    // A few rows at a time: each row waits on Discord and the database, so this is much faster than one by one.
    for (let i = 0; i < rows.length; i += 5) await Promise.all(rows.slice(i, i + 5).map((r, j) => work(r, i + j)));
    results.sort((x, y) => x.row - y.row);
    ok(res, results);
  } catch (err) { fail(res, err); }
}

/** Everyone currently in the server (people only, no bots) with their Discord name, ID and nickname, for the import templates. */
export async function listPeopleHandler(req: Request, res: Response) {
  try {
    const guild: any = await guildFor(req.params.communityId);
    if (!guild) throw new Error('The bot is not connected to this server right now.');
    const { allMembers } = await import('../integrations/discord/memberFetch.js');
    const all = await allMembers(guild, true); // fresh from Discord so nicknames and names are complete
    const lv = new Map((await levels.sortedLevels(req.params.communityId).catch(() => [])).map((d: any) => [d.userId, d]));
    const rows = Array.from(all.values()).filter((m: any) => !m.user?.bot).map((m: any) => ({
      id: m.id, username: m.user?.username || '', displayName: m.user?.globalName || '', nickname: m.nickname || '',
      shownName: m.nickname || m.user?.globalName || m.user?.username || '', // what the member is called in the server
      xp: lv.get(m.id)?.xp ?? null,
    })).sort((a, b) => (a.nickname || a.displayName || a.username).localeCompare(b.nickname || b.displayName || b.username));
    ok(res, rows.slice(0, 20000));
  } catch (err) { fail(res, err); }
}
