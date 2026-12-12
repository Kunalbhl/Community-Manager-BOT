/**
 * Roster & skill matcher. Staff list the spots the team needs (for example Support x2, Sniper x1); every member
 * can have a role, rank and availability. The roster shows who covers what and flags gaps, and can read a
 * role, rank and availability from an application's answers to save typing.
 */
import { getToolkit, saveToolkit, guildFor } from './toolkitConfig.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';

export interface RosterConfig { enabled: boolean; slots: { role: string; target: number }[]; ranks: string[] }
export interface RosterEntry { id: string; communityId: string; userId: string; role: string; rank?: string; availability?: string; notes?: string; updatedAt: string }
export const rosterRepository = new FirestoreRepository<RosterEntry>('rosterEntries');
const t = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);

export async function getRoster(communityId: string): Promise<RosterConfig> {
  const r: any = ((await getToolkit(communityId)) as any).roster || {};
  return { enabled: Boolean(r.enabled), slots: Array.isArray(r.slots) ? r.slots : [], ranks: Array.isArray(r.ranks) ? r.ranks : [] };
}
export async function saveRoster(communityId: string, r: RosterConfig) { await saveToolkit(communityId, { roster: r } as any); }

export async function overview(communityId: string) {
  const cfg = await getRoster(communityId);
  const entries = (await rosterRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 1000 } as any).catch(() => [] as RosterEntry[]));
  const guild: any = await guildFor(communityId);
  const rows = entries.map((e) => { const m = guild?.members?.cache?.get(e.userId); return { ...e, name: m?.displayName || e.userId, avatar: m?.user?.displayAvatarURL?.({ size: 32 }), inServer: Boolean(m) }; });
  const has = (role: string) => rows.filter((r) => r.inServer && r.role.toLowerCase() === role.toLowerCase());
  const slots = cfg.slots.map((s) => ({ ...s, have: has(s.role).length, gap: Math.max(0, s.target - has(s.role).length), people: has(s.role).map((r) => r.name) }));
  const unlisted = [...new Set(rows.map((r) => r.role))].filter((r) => r && !cfg.slots.some((s) => s.role.toLowerCase() === r.toLowerCase()));
  return { config: cfg, rows, slots, unlisted };
}
export async function setEntry(communityId: string, b: any) {
  const userId = String(b.userId || ''); if (!/^\d{15,25}$/.test(userId)) throw new Error('Pick a member.');
  const role = t(b.role, 40); if (!role) throw new Error('Enter a role.');
  const id = `${communityId}_${userId}`;
  await rosterRepository.upsert({ id, communityId, userId, role, rank: t(b.rank, 40) || undefined, availability: t(b.availability, 80) || undefined, notes: t(b.notes, 200) || undefined, updatedAt: new Date().toISOString() } as any);
}
export async function removeEntry(communityId: string, userId: string) {
  const id = `${communityId}_${userId}`; const e = await rosterRepository.getById(id).catch(() => null); if (e && e.communityId === communityId) await rosterRepository.delete(id);
}

/** Looks through approved applications for answers to role / rank / availability questions and suggests entries. */
export async function suggestFromApplications(communityId: string) {
  const cfg = await getRoster(communityId);
  const { applicationsRepository } = await import('../../repositories/index.js');
  const apps: any[] = await applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 3000 } as any).catch(() => []);
  const have = new Set((await rosterRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 1000 } as any).catch(() => [] as RosterEntry[])).map((e) => e.userId));
  const out: any[] = [];
  for (const a of apps) {
    const u = String(a.applicantDiscordUserId || ''); if (!/^\d{15,25}$/.test(u) || have.has(u) || !['APPROVED', 'JOINED', 'JOIN_PENDING'].includes(a.status)) continue;
    const ans = (Array.isArray(a.answers) ? a.answers : []).map((x: any) => ({ q: String(x.questionText || '').toLowerCase(), a: String(x.answerText ?? '').trim() })).filter((x: any) => x.a);
    const pick = (re: RegExp) => ans.find((x: any) => re.test(x.q))?.a;
    const roleText = pick(/\b(role|position|class|main|play ?style)\b/) || '';
    const slot = cfg.slots.find((s) => roleText.toLowerCase().includes(s.role.toLowerCase()));
    const rank = pick(/\b(rank|tier|elo|rating|level)\b/); const avail = pick(/\b(availab|schedule|hours|timezone|time zone|when)\b/);
    if (!(slot || roleText) && !rank && !avail) continue;
    out.push({ userId: u, name: a.applicantDisplayNameSnapshot || a.applicantUsername || u, role: slot?.role || roleText.slice(0, 40), rank: (rank || '').slice(0, 40), availability: (avail || '').slice(0, 80) });
    if (out.length >= 50) break;
  }
  return out;
}
