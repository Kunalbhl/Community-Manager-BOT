/**
 * Reputation (trust) score. Plain and transparent: every member gets points from things anyone can see,
 * and the dashboard shows exactly where each point came from. Roles can unlock automatically at a score.
 * Config at toolkit key `reputation`.
 */
import { getToolkit, saveToolkit, guildFor } from './toolkitConfig.js';
import { activity } from '../activityLog.service.js';
import { logger } from '../../logging/logger.js';

export interface RepConfig { enabled: boolean; weights: { tenure: number; level: number; voice: number; referrals: number; warnings: number }; unlocks: { score: number; roleId: string }[]; takeBack: boolean; promoteHint: number }
export const REP_DEFAULT: RepConfig = { enabled: false, weights: { tenure: 20, level: 25, voice: 15, referrals: 20, warnings: 40 }, unlocks: [], takeBack: false, promoteHint: 85 };

export async function getRep(communityId: string): Promise<RepConfig> {
  const r: any = ((await getToolkit(communityId)) as any).reputation || {};
  return { ...REP_DEFAULT, ...r, weights: { ...REP_DEFAULT.weights, ...(r.weights || {}) }, unlocks: Array.isArray(r.unlocks) ? r.unlocks : [] };
}
export async function saveRep(communityId: string, r: RepConfig) { await saveToolkit(communityId, { reputation: r } as any); }

const cap = (v: number, max: number) => Math.max(0, Math.min(max, v));
export interface RepPart { key: string; label: string; points: number; max: number; detail: string }

/** Pure calculation, so the dashboard can explain it. */
export function score(w: RepConfig['weights'], x: { joinedAt?: number; level?: number; voiceHours?: number; referrals?: number; warnPoints?: number }) {
  const days = x.joinedAt ? Math.floor((Date.now() - x.joinedAt) / 86400000) : 0;
  const parts: RepPart[] = [
    { key: 'tenure', label: 'Time in the server', max: w.tenure, points: Math.round(cap(days / 180, 1) * w.tenure), detail: `${days} days (full points at 180)` },
    { key: 'level', label: 'Level', max: w.level, points: Math.round(cap((x.level || 0) / 20, 1) * w.level), detail: `level ${x.level || 0} (full points at 20)` },
    { key: 'voice', label: 'Time in voice', max: w.voice, points: Math.round(cap((x.voiceHours || 0) / 50, 1) * w.voice), detail: `${x.voiceHours || 0} hours (full points at 50)` },
    { key: 'referrals', label: 'People they brought in', max: w.referrals, points: Math.round(cap((x.referrals || 0) / 5, 1) * w.referrals), detail: `${x.referrals || 0} approved (full points at 5)` },
    { key: 'warnings', label: 'Warnings', max: 0, points: -Math.round(cap((x.warnPoints || 0) / 8, 1) * w.warnings), detail: `${x.warnPoints || 0} active warning points` },
  ];
  const total = Math.max(0, Math.min(100, parts.reduce((n, p) => n + p.points, 0)));
  return { score: total, parts };
}

let refCache: { at: number; id: string; map: Map<string, number> } | null = null;
export async function referralCounts(communityId: string): Promise<Map<string, number>> {
  if (refCache && refCache.id === communityId && Date.now() - refCache.at < 600_000) return refCache.map;
  const { applicationsRepository } = await import('../../repositories/index.js');
  const apps: any[] = await applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 5000 } as any).catch(() => []);
  const map = new Map<string, number>();
  for (const a of apps) {
    const r = String(a.recruiterDiscordUserId || '').replace(/^usr_/, '');
    if (r && ['APPROVED', 'JOINED', 'JOIN_PENDING'].includes(a.status)) map.set(r, (map.get(r) || 0) + 1);
  }
  refCache = { at: Date.now(), id: communityId, map }; return map;
}

export async function forMembers(communityId: string, members: any[]) {
  const cfg = await getRep(communityId);
  const { memberLevelsRepository } = await import('../features/levels.service.js');
  const { strikesRepository } = await import('./warningPolicy.service.js');
  // Three reads for the whole server instead of two per member.
  const [refs, levels, strikes]: any[] = await Promise.all([
    referralCounts(communityId),
    memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 10000 } as any).catch(() => []),
    strikesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => []),
  ]);
  const lv = new Map<string, any>(levels.map((x: any) => [x.userId, x]));
  const now = Date.now(); const pts = new Map<string, number>();
  for (const s of strikes) if (!s.revoked && Date.parse(s.expiresAt) > now) pts.set(s.discordUserId, (pts.get(s.discordUserId) || 0) + (s.points || 0));
  const out: Record<string, ReturnType<typeof score>> = {};
  for (const m of members) {
    const l = lv.get(m.id);
    out[m.id] = score(cfg.weights, { joinedAt: m.joinedTimestamp, level: l?.level, voiceHours: l?.voiceMinutes ? l.voiceMinutes / 60 : 0, referrals: refs.get(m.id), warnPoints: pts.get(m.id) || 0 });
  }
  return out;
}

export async function leaderboard(communityId: string, limit = 50) {
  const guild: any = await guildFor(communityId); if (!guild) throw new Error('The bot is not connected to this server.');
  const humans = Array.from(guild.members.cache.values()).filter((m: any) => !m.user.bot).slice(0, 1500) as any[];
  const all = await forMembers(communityId, humans);
  const rows = humans.map((m) => ({ id: m.id, name: m.displayName, avatar: m.user.displayAvatarURL({ size: 32 }), ...all[m.id] })).sort((a, b) => b.score - a.score);
  return { top: rows.slice(0, limit), low: rows.filter((r) => r.score < 15).length, count: rows.length };
}

/** Gives (and optionally takes back) the roles unlocked at each score. Run every few hours. */
export async function sweep() {
  const { communitiesRepository } = await import('../../repositories/index.js');
  for (const c of await communitiesRepository.list({ limit: 500 } as any).catch(() => [] as any[])) {
    try {
      const cfg = await getRep(c.id); if (!cfg.enabled || !cfg.unlocks.length) continue;
      const guild: any = await guildFor(c.id); const me = guild?.members?.me; if (!guild || !me?.permissions?.has('ManageRoles')) continue;
      const humans = Array.from(guild.members.cache.values()).filter((m: any) => !m.user.bot).slice(0, 1500) as any[];
      const all = await forMembers(c.id, humans);
      let given = 0, taken = 0;
      for (const u of cfg.unlocks) {
        const role = guild.roles.cache.get(u.roleId);
        if (!role || role.managed || role.position >= me.roles.highest.position || role.permissions.has('Administrator')) continue;
        for (const m of humans) {
          const has = m.roles.cache.has(role.id); const sc = all[m.id].score;
          if (sc >= u.score && !has) { if (await m.roles.add(role, `Reputation ${sc} ≥ ${u.score}`).then(() => true).catch(() => false)) given++; }
          else if (cfg.takeBack && sc < u.score - 5 && has) { if (await m.roles.remove(role, `Reputation ${sc} < ${u.score}`).then(() => true).catch(() => false)) taken++; }
        }
      }
      if (given || taken) activity.record({ communityId: c.id, source: 'BOT', actorId: 'REPUTATION', area: 'Members', summary: `Reputation: gave ${given} role(s)${taken ? `, took back ${taken}` : ''}.` });
    } catch (e: any) { logger.warn(`[Reputation] ${c.id}: ${e?.message}`); }
  }
}
