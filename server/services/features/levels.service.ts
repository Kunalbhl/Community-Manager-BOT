import { nameOf, pictureName } from '../displayName.service.js';
/**
 * Levels and XP. Members earn random XP per message (with a cooldown), level up, and can unlock
 * reward roles. Level curve: XP needed for the next level = 5·L² + 50·L + 100.
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';
import { getFeatures, fill, serverTimezone } from './featuresConfig.js';

export interface MemberLevelDoc {
  id: string; // `${communityId}_${userId}`
  communityId: string;
  userId: string;
  username: string;
  xp: number; // total XP
  /** Minutes spent in voice with other people (not deafened). */
  voiceMinutes?: number;
  /** Minutes per day (UTC date), last 40 days: lets the leaderboard show this week / this month. */
  voiceDays?: Record<string, number>;
  /** XP gained per day (UTC date), last 70 days: lets the weekly and monthly highlights show exact gains. */
  xpDays?: Record<string, number>;
  level: number;
  messages: number;
  /** Last day (server time zone) this member got the daily bonus, and how many days in a row they were active. */
  bonusDay?: string;
  streak?: number;
  lastXpAt: number;
  updatedAt: string;
}

const sortedCache = new Map<string, { at: number; rows: any[] }>();

export const memberLevelsRepository = new FirestoreRepository<MemberLevelDoc>('memberLevels');

/** How much XP each level costs. 'mee6' is what the bot always used; the Arcane curves match Arcane's dashboard options. */
export type XpCurve = 'mee6' | 'arcane-linear' | 'arcane-exponential' | 'arcane-flat';
export const XP_CURVES: XpCurve[] = ['mee6', 'arcane-linear', 'arcane-exponential', 'arcane-flat'];

/** XP needed to go from `level` to the next one. */
export const xpForNext = (level: number, curve: XpCurve = 'mee6') => {
  if (curve === 'arcane-linear') return level * 100 + 75;
  if (curve === 'arcane-exponential') return 5 * level * level + 50 * level + 75;
  if (curve === 'arcane-flat') return 1000;
  return 5 * level * level + 50 * level + 100;
};

/** Total XP needed to reach a level. */
export function xpForLevel(level: number, curve: XpCurve = 'mee6') {
  let t = 0;
  for (let l = 0; l < level; l++) t += xpForNext(l, curve);
  return t;
}

/** Splits total XP into level + progress inside the current level. */
export function levelFromXp(total: number, curve: XpCurve = 'mee6') {
  let level = 0;
  let rest = total;
  while (rest >= xpForNext(level, curve)) { rest -= xpForNext(level, curve); level++; }
  return { level, into: rest, needed: xpForNext(level, curve) };
}

/** Internal: which XP curve a server uses. Arcane's default (linear) unless set otherwise in the database. */
export async function curveOf(communityId: string): Promise<XpCurve> {
  const c = (await getFeatures(communityId).catch(() => null))?.levels?.curve;
  return XP_CURVES.includes(c as XpCurve) ? (c as XpCurve) : 'arcane-linear';
}

const cooldown = new Map<string, number>();

/* Voice minutes are collected in memory and written every 5 minutes, so a busy server doesn't write every minute. */
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function bumpXpDays(doc: any, gain: number) {
  const cutoff = dayKey(Date.now() - 70 * 86_400_000);
  const days: Record<string, number> = {};
  for (const [d, n] of Object.entries(doc?.xpDays || {})) if (d >= cutoff) days[d] = n as number;
  const k = dayKey(Date.now());
  days[k] = (days[k] || 0) + gain;
  return days;
}
const voicePending = new Map<string, { communityId: string; userId: string; username: string; minutes: number }>();
const voiceFlushedAt = new Map<string, number>();
function voiceBuffer(communityId: string, m: any) {
  const k = `${communityId}_${m.id}`;
  const cur = voicePending.get(k) || { communityId, userId: m.id, username: m.displayName || m.user?.username || m.id, minutes: 0 };
  cur.minutes += 1;
  voicePending.set(k, cur);
}
async function flushVoice(communityId: string) {
  if (Date.now() - (voiceFlushedAt.get(communityId) || 0) < 5 * 60_000) return;
  voiceFlushedAt.set(communityId, Date.now());
  const today = dayKey(Date.now());
  const cutoff = dayKey(Date.now() - 40 * 86_400_000);
  for (const [k, v] of Array.from(voicePending)) {
    if (v.communityId !== communityId) continue;
    voicePending.delete(k);
    try {
      const doc: any = await memberLevelsRepository.getById(k).catch(() => null);
      const days: Record<string, number> = {};
      for (const [d, n] of Object.entries(doc?.voiceDays || {})) if (d >= cutoff) days[d] = n as number;
      days[today] = (days[today] || 0) + v.minutes;
      const patch = { voiceMinutes: (doc?.voiceMinutes || 0) + v.minutes, voiceDays: days, username: v.username, updatedAt: new Date().toISOString() };
      if (doc) await memberLevelsRepository.update(k, patch as any);
      else await memberLevelsRepository.create(k, { id: k, communityId, userId: v.userId, xp: 0, level: 0, messages: 0, lastXpAt: 0, ...patch } as any);
    } catch (e: any) { logger.warn(`[Levels] voice flush failed: ${e?.message}`); }
  }
}

/** Reactions already rewarded (per member and message), and each member's rewarded reactions today. Kept in memory; a restart only resets the day's count. */
const reactedOn = new Set<string>();
const reactionDay = new Map<string, { day: string; n: number }>();

/** Fixed bonus amounts: kept out of the dashboard on purpose so the XP stays balanced and easy to manage. */
const BONUS = { recruit: 50, helped: 20, verified: 50, birthday: 25, qualityTiers: [[5, 20], [15, 40]] as [number, number][], firstOfDay: 10, streakPerDay: 3, streakMaxDays: 7, boosterPercent: 10 };
const qualityDone = new Set<string>();
/** Remembers one-time awards so a bonus is never given twice (a recruit, a ticket, a verification). */
const bonusLogRepository = new FirestoreRepository<{ id: string }>('xpBonusLog');
const localDay = (tz: string, at = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
/** Boosters earn a little more from everything. */
const boosted = (cfg: any, member: any, gain: number) => (cfg.bonuses?.boosters && member?.premiumSince ? Math.round(gain * (1 + BONUS.boosterPercent / 100)) : gain);

/** Double XP for people who joined an event that has it switched on, only while that event is running. Looked up at most once a minute per server. */
const eventDouble = new Map<string, { at: number; users: Set<string> }>();
async function inDoubleEvent(communityId: string, userId: string): Promise<boolean> {
  let hit = eventDouble.get(communityId);
  if (!hit || Date.now() - hit.at > 60_000) {
    const users = new Set<string>();
    try {
      const { eventsRepository, eventRegistrationsRepository } = await import('../../repositories/index.js');
      const now = Date.now();
      const live = ((await eventsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })) as any[])
        .filter((e) => e.xpDouble && e.status !== 'CANCELLED' && e.status !== 'DRAFT' && Date.parse(e.startAt) <= now && now <= Date.parse(e.endAt));
      if (live.length) {
        const ids = new Set(live.map((e) => e.id));
        for (const r of (await eventRegistrationsRepository.listForTenant(communityId)) as any[]) if (ids.has(r.eventId) && (r.status === 'REGISTERED' || r.status === 'ATTENDED')) users.add(r.discordUserId);
      }
    } catch { /* no events, no boost */ }
    hit = { at: Date.now(), users };
    eventDouble.set(communityId, hit);
  }
  return hit.users.has(userId);
}

export const levels = {
  async onMessage(communityId: string, message: any) {
    const cfg = (await getFeatures(communityId)).levels;
    if (!cfg.enabled) return;
    if (cfg.noXpChannelIds.includes(message.channel.id)) return;
    if (cfg.noXpRoleIds.some((r) => message.member?.roles?.cache?.has(r))) return;

    const key = `${communityId}_${message.author.id}`;
    const now = Date.now();
    if (now - (cooldown.get(key) || 0) < cfg.cooldownSeconds * 1000) return;
    cooldown.set(key, now);

    let gain = Math.floor(cfg.minXp + Math.random() * (Math.max(cfg.maxXp, cfg.minXp) - cfg.minXp + 1));
    const doc = await memberLevelsRepository.getById(key).catch(() => null);
    gain = boosted(cfg, message.member, gain);
    if (await inDoubleEvent(communityId, message.author.id)) gain *= 2;
    // Once a day: the first-message bonus and the active-days-in-a-row bonus. The day and streak are always tracked, so switching them on later starts from the real streak.
    const tz = await serverTimezone(communityId);
    const today = localDay(tz);
    let bonusDay = doc?.bonusDay, streak = doc?.streak || 0;
    if (bonusDay !== today) {
      streak = bonusDay === localDay(tz, Date.now() - 86_400_000) ? streak + 1 : 1;
      bonusDay = today;
      if (cfg.bonuses?.firstOfDay) gain += BONUS.firstOfDay;
      if (cfg.bonuses?.streak && streak >= 2) gain += Math.min(streak, BONUS.streakMaxDays) * BONUS.streakPerDay;
    }
    const curve = await curveOf(communityId);
    const before = doc ? levelFromXp(doc.xp, curve).level : 0;
    const xp = (doc?.xp || 0) + gain;
    const after = levelFromXp(xp, curve).level;
    const data = { communityId, userId: message.author.id, username: nameOf(communityId, message.member, message.author), xp, level: after, messages: (doc?.messages || 0) + 1, bonusDay, streak, xpDays: bumpXpDays(doc, gain), lastXpAt: now, updatedAt: new Date().toISOString() };
    if (doc) await memberLevelsRepository.update(key, data as any);
    else await memberLevelsRepository.create(key, { id: key, ...data } as any);

    if (after > before) await this.onLevelUp(communityId, message, after).catch((err) => logger.warn(`[Levels] level-up failed: ${err?.message}`));
  },

  /**
   * Small XP for reacting with an emoji to someone else's message, picture or post.
   * Guards against farming: not your own messages or bots', once per message, a daily limit, and the usual No-XP channels and roles.
   */
  async onReaction(communityId: string, reaction: any, user: any) {
    const cfg = (await getFeatures(communityId)).levels;
    const per = Number(cfg.reactionXp) || 0;
    if (!cfg.enabled || user.bot) return;
    if (per <= 0 && !cfg.bonuses?.quality) return;
    const msg = reaction.message?.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!msg?.guild || !msg.author || msg.author.bot || msg.author.id === user.id) return;
    if (cfg.noXpChannelIds.includes(msg.channel.id) || cfg.noXpChannelIds.includes(msg.channel.parentId)) return;
    if (cfg.bonuses?.quality) await this.qualityBonus(communityId, cfg, msg).catch(() => undefined);
    if (per <= 0) return;
    const seenKey = `${user.id}:${msg.id}`;
    if (reactedOn.has(seenKey)) return;
    const day = new Date().toISOString().slice(0, 10);
    const dk = `${communityId}_${user.id}`;
    const used = reactionDay.get(dk);
    const count = used?.day === day ? used.n : 0;
    if (count >= (Number(cfg.reactionDailyLimit) || 20)) return;
    const member = await msg.guild.members.fetch(user.id).catch(() => null);
    if (!member || cfg.noXpRoleIds.some((r) => member.roles.cache.has(r))) return;
    reactedOn.add(seenKey);
    if (reactedOn.size > 20000) reactedOn.delete(reactedOn.values().next().value as string);
    reactionDay.set(dk, { day, n: count + 1 });
    await this.grant(communityId, member, per, msg.channel, 'reaction');
  },

  /**
   * One-time XP outside chat (recruited someone, helped with a ticket, finished a step).
   * `bonus` is the switch in Levels → Bonus XP; `onceKey` makes sure each thing pays only once. Fails quietly.
   */
  async award(communityId: string, userId: string, gain: number, bonus: string, onceKey: string) {
    try {
      const cfg = (await getFeatures(communityId)).levels;
      if (!cfg.enabled || (bonus && !(cfg.bonuses as any)?.[bonus]) || !/^\d{15,22}$/.test(String(userId))) return false;
      const id = `${communityId}_${onceKey}`;
      if (await bonusLogRepository.getById(id).catch(() => null)) return false;
      const { guildFor } = await import('../toolkit/toolkitConfig.js');
      const guild = await guildFor(communityId);
      const member = await guild?.members.fetch(userId).catch(() => null);
      if (!member || member.user.bot || cfg.noXpRoleIds.some((r) => member.roles.cache.has(r))) return false;
      await bonusLogRepository.create(id, { id } as any);
      const where = (cfg.channelId && guild.channels.cache.get(cfg.channelId)) || guild.systemChannel || { id: '0', send: async () => undefined };
      await this.grant(communityId, member, gain, where, 'bonus');
      return true;
    } catch (err: any) { logger.warn(`[Levels] bonus XP failed: ${err?.message}`); return false; }
  },
  BONUS,

  /** A post that gets many reactions earns its author a one-time bonus at each step. */
  async qualityBonus(communityId: string, cfg: any, msg: any) {
    const total = Array.from(msg.reactions?.cache?.values?.() || []).reduce((n: number, r: any) => n + (r.count || 0), 0);
    const tier = BONUS.qualityTiers.find(([n]) => n === total);
    const k = tier && `${msg.id}:${tier[0]}`;
    if (!tier || qualityDone.has(k as string)) return;
    qualityDone.add(k as string);
    if (qualityDone.size > 5000) qualityDone.delete(qualityDone.values().next().value as string);
    const author = await msg.guild.members.fetch(msg.author.id).catch(() => null);
    if (!author || cfg.noXpRoleIds.some((r: string) => author.roles.cache.has(r))) return;
    await this.grant(communityId, author, tier[1], msg.channel, 'reaction');
  },

  /** Adds XP to a member (messages, voice or reactions) and handles level-ups. `where` is the channel to announce in. */
  async grant(communityId: string, member: any, gain: number, where: any, source: 'message' | 'voice' | 'reaction' | 'bonus') {
    const key = `${communityId}_${member.id}`;
    const doc = await memberLevelsRepository.getById(key).catch(() => null);
    if (source !== 'message') { gain = boosted((await getFeatures(communityId)).levels, member, gain); if (source !== 'bonus' && (await inDoubleEvent(communityId, member.id))) gain *= 2; }
    const curve = await curveOf(communityId);
    const before = doc ? levelFromXp(doc.xp, curve).level : 0;
    const xp = (doc?.xp || 0) + gain;
    const after = levelFromXp(xp, curve).level;
    const data: any = { communityId, userId: member.id, username: nameOf(communityId, member), xp, level: after, messages: doc?.messages || 0, xpDays: bumpXpDays(doc, gain), lastXpAt: Date.now(), updatedAt: new Date().toISOString() };
    if (doc) await memberLevelsRepository.update(key, data); else await memberLevelsRepository.create(key, { id: key, ...data });
    if (after > before) await this.onLevelUp(communityId, { member, author: member.user, guild: member.guild, channel: where }, after).catch((err) => logger.warn(`[Levels] level-up failed: ${err?.message}`));
  },

  /**
   * Voice XP, run every minute: members in voice channels earn XP per minute.
   * Discord doesn't let bots see who is talking without recording audio, so "active" means
   * not deafened (and, if chosen, not muted), with at least one other person in the channel.
   */
  async voiceTick(communityId: string, guild: any) {
    const cfg = (await getFeatures(communityId)).levels;
    const per = Number(cfg.voiceXpPerMinute) || 0;
    const xpOn = cfg.enabled && per > 0;
    const track = cfg.voiceTrack !== false;
    if (!xpOn && !track) return;
    for (const ch of guild.channels.cache.values()) {
      if (!(ch.type === 2 || ch.type === 13) || ch.id === guild.afkChannelId) continue;
      const humans = Array.from(ch.members.values()).filter((m: any) => !m.user.bot) as any[];
      // A conversation needs at least two people who can hear AND talk: muted or deafened people don't count as "someone to talk with".
      const canTalk = (m: any) => !m.voice.selfDeaf && !m.voice.serverDeaf && !m.voice.selfMute && !m.voice.serverMute;
      if (cfg.voiceRequireOthers !== false && humans.filter(canTalk).length < 2) continue;
      for (const m of humans) {
        const v = m.voice;
        if (v.selfDeaf || v.serverDeaf) continue;
        if (cfg.voiceIgnoreMuted !== false && (v.selfMute || v.serverMute)) continue;
        if (track) voiceBuffer(communityId, m);
        if (xpOn && !cfg.noXpChannelIds.includes(ch.id) && !cfg.noXpRoleIds.some((r) => m.roles.cache.has(r))) await this.grant(communityId, m, per, ch, 'voice').catch(() => undefined);
      }
    }
    await flushVoice(communityId);
  },

  /** Voice-time leaderboard. period: week (7 days), month (30 days) or all. */
  async voiceBoard(communityId: string, period: 'week' | 'month' | 'all' = 'all', limit = 25) {
    const all = await memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] });
    const since = period === 'all' ? null : dayKey(Date.now() - (period === 'week' ? 6 : 29) * 86_400_000);
    return all
      .map((d) => ({ userId: d.userId, username: d.username, minutes: since ? Object.entries(d.voiceDays || {}).filter(([k]) => k >= since).reduce((n, [, v]) => n + v, 0) : d.voiceMinutes || 0 }))
      .filter((d) => d.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, limit).map((d, i) => ({ rank: i + 1, ...d }));
  },

  /** Gives the level reward roles a member has earned (used after XP is imported); no announcement. */
  async syncLevelRoles(communityId: string, member: any, level: number) {
    const cfg = (await getFeatures(communityId)).levels;
    if (!member?.roles) return;
    const earned = cfg.rewards.filter((r) => r.level <= level).sort((a, b) => a.level - b.level);
    const keep = cfg.keepOldRewards ? earned : earned.slice(-1).filter((r) => r.level === Math.max(...earned.map((x) => x.level)));
    for (const r of keep) if (!member.roles.cache?.has(r.roleId)) await member.roles.add(r.roleId, `Level ${level} reward (imported)`).catch(() => undefined);
  },

  async onLevelUp(communityId: string, message: any, level: number) {
    const cfg = (await getFeatures(communityId)).levels;
    const member = message.member;
    const earned = cfg.rewards.filter((r) => r.level <= level).sort((a, b) => a.level - b.level);
    const newest = earned.filter((r) => r.level === level);
    for (const r of newest) await member?.roles?.add(r.roleId, `Level ${level} reward`).catch(() => undefined);
    if (!cfg.keepOldRewards && newest.length) {
      for (const r of earned.filter((x) => x.level < level)) await member?.roles?.remove(r.roleId, 'Replaced by higher level reward').catch(() => undefined);
    }

    if (cfg.announce === 'OFF') return;
    const text = fill(cfg.message, { user: `<@${message.author.id}>`, username: member?.displayName || message.author.username, level, server: message.guild.name });
    const payload: any = { content: text, allowedMentions: { users: [message.author.id] } };
    if (cfg.cardImage !== false) {
      try {
        const { renderLevelCard } = await import('./levelCard.service.js');
        const { AttachmentBuilder } = await import('discord.js');
        const user = member?.user || message.author;
        const png = await renderLevelCard({ name: pictureName(nameOf(communityId, member, user), user?.globalName, user?.username), avatarUrl: member?.displayAvatarURL?.({ extension: 'png', size: 256 }) || user?.displayAvatarURL?.({ extension: 'png', size: 256 }), from: Math.max(0, level - 1), to: level, ...(await (async () => { const d = await memberLevelsRepository.getById(`${communityId}_${message.author.id}`).catch(() => null); if (!d) return {}; const lf = levelFromXp(d.xp, await curveOf(communityId)); return { xpInto: lf.into, xpNeeded: lf.needed, totalXp: d.xp }; })()) });
        payload.files = [new AttachmentBuilder(png, { name: 'level-up.png' })];
      } catch (e: any) { logger.warn(`[Levels] level card failed: ${e?.message}`); }
    }
    if (cfg.announce === 'DM') await message.author.send(payload.files ? { content: text, files: payload.files } : text).catch(() => undefined);
    else if (cfg.announce === 'CHANNEL' && cfg.channelId) await (message.guild.channels.cache.get(cfg.channelId) as any)?.send(payload).catch(() => undefined);
    else await message.channel.send(payload).catch(() => undefined);
  },

  /** XP gained in a period, with the exact numbers: week = last 7 days, month = last 30 days. */
  /** The first day any XP was counted per day (the weekly pictures are only complete from 7 days after this). */
  async trackingSince(communityId: string): Promise<string | null> {
    const all = await memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] });
    let first: string | null = null;
    for (const d of all) for (const k of Object.keys(d.xpDays || {})) if (!first || k < first) first = k;
    return first;
  },

  /** Adds estimated per-day XP for days that were never recorded (only days with no value yet; never more than the member's real total XP). */
  async applyBackfill(communityId: string, perUser: Map<string, Record<string, number>>, username: (id: string) => string) {
    let changed = 0;
    for (const [userId, add] of perUser) {
      const key = `${communityId}_${userId}`;
      const doc: any = await memberLevelsRepository.getById(key).catch(() => null);
      if (!doc) continue;
      const days: Record<string, number> = { ...(doc.xpDays || {}) };
      const have = Object.values(days).reduce((n: number, v: any) => n + (v as number), 0);
      let room = Math.max(0, (doc.xp || 0) - have);
      for (const d of Object.keys(add).sort()) {
        if (days[d] || room <= 0) continue;
        const v = Math.min(add[d], room); if (v <= 0) continue;
        days[d] = v; room -= v; changed++;
      }
      await memberLevelsRepository.update(key, { xpDays: days, updatedAt: new Date().toISOString() } as any);
    }
    return changed;
  },

  async xpBoard(communityId: string, from: string, to: string, limit = 10, includeUndated = false) {
    const all = await memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] });
    const curve = await curveOf(communityId);
    return all
      .map((d) => {
        const gained = Object.entries(d.xpDays || {}).filter(([k]) => k >= from && k <= to).reduce((n, [, v]) => n + (v as number), 0);
        // Before daily tracking began, XP has no date. Until a full period is tracked, it counts as gained in this period.
        const undated = includeUndated ? Math.max(0, (d.xp || 0) - Object.values(d.xpDays || {}).reduce((n: number, v: any) => n + (v as number), 0)) : 0;
        return { userId: d.userId, username: d.username, gained: gained + undated, levelNow: levelFromXp(d.xp, curve).level, levelGained: levelFromXp(d.xp, curve).level - levelFromXp(Math.max(0, d.xp - gained - undated), curve).level };
      })
      .filter((d) => d.gained > 0).sort((a, b) => b.gained - a.gained).slice(0, limit).map((d, i) => ({ rank: i + 1, ...d }));
  },

  /** Everyone's levels, sorted. Kept for 20 seconds so the leaderboard, rank and dashboard share one read. */
  async sortedLevels(communityId: string) {
    const hit = sortedCache.get(communityId);
    if (hit && Date.now() - hit.at < 20_000) return hit.rows;
    const all = await memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] });
    const rows = all.sort((a, b) => b.xp - a.xp);
    sortedCache.set(communityId, { at: Date.now(), rows });
    return rows;
  },

  async leaderboard(communityId: string, limit = 25) {
    const all = await levels.sortedLevels(communityId);
    const curve = await curveOf(communityId);
    return all.slice(0, limit).map((d, i) => ({ rank: i + 1, userId: d.userId, username: d.username, xp: d.xp, messages: d.messages, ...levelFromXp(d.xp, curve) }));
  },

  async rankOf(communityId: string, userId: string) {
    const sorted = await levels.sortedLevels(communityId);
    const i = sorted.findIndex((d) => d.userId === userId);
    if (i < 0) return null;
    return { rank: i + 1, total: sorted.length, xp: sorted[i].xp, messages: sorted[i].messages, ...levelFromXp(sorted[i].xp, await curveOf(communityId)) };
  },

  /** Staff tool: set a member's XP (e.g. migrate from another bot). */
  async setXp(communityId: string, userId: string, username: string, xp: number, imported = false) {
    const key = `${communityId}_${userId}`;
    const doc: any = await memberLevelsRepository.getById(key).catch(() => null);
    const target = Math.max(0, Math.round(xp));
    // XP added by staff counts as gained today in the weekly picture.
    const data: any = { communityId, userId, username, xp: target, level: levelFromXp(target, await curveOf(communityId)).level, updatedAt: new Date().toISOString() };
    if (!imported && target > (doc?.xp || 0)) data.xpDays = bumpXpDays(doc, target - (doc?.xp || 0));
    if (doc) return memberLevelsRepository.update(key, data as any);
    return memberLevelsRepository.create(key, { id: key, messages: 0, lastXpAt: 0, ...data } as any);
  },
};
