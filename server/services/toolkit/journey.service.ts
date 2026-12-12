/**
 * Journey Autopilot: follows every member from application to regular (or at risk) and sends the right nudge at the
 * right time. A veteran buddy is matched to each newcomer, and a results board shows what keeps people.
 * Config at toolkit key `journey`; nudges and buddies are remembered so nobody gets the same message twice.
 */
import { getToolkit, saveToolkit, guildFor } from './toolkitConfig.js';
import { allMembers } from '../../integrations/discord/memberFetch.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { activity } from '../activityLog.service.js';
import { logger } from '../../logging/logger.js';

export interface JourneyConfig {
  enabled: boolean; quietDays: number;
  welcome: { on: boolean; text: string }; buddy: { on: boolean; roleId?: string; text: string }; firstEvent: { on: boolean; text: string }; checkIn: { on: boolean; text: string };
}
export const JOURNEY_DEFAULT: JourneyConfig = {
  enabled: false, quietDays: 10,
  welcome: { on: true, text: 'Welcome to {server}, {name}! 👋 Say hello in the server when you are ready. If you need anything, just ask a staff member.' },
  buddy: { on: true, text: 'Hi {name}! {buddy} has been matched with you as your buddy at {server}. Send them a message any time, they know the place well.' },
  firstEvent: { on: true, text: 'Hey {name}, you have been with us a few days now. Check the events channel in {server}: joining your first event is the fastest way to get to know people. 🎉' },
  checkIn: { on: true, text: 'Hi {name}, we have not seen you in {server} for a while and we miss you. Anything we can help with? Drop in whenever you like. 💬' },
};
export const nudgesRepository = new FirestoreRepository<{ id: string; communityId: string; userId: string; kind: string; sentAt: string; buddyId?: string }>('journeyNudges');
const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export async function getJourney(communityId: string): Promise<JourneyConfig> {
  const j: any = ((await getToolkit(communityId)) as any).journey || {};
  return { ...JOURNEY_DEFAULT, ...j, welcome: { ...JOURNEY_DEFAULT.welcome, ...(j.welcome || {}) }, buddy: { ...JOURNEY_DEFAULT.buddy, ...(j.buddy || {}) }, firstEvent: { ...JOURNEY_DEFAULT.firstEvent, ...(j.firstEvent || {}) }, checkIn: { ...JOURNEY_DEFAULT.checkIn, ...(j.checkIn || {}) } };
}
export async function saveJourney(communityId: string, j: JourneyConfig) { await saveToolkit(communityId, { journey: j } as any); }

export type Stage = 'applied' | 'interviewed' | 'welcomed' | 'firstWeek' | 'regular' | 'atRisk';
export const STAGES: { key: Stage; label: string; hint: string }[] = [
  { key: 'applied', label: 'Applied', hint: 'Application sent, waiting for a decision' },
  { key: 'interviewed', label: 'Interviewed', hint: 'Application under review or interview stage' },
  { key: 'welcomed', label: 'Welcomed', hint: 'Joined in the last 2 days' },
  { key: 'firstWeek', label: 'First week', hint: 'Joined within the last 7 days' },
  { key: 'regular', label: 'Regular', hint: 'Active recently' },
  { key: 'atRisk', label: 'At risk', hint: 'Has gone quiet' },
];

async function loadCtx(communityId: string) {
  const { memberLevelsRepository } = await import('../features/levels.service.js');
  const { applicationsRepository } = await import('../../repositories/index.js');
  const [levels, apps]: any[] = await Promise.all([
    memberLevelsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 5000 } as any).catch(() => []),
    applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 5000 } as any).catch(() => []),
  ]);
  const lv = new Map<string, any>(levels.map((x: any) => [x.userId, x]));
  const byUser = new Map<string, any>();
  for (const a of apps) { const u = String(a.applicantDiscordUserId || ''); if (u && (!byUser.has(u) || String(a.createdAt) > String(byUser.get(u).createdAt))) byUser.set(u, a); }
  return { lv, apps, byUser };
}
export function stageOf(m: any, cfg: JourneyConfig, lv?: any, now = Date.now()): Stage {
  const age = (now - (m.joinedTimestamp || now)) / 86400000;
  if (age < 2) return 'welcomed'; if (age < 7) return 'firstWeek';
  const last = lv?.lastXpAt || 0;
  return now - last > cfg.quietDays * 86400000 ? 'atRisk' : 'regular';
}

export async function overview(communityId: string) {
  const guild: any = await guildFor(communityId); if (!guild) throw new Error('The bot is not connected to this server.');
  const cfg = await getJourney(communityId);
  await allMembers(guild).catch(() => undefined);
  const { lv, apps } = await loadCtx(communityId);
  const humans = Array.from(guild.members.cache.values()).filter((m: any) => !m.user.bot) as any[];
  const counts: Record<string, number> = { applied: 0, interviewed: 0, welcomed: 0, firstWeek: 0, regular: 0, atRisk: 0 };
  const atRisk: any[] = [];
  for (const m of humans) { const s = stageOf(m, cfg, lv.get(m.id)); counts[s]++; if (s === 'atRisk' && atRisk.length < 15) atRisk.push({ id: m.id, name: m.displayName, avatar: m.user.displayAvatarURL({ size: 32 }), lastSeenDays: lv.get(m.id)?.lastXpAt ? Math.floor((Date.now() - lv.get(m.id).lastXpAt) / 86400000) : null }); }
  for (const a of apps) { if (['SUBMITTED', 'PENDING', 'NEW'].includes(a.status)) counts.applied++; else if (['UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'INTERVIEWING', 'ADDITIONAL_INFORMATION_REQUIRED', 'ADDITIONAL_INFO_REQUIRED'].includes(a.status)) counts.interviewed++; }

  // Results: who keeps people. A member counts as "kept" when they are still here and were active in the last 14 days, 14+ days after joining.
  const now = Date.now(); const aged = (m: any) => m && (now - (m.joinedTimestamp || now)) >= 14 * 86400000;
  const kept = (id: string) => { const m = guild.members.cache.get(id); return m && (lv.get(id)?.lastXpAt || 0) > now - 14 * 86400000; };
  const byRecruiter = new Map<string, { joined: number; kept: number }>();
  for (const a of apps) {
    const u = String(a.applicantDiscordUserId || ''); const r = String(a.recruiterDiscordUserId || '').replace(/^usr_/, '');
    if (!r || !['APPROVED', 'JOINED', 'JOIN_PENDING'].includes(a.status)) continue;
    const m = guild.members.cache.get(u); const joinedAt = m ? m.joinedTimestamp : Date.parse(a.approvalTimestamp || a.reviewedAt || '');
    if (!joinedAt || now - joinedAt < 14 * 86400000) continue;
    const x = byRecruiter.get(r) || { joined: 0, kept: 0 }; x.joined++; if (kept(u)) x.kept++; byRecruiter.set(r, x);
  }
  const buddies: any[] = await nudgesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }, { field: 'kind', operator: '==', value: 'buddy' }], limit: 2000 } as any).catch(() => []);
  const byBuddy = new Map<string, { matched: number; kept: number }>();
  for (const b of buddies) { if (!b.buddyId || !aged(guild.members.cache.get(b.userId))) continue; const x = byBuddy.get(b.buddyId) || { matched: 0, kept: 0 }; x.matched++; if (kept(b.userId)) x.kept++; byBuddy.set(b.buddyId, x); }
  const name = (id: string) => guild.members.cache.get(id)?.displayName || id;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
  const withBuddy = new Set(buddies.map((b) => b.userId));
  const cohort = humans.filter((m) => aged(m) && now - m.joinedTimestamp < 120 * 86400000);
  const g1 = cohort.filter((m) => withBuddy.has(m.id)); const g0 = cohort.filter((m) => !withBuddy.has(m.id));
  return {
    config: cfg, counts, atRisk, stages: STAGES,
    recruiters: [...byRecruiter.entries()].map(([id, v]) => ({ id, name: name(id), ...v, rate: pct(v.kept, v.joined) })).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)),
    buddies: [...byBuddy.entries()].map(([id, v]) => ({ id, name: name(id), ...v, rate: pct(v.kept, v.matched) })).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)),
    buddyEffect: { withBuddy: { n: g1.length, rate: pct(g1.filter((m) => kept(m.id)).length, g1.length) }, without: { n: g0.length, rate: pct(g0.filter((m) => kept(m.id)).length, g0.length) } },
  };
}

async function communityIdOf(guildId: string) { const { communitiesRepository } = await import('../../repositories/index.js'); return (await communitiesRepository.list({ where: [{ field: 'guildId', operator: '==', value: guildId }], limit: 1 } as any))[0]?.id || ''; }
async function dm(member: any, text: string) { const { localize } = await import('./languageKit.service.js'); text = await localize(member.guild.id ? await communityIdOf(member.guild.id) : '', member.id, text); await member.send({ content: text.slice(0, 1900), allowedMentions: { parse: [] } }); }
const done = async (communityId: string, userId: string, kind: string, buddyId?: string) => { await nudgesRepository.upsert({ id: `${communityId}_${userId}_${kind}`, communityId, userId, kind, sentAt: new Date().toISOString(), ...(buddyId ? { buddyId } : {}) }); };

/** Hourly: sends the nudge each member is due. Each nudge is sent once per member (the check-in once per 30 days). */
export async function sweep() {
  const { communitiesRepository } = await import('../../repositories/index.js');
  for (const c of await communitiesRepository.list({ limit: 500 } as any).catch(() => [] as any[])) {
    try {
      const cfg = await getJourney(c.id); if (!cfg.enabled) continue;
      const guild: any = await guildFor(c.id); if (!guild) continue;
      await allMembers(guild).catch(() => undefined);
      const { lv } = await loadCtx(c.id);
      const sent = new Map<string, any>((await nudgesRepository.list({ where: [{ field: 'communityId', operator: '==', value: c.id }], limit: 8000 } as any).catch(() => [] as any[])).map((n: any): [string, any] => [n.id, n]));
      const humans = Array.from(guild.members.cache.values()).filter((m: any) => !m.user.bot) as any[];
      const vets = cfg.buddy.on ? humans.filter((m) => (cfg.buddy.roleId ? m.roles.cache.has(cfg.buddy.roleId) : (Date.now() - (m.joinedTimestamp || 0)) > 60 * 86400000 && (lv.get(m.id)?.level || 0) >= 5)).sort((a, b) => (lv.get(b.id)?.level || 0) - (lv.get(a.id)?.level || 0)).slice(0, 40) : [];
      const load = new Map<string, number>(); for (const n of sent.values()) if (n.kind === 'buddy' && n.buddyId) load.set(n.buddyId, (load.get(n.buddyId) || 0) + 1);
      let n = 0;
      for (const m of humans) {
        if (n >= 25) break; // gentle: at most 25 messages per community per run
        const age = (Date.now() - (m.joinedTimestamp || 0)) / 86400000; const v = { name: m.displayName, server: guild.name, buddy: '' };
        const has = (k: string) => sent.has(`${c.id}_${m.id}_${k}`);
        if (age <= 14) {
          if (cfg.welcome.on && !has('welcome') && age < 3) { await dm(m, fill(cfg.welcome.text, v)).then(() => done(c.id, m.id, 'welcome')).catch(() => done(c.id, m.id, 'welcome')); n++; continue; }
          if (cfg.buddy.on && !has('buddy') && vets.length) {
            const b = vets.filter((x) => x.id !== m.id).sort((x, y) => (load.get(x.id) || 0) - (load.get(y.id) || 0))[0];
            if (b) { v.buddy = b.displayName; load.set(b.id, (load.get(b.id) || 0) + 1);
              await dm(m, fill(cfg.buddy.text, v)).catch(() => undefined);
              await dm(b, `Hi ${b.displayName}! You are the buddy for ${m.displayName}, who just joined ${guild.name}. Say hello when you can. Thank you for helping. 💙`).catch(() => undefined);
              await done(c.id, m.id, 'buddy', b.id); n++; continue; }
          }
          if (cfg.firstEvent.on && !has('firstEvent') && age >= 3 && age <= 10) { await dm(m, fill(cfg.firstEvent.text, v)).catch(() => undefined); await done(c.id, m.id, 'firstEvent'); n++; continue; }
        }
        if (cfg.checkIn.on && age > 7 && stageOf(m, cfg, lv.get(m.id)) === 'atRisk') {
          const last = sent.get(`${c.id}_${m.id}_checkIn`);
          if (!last || Date.now() - Date.parse(last.sentAt) > 30 * 86400000) { await dm(m, fill(cfg.checkIn.text, v)).catch(() => undefined); await done(c.id, m.id, 'checkIn'); n++; }
        }
      }
      if (n) activity.record({ communityId: c.id, source: 'BOT', actorId: 'JOURNEY', area: 'Members', summary: `Journey Autopilot sent ${n} nudge${n === 1 ? '' : 's'}.` });
    } catch (e: any) { logger.warn(`[Journey] ${c.id}: ${e?.message}`); }
  }
}
