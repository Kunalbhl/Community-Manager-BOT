/** Staff activity report: what each recruiter, reviewer and moderator did in the last N days. */
import { guildFor } from './toolkitConfig.js';
import { strikesRepository } from './warningPolicy.service.js';

const id = (v: unknown) => String(v ?? '').replace(/^usr_/, '');
export async function staffReport(communityId: string, days: number) {
  const since = Date.now() - days * 86400000; const iso = new Date(since).toISOString();
  const { applicationsRepository } = await import('../../repositories/index.js');
  const { ticketsRepository } = await import('./tickets.service.js');
  const [apps, strikes, tickets]: any[] = await Promise.all([
    applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 5000 } as any).catch(() => []),
    strikesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => []),
    ticketsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 3000 } as any).catch(() => []),
  ]);
  const rows = new Map<string, any>();
  const row = (u: string) => { if (!rows.has(u)) rows.set(u, { id: u, reviewed: 0, approved: 0, rejected: 0, hours: 0, timed: 0, warnings: 0, tickets: 0, recruited: 0, joined: 0 }); return rows.get(u); };
  for (const a of apps) {
    const rv = id(a.reviewedBy || a.reviewedByUserId);
    if (rv && a.reviewedAt && Date.parse(a.reviewedAt) >= since) {
      const r = row(rv); r.reviewed++; if (['APPROVED', 'JOIN_PENDING', 'JOINED'].includes(a.status)) r.approved++; else if (a.status === 'REJECTED') r.rejected++;
      const sub = Date.parse(a.submittedAt || a.createdAt || ''); const dec = Date.parse(a.reviewedAt);
      if (Number.isFinite(sub) && Number.isFinite(dec) && dec >= sub) { r.hours += (dec - sub) / 3600000; r.timed++; }
    }
    const rc = id(a.recruiterDiscordUserId);
    if (rc && Date.parse(a.submittedAt || a.createdAt || '') >= since) { const r = row(rc); r.recruited++; if (['APPROVED', 'JOIN_PENDING', 'JOINED'].includes(a.status)) r.joined++; }
  }
  for (const s of strikes) if (s.createdAt >= iso && s.moderatorId && /^\d{15,25}$/.test(id(s.moderatorId))) row(id(s.moderatorId)).warnings++;
  for (const t of tickets) if (t.claimedBy && String(t.createdAt) >= iso) row(id(t.claimedBy)).tickets++;
  const guild: any = await guildFor(communityId);
  const list = Array.from(rows.values()).filter((r) => /^\d{15,25}$/.test(r.id)).map((r) => {
    const m = guild?.members?.cache?.get(r.id);
    return { ...r, name: m?.displayName || r.id, avatar: m?.user?.displayAvatarURL?.({ size: 32 }), avgHours: r.timed ? Math.round((r.hours / r.timed) * 10) / 10 : null, total: r.reviewed + r.warnings + r.tickets };
  }).sort((a, b) => b.total + b.recruited - (a.total + a.recruited));
  return { days, rows: list };
}
