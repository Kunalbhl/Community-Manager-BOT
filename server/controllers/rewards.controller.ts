/** Dashboard API for invite rewards (rules, the ledger, the leaderboard and bonus credits). */
import type { Request, Response } from 'express';
import { wallet, balancesFrom } from '../services/rewards/wallet.service.js';
import { guildFor } from '../services/toolkit/toolkitConfig.js';
import { inviteRewards, rewardRulesRepository, rewardGrantsRepository, inviteCreditsRepository, sanitizeRule, describeRule } from '../services/rewards/inviteRewards.service.js';

const ok = (res: Response, data: unknown) => res.json({ success: true, data });
const fail = (res: Response, err: any, code = 400) => res.status(code).json({ success: false, error: { message: err?.message || String(err) } });
import { nameForId } from '../services/displayName.service.js';
/** The staff member's name (never a raw Discord id). */
const who = (req: Request) => (req as any).user?.username || (((req as any).user?.userId && nameForId(req.params?.communityId, (req as any).user.userId)) || 'staff');

export async function overviewHandler(req: Request, res: Response) {
  try {
    const c = req.params.communityId;
    const [rules, records, credits, grants] = await Promise.all([inviteRewards.listRules(c), inviteRewards.records(c), inviteRewards.credits(c), inviteRewards.grants(c)]);
    const tally = inviteRewards.tally(records, credits);
    const leaderboard = Array.from(tally.values()).map((e) => ({
      recruiterId: e.id, name: e.name, joined: e.joined, left: e.left, bonus: e.bonus, opening: (e as any).opening || 0,
      rewards: grants.filter((g) => g.recruiterId === e.id && g.status === 'GRANTED').length,
      progress: inviteRewards.progress(rules, e, grants, e.id),
    })).sort((a, b) => b.joined + b.bonus - (a.joined + a.bonus));
    const { staffRoleIds } = await import('../services/rewards/inviteRewards.service.js');
    const staffRoles = await staffRoleIds(c).catch(() => [] as string[]);
    ok(res, {
      rules: rules.map((r) => ({ ...r, summary: describeRule(r) })),
      grants: grants.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300),
      leaderboard,
      staffRoleIds: staffRoles,
      credits: credits.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100),
    });
  } catch (err) { fail(res, err); }
}

export async function createRuleHandler(req: Request, res: Response) {
  try {
    const now = new Date().toISOString();
    const rule = await rewardRulesRepository.create({ ...sanitizeRule(req.body), communityId: req.params.communityId, createdAt: now, updatedAt: now } as any);
    inviteRewards.evaluate(req.params.communityId).catch(() => undefined);
    ok(res, rule);
  } catch (err) { fail(res, err); }
}

async function ownRule(req: Request) {
  const r = await rewardRulesRepository.getById(req.params.ruleId);
  if (!r || r.communityId !== req.params.communityId) throw new Error('Reward not found.');
  return r;
}

export async function updateRuleHandler(req: Request, res: Response) {
  try {
    const cur = await ownRule(req);
    const patch = req.body && Object.keys(req.body).length === 1 && 'enabled' in req.body ? { enabled: !!req.body.enabled } : sanitizeRule(req.body, cur);
    const rule = await rewardRulesRepository.update(cur.id, { ...patch, updatedAt: new Date().toISOString() } as any);
    inviteRewards.evaluate(req.params.communityId).catch(() => undefined);
    ok(res, rule);
  } catch (err) { fail(res, err); }
}

export async function deleteRuleHandler(req: Request, res: Response) {
  try { const r = await ownRule(req); await rewardRulesRepository.delete(r.id); ok(res, { deleted: true }); } catch (err) { fail(res, err); }
}

export async function grantActionHandler(req: Request, res: Response) {
  try {
    const g = await rewardGrantsRepository.getById(req.params.grantId);
    if (!g || g.communityId !== req.params.communityId) throw new Error('Reward not found.');
    const rule = await rewardRulesRepository.getById(g.ruleId);
    const action = req.params.action;
    const note = String(req.body?.note || '').slice(0, 300);
    if (action === 'approve' || action === 'retry') {
      if (!['PENDING_APPROVAL', 'FAILED'].includes(g.status)) throw new Error('This reward was already handled.');
      await rewardGrantsRepository.update(g.id, { decidedBy: who(req), decidedAt: new Date().toISOString() } as any);
      const out: any = await inviteRewards.deliver(g, rule);
      await inviteRewards.closeApproval(g, out?.status === 'FAILED' ? `⚠️ Approved by ${who(req)}, but: ${out.error}` : `✅ Approved by ${who(req)} in the dashboard.`).catch(() => undefined);
      ok(res, out);
    } else if (action === 'reject') {
      await inviteRewards.closeApproval(g, `✖️ Rejected by ${who(req)} in the dashboard.`).catch(() => undefined);
      if (g.status !== 'PENDING_APPROVAL' && g.status !== 'FAILED') throw new Error('Only waiting or failed rewards can be rejected.');
      ok(res, await rewardGrantsRepository.update(g.id, { status: 'REJECTED', error: note || 'Rejected by staff.', decidedBy: who(req), decidedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as any));
    } else if (action === 'revoke') {
      if (g.status !== 'GRANTED') throw new Error('Only given rewards can be taken back.');
      ok(res, await inviteRewards.revoke(g, rule, note || 'Taken back by staff.', who(req)));
    } else throw new Error('Unknown action.');
  } catch (err) { fail(res, err); }
}

export async function creditHandler(req: Request, res: Response) {
  try {
    const recruiterId = String(req.body?.recruiterId || '');
    const delta = Math.round(Number(req.body?.delta));
    if (!/^\d{15,22}$/.test(recruiterId)) throw new Error('Pick the recruiter.');
    if (!delta || Math.abs(delta) > 1000) throw new Error('Enter how many invites to add (or a minus number to remove).');
    const note = String(req.body?.note || '').trim().slice(0, 200);
    if (!note) throw new Error('Add a short reason, so the history makes sense later.');
    const doc = await inviteCreditsRepository.create({ communityId: req.params.communityId, recruiterId, delta, note, by: who(req), createdAt: new Date().toISOString() } as any);
    await inviteRewards.evaluate(req.params.communityId, recruiterId);
    ok(res, doc);
  } catch (err) { fail(res, err); }
}

export async function evaluateHandler(req: Request, res: Response) {
  try {
    const c = req.params.communityId;
    // Catch up recruiter credit for approved applicants who were already in the server when approved.
    let credited = 0;
    try {
      const { applicationsRepository } = await import('../repositories/index.js');
      const { referralLifecycleService } = await import('../services/referralLifecycle.service.js');
      const { recruiterRecordsRepository } = await import('../repositories/index.js');
      const records: any[] = await recruiterRecordsRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
      const done = new Set(records.map((r) => r.applicantDiscordUserId));
      const guild: any = await guildFor(c);
      const apps: any[] = await applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] } as any);
      for (const a of apps) {
        const uid = a.applicantDiscordUserId || a.applicantDiscordId;
        if (!uid || done.has(uid) || !['APPROVED', 'JOINED', 'JOIN_PENDING'].includes(a.status) || !(a.recruiterCodeUsed || a.recruiterCode)) continue;
        if (!(await guild?.members.fetch(uid).catch(() => null))) continue;
        const r = await referralLifecycleService.confirmMemberJoin(c, uid).catch(() => null);
        if (r) { credited++; done.add(uid); }
      }
    } catch { /* best effort */ }
    // Fix credit that went to "unattributed" although the code has an owner.
    let fixed = 0;
    try {
      const { recruiterRecordsRepository, recruiterCodesRepository, referralLifecycleRepository } = await import('../repositories/index.js') as any;
      const { rewardGrantsRepository } = await import('../services/rewards/inviteRewards.service.js');
      const { walletTxRepository } = await import('../services/rewards/wallet.service.js');
      const codes: any[] = await recruiterCodesRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
      const owner = (code: string) => { const d = codes.find((x) => x.code === String(code || '').toUpperCase()); const id = d?.recruiterDiscordId || d?.recruiterUserId; return /^\d{15,22}$/.test(String(id || '')) ? { id, name: d.recruiterName || id } : null; };
      const recs: any[] = await recruiterRecordsRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
      for (const r of recs) if (!/^\d{15,22}$/.test(String(r.recruiterDiscordUserId || '')) && owner(r.recruiterCode)) { const o = owner(r.recruiterCode)!; await recruiterRecordsRepository.update(r.id, { recruiterDiscordUserId: o.id, recruiterDisplayNameSnapshot: o.name } as any); fixed++; }
      const refs: any[] = await referralLifecycleRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] }).catch(() => []);
      for (const r of refs) if (r.recruiterDiscordId === 'disc_unattributed' && owner(r.recruiterCode)) await referralLifecycleRepository.update(r.id, { recruiterDiscordId: owner(r.recruiterCode)!.id } as any).catch(() => undefined);
      const grants: any[] = await rewardGrantsRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
      for (const g of grants) if (!/^\d{15,22}$/.test(String(g.recruiterId)) && owner(g.recruiterCode)) { const o = owner(g.recruiterCode)!; await rewardGrantsRepository.update(g.id, { recruiterId: o.id, recruiterName: o.name } as any); }
      const txs: any[] = await walletTxRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
      for (const t of txs) if (!/^\d{15,22}$/.test(String(t.memberId)) && owner(t.recruiterCode)) { const o = owner(t.recruiterCode)!; await walletTxRepository.update(t.id, { memberId: o.id, memberName: o.name } as any); }
    } catch { /* best effort */ }
    // Recruiter announcements that never reached the channel: send them now.
    let announced = 0;
    try {
      const { recruiterRecordsRepository } = await import('../repositories/index.js');
      const { recruiterRecordService } = await import('../services/recruiterRecord.service.js');
      const cfg: any = await recruiterRecordService.getOrCreateConfig(c);
      if (cfg.enabled && cfg.channelId) {
        const recs: any[] = await recruiterRecordsRepository.list({ where: [{ field: 'communityId', operator: '==', value: c }] });
        for (const rec of recs) {
          if (/^\d{15,22}$/.test(String(rec.initialRecordMessageId || '')) || !/^\d{15,22}$/.test(String(rec.recruiterDiscordUserId))) continue;
          await recruiterRecordService.retryRecordMessage(c, rec.id, 'system').then(() => announced++).catch(() => undefined);
        }
      }
    } catch { /* best effort */ }
    const r = await inviteRewards.evaluate(c);
    ok(res, { ...r, credited: credited + fixed, announced });
  } catch (err) { fail(res, err); }
}

/* ------------------------------ Reward wallet ------------------------------ */

export async function walletHandler(req: Request, res: Response) {
  try {
    const c = req.params.communityId;
    const [items, txs] = await Promise.all([wallet.items(c), wallet.txs(c)]);
    ok(res, { items, balances: balancesFrom(txs).sort((a, b) => b.available - a.available), txs: txs.slice(0, 500), pending: txs.filter((t) => t.kind === 'CLAIM' && t.status === 'PENDING') });
  } catch (err) { fail(res, err); }
}
export async function saveItemHandler(req: Request, res: Response) {
  try { ok(res, await wallet.saveItem(req.params.communityId, req.body, req.params.itemId)); } catch (err) { fail(res, err); }
}
export async function adjustHandler(req: Request, res: Response) {
  try { ok(res, await wallet.adjust(req.params.communityId, { ...req.body, by: who(req) })); } catch (err) { fail(res, err); }
}
export async function useHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    const ids: string[] = (Array.isArray(b.memberIds) ? b.memberIds : [b.memberId]).filter((x: any) => /^\d{15,22}$/.test(String(x))).slice(0, 25);
    if (!ids.length) throw new Error('Pick at least one member.');
    const results = [];
    for (const memberId of ids) {
      try { const r = await wallet.claim(req.params.communityId, { itemId: b.itemId, memberId, amount: b.amount, forEvent: b.forEvent, by: who(req), byStaff: true }); results.push({ memberId, ok: true, left: r.left }); }
      catch (e: any) { results.push({ memberId, ok: false, error: e.message }); }
    }
    ok(res, results);
  } catch (err) { fail(res, err); }
}
export async function decideHandler(req: Request, res: Response) {
  try { if (!['approve', 'deny'].includes(req.params.action)) throw new Error('Unknown action.'); ok(res, await wallet.decide(req.params.communityId, req.params.txId, req.params.action === 'approve', who(req), undefined, String(req.body?.reason || ''))); } catch (err) { fail(res, err); }
}
export async function panelHandler(req: Request, res: Response) {
  try {
    const item = await wallet.item(req.params.communityId, req.params.itemId);
    const guild: any = await guildFor(req.params.communityId);
    const ch: any = guild?.channels.cache.get(String(req.body?.channelId || ''));
    if (!ch?.send) throw new Error('Pick the channel to post in.');
    await ch.send(wallet.panel(item, String(req.body?.forEvent || '').trim().slice(0, 60)));
    ok(res, { posted: true, channel: ch.name });
  } catch (err) { fail(res, err); }
}
