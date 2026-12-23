/**
 * Per-server settings for community features: levels, server logs, starboard, birthdays,
 * verification and custom commands. (Giveaways and button-role panels are stored as their own records.)
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';

/** What a member must pass before Verify gives them the role. */
export interface VerifyChecks { minAccountAgeDays: number; requireAvatar: boolean; requireNickname: boolean; requiredRoleIds: string[]; blockSuspicious: boolean }
export interface LevelReward { level: number; roleId: string }
export interface CustomCommand { name: string; response: string; embed: boolean; deleteTrigger: boolean }

export const BONUS_KEYS = ['quality', 'firstOfDay', 'streak', 'boosters', 'recruiting', 'helping', 'steps'] as const;
export type BonusKey = (typeof BONUS_KEYS)[number];

export interface FeaturesConfig {
  id: string;
  communityId: string;
  levels: {
    enabled: boolean; minXp: number; maxXp: number; cooldownSeconds: number;
    announce: 'SAME_CHANNEL' | 'CHANNEL' | 'DM' | 'OFF'; channelId?: string; message: string;
    noXpChannelIds: string[]; noXpRoleIds: string[]; rewards: LevelReward[]; keepOldRewards: boolean;
    /** How much XP each level costs (default: the bot's own MEE6-style curve). */ curve?: 'mee6' | 'arcane-linear' | 'arcane-exponential' | 'arcane-flat';
    /** XP per minute spent in voice (0 = off). */ /** Automatic weekly / monthly XP highlight pictures. */ highlights?: { channelId?: string; weekly?: boolean; monthly?: boolean; hour?: number; timezone?: string; lastWeekly?: string; lastMonthly?: string }; /** Send the level-up as a picture card (default on). */ cardImage?: boolean; /** Count each member's time in voice (needs no XP). */ voiceTrack?: boolean; voiceXpPerMinute?: number; /** XP for reacting to someone else's message (0 = off) and how many reactions per day can earn it. */ /** Extra ways to earn XP. Plain on/off switches; the amounts are fixed in the bot. */ bonuses?: Partial<Record<BonusKey, boolean>>; reactionXp?: number; reactionDailyLimit?: number; voiceRequireOthers?: boolean; voiceIgnoreMuted?: boolean;
  };
  logs: {
    enabled: boolean; channelId?: string;
    events: { memberJoin: boolean; memberLeave: boolean; messageDelete: boolean; messageEdit: boolean; roleChange: boolean; nicknameChange: boolean; moderation: boolean;
      voiceJoin: boolean; voiceLeave: boolean; voiceMove: boolean; channelCreate: boolean; channelDelete: boolean; roleCreate: boolean; roleDelete: boolean; ban: boolean; unban: boolean; timeout: boolean; inviteCreate: boolean; inviteDelete: boolean };
  };
  starboard: { enabled: boolean; channelId?: string; emoji: string; threshold: number; allowSelfStar: boolean };
  birthdays: { enabled: boolean; channelId?: string; roleId?: string; message: string; hour: number; timezone: string; lastRunDate?: string; askOnJoin?: boolean };
  verification: { enabled: boolean; roleId?: string; removeRoleId?: string; mode: 'BUTTON' | 'MATH'; message: string; checks?: VerifyChecks };
  customCommands: { enabled: boolean; prefix: string; commands: CustomCommand[] };
  updatedAt: string;
}

export const featuresRepository = new FirestoreRepository<FeaturesConfig>('serverFeatureConfigs');

export function defaultFeatures(communityId: string): FeaturesConfig {
  return {
    id: communityId,
    communityId,
    levels: {
      enabled: false, minXp: 15, maxXp: 25, cooldownSeconds: 60,
      announce: 'SAME_CHANNEL', message: '🎉 {user} just reached **level {level}**!',
      noXpChannelIds: [], noXpRoleIds: [], rewards: [], keepOldRewards: true,
    },
    logs: {
      enabled: false,
      events: { memberJoin: true, memberLeave: true, messageDelete: true, messageEdit: true, roleChange: true, nicknameChange: true, moderation: true, voiceJoin: false, voiceLeave: false, voiceMove: false, channelCreate: true, channelDelete: true, roleCreate: true, roleDelete: true, ban: true, unban: true, timeout: true, inviteCreate: false, inviteDelete: false },
    },
    starboard: { enabled: false, emoji: '⭐', threshold: 3, allowSelfStar: false },
    birthdays: { enabled: false, message: '🎂 Happy birthday {user}! Have a great day!', hour: 9, timezone: 'Asia/Kolkata' },
    verification: { enabled: false, mode: 'BUTTON', message: 'Welcome! Press **Verify** to unlock the server.', checks: { minAccountAgeDays: 0, requireAvatar: false, requireNickname: false, requiredRoleIds: [], blockSuspicious: true } },
    customCommands: { enabled: false, prefix: '!', commands: [] },
    updatedAt: new Date().toISOString(),
  };
}

const cache = new Map<string, { at: number; cfg: FeaturesConfig }>();

export async function getFeatures(communityId: string, fresh = false): Promise<FeaturesConfig> {
  const hit = cache.get(communityId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.cfg;
  const saved = await featuresRepository.getById(communityId).catch(() => null);
  const d = defaultFeatures(communityId);
  const cfg: FeaturesConfig = saved ? {
    ...d, ...saved,
    levels: { ...d.levels, ...(saved.levels || {}) },
    logs: { ...d.logs, ...(saved.logs || {}), events: { ...d.logs.events, ...(saved.logs?.events || {}) } },
    starboard: { ...d.starboard, ...(saved.starboard || {}) },
    birthdays: { ...d.birthdays, ...(saved.birthdays || {}) },
    verification: { ...d.verification, ...(saved.verification || {}), checks: { ...d.verification.checks!, ...((saved.verification as any)?.checks || {}) } },
    customCommands: { ...d.customCommands, ...(saved.customCommands || {}) },
  } : d;
  cache.set(communityId, { at: Date.now(), cfg });
  return cfg;
}

export async function saveFeatures(communityId: string, patch: Partial<FeaturesConfig>): Promise<FeaturesConfig> {
  const current = await getFeatures(communityId, true);
  const next: FeaturesConfig = { ...current, ...patch, id: communityId, communityId, updatedAt: new Date().toISOString() };
  const exists = await featuresRepository.getById(communityId).catch(() => null);
  if (exists) await featuresRepository.update(communityId, next as any);
  else await featuresRepository.create(communityId, next);
  cache.set(communityId, { at: Date.now(), cfg: next });
  return next;
}

/** Fills {user}, {username}, {server}, {level} placeholders. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/** The one time zone for every scheduled post (Settings -> Server -> Server time zone). */
export async function serverTimezone(communityId: string): Promise<string> {
  try {
    const { communitiesRepository } = await import('../../repositories/index.js');
    const c: any = await communitiesRepository.getById(communityId);
    const tz = String(c?.timezone || '').trim();
    if (tz) { Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; }
  } catch { /* fall through */ }
  return 'Asia/Kolkata';
}
