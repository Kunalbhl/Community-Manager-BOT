/**
 * Activity log: one short line for everything that changes on a server (dashboard changes by staff, moderator
 * commands, auto-moderation catches, reward decisions...). Built to stay small when many servers use the bot:
 * short rows, kept 30 days, at most 2000 per server, and trimmed in small batches (never a full scan).
 */
import type { Request, Response, NextFunction } from 'express';
import { FirestoreRepository } from '../repositories/firestore.repository.js';
import { logger } from '../logging/logger.js';

export type ActivitySource = 'DASHBOARD' | 'DISCORD' | 'BOT';
export interface ActivityDoc { id: string; communityId: string; at: string; source: ActivitySource; actorId: string; area: string; summary: string; targetId?: string }

export const activityRepository = new FirestoreRepository<ActivityDoc>('activityLog');
export const KEEP_DAYS = 30;
export const KEEP_MAX = 2000;

const recent = new Map<string, number>();
const writes = new Map<string, number>();

export const activity = {
  /** Fire-and-forget: never slows or breaks the action being recorded. */
  record(e: { communityId?: string; source: ActivitySource; actorId?: string; area: string; summary: string; targetId?: string }) {
    if (!e.communityId) return;
    const key = `${e.communityId}|${e.actorId}|${e.summary}`;
    const now = Date.now();
    if (now - (recent.get(key) || 0) < 20_000) return; // the same thing again within 20 s is one line
    recent.set(key, now);
    if (recent.size > 5000) for (const [k, t] of recent) if (now - t > 60_000) recent.delete(k);
    const id = `${e.communityId}_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const doc: ActivityDoc = { id, communityId: e.communityId, at: new Date(now).toISOString(), source: e.source, actorId: String(e.actorId || 'unknown').slice(0, 40), area: e.area.slice(0, 40), summary: e.summary.slice(0, 300), ...(e.targetId ? { targetId: String(e.targetId).slice(0, 40) } : {}) };
    void activityRepository.create(id, doc as any).catch((err) => logger.warn(`[Activity] write failed: ${err?.message}`));
    const n = (writes.get(e.communityId) || 0) + 1;
    writes.set(e.communityId, n);
    if (n % 100 === 0) void this.trim(e.communityId).catch(() => undefined);
  },

  async list(communityId: string, o: { limit?: number; before?: string; source?: string; area?: string } = {}) {
    const where: any[] = [{ field: 'communityId', operator: '==', value: communityId }];
    if (o.before) where.push({ field: 'at', operator: '<', value: o.before });
    if (o.source) where.push({ field: 'source', operator: '==', value: o.source });
    if (o.area) where.push({ field: 'area', operator: '==', value: o.area });
    return activityRepository.list({ where, orderBy: 'at', orderDirection: 'desc', limit: Math.min(Math.max(o.limit || 50, 1), 200) } as any);
  },

  /** Keeps only the newest KEEP_MAX rows of one server. */
  async trim(communityId: string) {
    const extra = await activityRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], orderBy: 'at', orderDirection: 'desc', offset: KEEP_MAX, limit: 300 } as any);
    for (const d of extra) await activityRepository.delete(d.id).catch(() => undefined);
  },

  /** Deletes rows older than KEEP_DAYS in small batches (called from the background scheduler). */
  async prune() {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
    for (let i = 0; i < 5; i++) {
      const old = await activityRepository.list({ where: [{ field: 'at', operator: '<', value: cutoff }], limit: 300 } as any).catch(() => [] as ActivityDoc[]);
      if (!old.length) break;
      for (const d of old) await activityRepository.delete(d.id).catch(() => undefined);
      if (old.length < 300) break;
    }
  },
};

/* ----------------------- dashboard changes (automatic) ----------------------- */
const AREA: Record<string, string> = {
  toolkit: 'Settings', features: 'Settings', rewards: 'Rewards', recruitment: 'Recruitment', recruiters: 'Recruiters', codes: 'Recruiters', blacklist: 'Blacklist',
  warnings: 'Moderation', moderation: 'Moderation', tickets: 'Tickets', giveaways: 'Giveaways', events: 'Events', engagement: 'Messages', applications: 'Applications',
  team: 'Team', automod: 'Moderation', roleRules: 'Recruitment', reviewRooms: 'Recruitment', levels: 'Settings', logs: 'Moderation', 'role-rules': 'Recruitment', integrations: 'Integrations', members: 'Members', roles: 'Roles', settings: 'Settings',
};
const SKIP = /\/(live|preview|search|lookup|read|seen|ai|chat|events\/stream|health|session|logout|login|auth|notifications\/(read|mark)|channels\/sync)(\/|$)/i;
/** Turns Discord mentions (<#id>, <@id>, <@&id>) into readable names using what the bot already knows. */
export function mentionNames(guild: any, text: string): string {
  return String(text || '').replace(/<(#|@&|@!?)(\d+)>/g, (_m, kind, id) => {
    try {
      if (kind === '#') { const c = guild?.channels?.cache?.get(id); return c ? `#${c.name}` : '#channel'; }
      if (kind === '@&') { const r = guild?.roles?.cache?.get(id); return r ? `@${r.name}` : '@role'; }
      const m = guild?.members?.cache?.get(id); return m ? (m.displayName || m.user?.username) : 'a member';
    } catch { return id; }
  });
}
const human = (seg: string) => seg.replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** Records every successful change made from the dashboard: who, when and what (not the content). */
export function activityMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  res.on('finish', () => {
    try {
      if (res.statusCode >= 400) return;
      const path = req.originalUrl.split('?')[0].replace(/^\/api\/v1/, '');
      const m = path.match(/^\/communities\/([^/]+)\/(.+)$/);
      const communityId = m?.[1] || (req.header('x-community-id') as string) || (req as any).user?.communityId;
      const rest = (m?.[2] || path.replace(/^\//, ''));
      if (!communityId || SKIP.test(`/${rest}`)) return;
      if (req.method === 'POST' && /(^|\/)temp-roles$/.test(rest)) return; // the service records this one with names
      const segs = rest.split('/').filter((s) => s && !/^[0-9a-f-]{12,}$|^\d{6,}$|^[A-Za-z0-9_]{20,}$/.test(s));
      const first = segs[0] === 'toolkit' || segs[0] === 'features' ? (segs[1] === 'settings' ? segs[2] || segs[1] : segs[1] || segs[0]) : segs[0];
      const area = AREA[first || ''] || AREA[segs[0]] || 'Dashboard';
      const verb = req.method === 'DELETE' ? 'Deleted' : req.method === 'POST' ? 'Added or ran' : 'Changed';
      const what = segs.filter((s) => !['settings'].includes(s)).slice(segs[0] === 'toolkit' || segs[0] === 'features' ? 1 : 0).map(human).join(' › ') || human(segs[0] || 'settings');
      const u: any = (req as any).user;
      const b: any = (req as any).body || {};
      const named = [b.name, b.title, b.label, b.roleName, b.channelName].find((v) => typeof v === 'string' && v.trim());
      const detail = named ? ` ‹${String(named).trim().replace(/[‹›]/g, '').slice(0, 60)}›` : ''; // which one (a name only, never a code or secret)
      activity.record({ communityId, source: 'DASHBOARD', actorId: u?.discordUserId || u?.userId, area, summary: `${verb}: ${what}${detail}`, targetId: segs[segs.length - 1] });
    } catch { /* never affects the request */ }
  });
  next();
}
