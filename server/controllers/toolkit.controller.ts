/**
 * Dashboard API for the server toolkit: tickets, warning policy, recruitment role rules,
 * review rooms (temporary voice + escalation) and bulk tools.
 */
import { config } from '../config/env.js';
import { allMembers } from '../integrations/discord/memberFetch.js';
import { Request, Response } from 'express';
import { isObfuscated } from '../integrations/discord/channelAccess.js';
import { getToolkit, saveToolkit, guildFor, isSnowflake, ToolkitConfig } from '../services/toolkit/toolkitConfig.js';
import { buildCode } from '../../shared/utils/nameWords.js';
import { ticketService } from '../services/toolkit/tickets.service.js';
import { warningPolicy } from '../services/toolkit/warningPolicy.service.js';
import { bulkTools, BulkAction } from '../services/toolkit/bulk.service.js';
import { reviewRooms } from '../services/toolkit/reviewRooms.service.js';
import { auditService } from '../services/audit.service.js';

const actor = (req: Request) => String((req as any).user?.userId || 'unknown');
const fail = (res: Response, err: any, code = 400) => res.status(code).json({ success: false, error: { message: err?.message || String(err) } });
const ok = (res: Response, data: unknown) => res.json({ success: true, data });

const ids = (v: unknown, max = 25) => (Array.isArray(v) ? v.filter(isSnowflake).slice(0, max) : []);
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const url = (v: unknown) => { const x = str(v, 500); return /^https:\/\/\S+$/i.test(x) ? x : ''; };
function cleanPanel(p: any, cur: any): any {
  const e = p?.embed || {};
  return {
    style: p?.style === 'BUTTONS' ? 'BUTTONS' : 'DROPDOWN',
    placeholder: str(p?.placeholder, 100) || 'Choose what you need help with',
    content: str(p?.content, 2000),
    pingStaff: p?.pingStaff !== false,
    embed: {
      title: str(e.title, 256), description: str(e.description, 4000), color: /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '#7c8cff', url: url(e.url),
      authorName: str(e.authorName, 256), authorIcon: url(e.authorIcon), thumbnail: url(e.thumbnail), image: url(e.image),
      footerText: str(e.footerText, 2048), footerIcon: url(e.footerIcon), timestamp: !!e.timestamp, listTypes: e.listTypes !== false,
    },
    channelId: cur?.channelId, messageId: cur?.messageId,
  };
}
const key = (v: unknown) => str(v, 32).toLowerCase().replace(/[^a-z0-9_-]/g, '') || `k${Math.random().toString(36).slice(2, 7)}`;

/** Server roles + channels for the pickers. */
async function guildResources(communityId: string) {
  const guild = await guildFor(communityId);
  if (!guild) return { connected: false, roles: [], textChannels: [], categories: [] };
  const roles = Array.from(guild.roles.cache.values())
    .filter((r: any) => r.id !== guild.id && !r.managed)
    .sort((a: any, b: any) => b.position - a.position)
    .map((r: any) => ({ id: r.id, name: r.name, color: r.hexColor }));
  // Use Discord's live channel list, not only the bot's cache: stale entries (old or deleted channels) are dropped so pickers match the server.
  let chans = Array.from(guild.channels.cache.values()) as any[];
  const hiddenCount = chans.filter((c) => isObfuscated(c)).length; // channels Discord hides from the bot (it lacks View Channel there)
  try {
    const live = await Promise.race([guild.channels.fetch(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]) as any;
    const fresh = Array.from(live.values()).filter(Boolean) as any[];
    if (fresh.length) {
      const ids = new Set(fresh.map((c: any) => c.id));
      for (const c of chans) if (!ids.has(c.id) && !isObfuscated(c)) guild.channels.cache.delete(c.id);
      chans = fresh;
    }
  } catch { /* keep the cached list */ }
  chans = chans.filter((c) => !isObfuscated(c));
  const clientId = config.DISCORD_CLIENT_ID || config.DISCORD_APPLICATION_ID;
  const isAdmin = Boolean(guild.members?.me?.permissions?.has?.('Administrator'));
  return {
    connected: true,
    hiddenCount,
    botIsAdmin: isAdmin,
    // One click for a server admin: re-authorizes the bot in this server with Administrator so Discord shows it every channel.
    fullAccessUrl: clientId && !isAdmin ? `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=${encodeURIComponent('bot applications.commands')}&permissions=8&guild_id=${guild.id}&disable_guild_select=true` : '',
    roles,
    textChannels: chans.filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name })),
    categories: chans.filter((c) => c.type === 4).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name })),
    voiceChannels: chans.filter((c) => c.type === 2 || c.type === 13).sort((a, b) => a.rawPosition - b.rawPosition).map((c) => ({ id: c.id, name: c.name })),
    emojis: (() => { try { return Array.from(guild.emojis.cache.values()).filter((e: any) => e.available !== false).map((e: any) => ({ id: e.id, name: e.name, animated: !!e.animated, url: e.imageURL({ size: 64 }) })); } catch { return []; } })(),
    botNickname: guild.members.me?.nickname || '',
    botName: guild.members.me?.user?.username || '',
  };
}

export async function getToolkitHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const [config, resources] = await Promise.all([getToolkit(communityId), guildResources(communityId)]);
    const safe = { ...config, recruitment: { ...config.recruitment, sheetToken: undefined } };
    ok(res, { config: safe, resources });
  } catch (err) { fail(res, err, 500); }
}

/** Validates and saves one section of the toolkit settings. */
export async function saveToolkitSectionHandler(req: Request, res: Response) {
  try {
    const { communityId, section } = req.params;
    const b = req.body || {};
    const current = await getToolkit(communityId);
    let patch: Partial<ToolkitConfig>;

    if (section === 'tickets') {
      patch = { tickets: {
        ...current.tickets,
        enabled: Boolean(b.enabled),
        modmail: Boolean(b.modmail),
        categoryId: isSnowflake(b.categoryId) ? b.categoryId : undefined,
        logChannelId: isSnowflake(b.logChannelId) ? b.logChannelId : undefined,
        staffRoleIds: ids(b.staffRoleIds),
        types: (Array.isArray(b.types) ? b.types : []).slice(0, 25).map((t: any) => ({
          key: key(t.key || t.label), label: str(t.label, 80) || 'Ticket', emoji: str(t.emoji, 32) || '🎫',
          description: str(t.description, 100), staffRoleIds: ids(t.staffRoleIds),
          buttonStyle: ['PRIMARY', 'SECONDARY', 'SUCCESS', 'DANGER'].includes(t.buttonStyle) ? t.buttonStyle : 'SECONDARY',
          pingRoleIds: ids(t.pingRoleIds), pingUserIds: ids(t.pingUserIds),
          welcomeTitle: str(t.welcomeTitle, 256), welcomeMessage: str(t.welcomeMessage, 2000),
        })),
        panel: cleanPanel(b.panel, current.tickets.panel),
      } };
      if (!patch.tickets!.types.length) throw new Error('Add at least one ticket type.');
    } else if (section === 'warnings') {
      const reasons = (Array.isArray(b.reasons) ? b.reasons : []).slice(0, 25).map((r: any) => ({ key: key(r.key || r.label), label: str(r.label, 80) || 'Rule violation', points: int(r.points, 1, 20, 1) }));
      const thresholds = (Array.isArray(b.thresholds) ? b.thresholds : []).slice(0, 10).map((t: any) => {
        const action = ['TIMEOUT', 'KICK', 'BAN'].includes(t.action) ? t.action : 'TIMEOUT';
        return { points: int(t.points, 1, 100, 3), action, ...(action === 'TIMEOUT' ? { durationMinutes: int(t.durationMinutes, 1, 40320, 60) } : {}) };
      }).sort((x: any, y: any) => x.points - y.points);
      if (!reasons.length) throw new Error('Add at least one warning reason.');
      patch = { warnings: { enabled: Boolean(b.enabled), expiryDays: int(b.expiryDays, 1, 365, 30), dmMember: Boolean(b.dmMember), reasons, thresholds } };
    } else if (section === 'suggestions') {
      patch = { suggestions: { enabled: Boolean(b.enabled), channelId: isSnowflake(b.channelId) ? b.channelId : undefined, allowAnonymous: b.allowAnonymous !== false, voting: b.voting !== false, staffRoleIds: ids(b.staffRoleIds), cooldownMinutes: int(b.cooldownMinutes, 0, 1440, 5), dmAuthor: b.dmAuthor !== false } };
      if (patch.suggestions!.enabled && !patch.suggestions!.channelId) throw new Error('Choose the channel where suggestions and feedback are posted.');
    } else if (section === 'automod') {
      const filt = (x: any, d: any) => ({ enabled: Boolean(x?.enabled), action: ['DELETE', 'WARN', 'TIMEOUT'].includes(x?.action) ? x.action : d.action, timeoutMinutes: int(x?.timeoutMinutes, 1, 40320, d.timeoutMinutes), message: str(x?.message, 300) });
      const D = current.automod.filters; const F = b.filters || {};
      const list = (v: any, n: number) => (Array.isArray(v) ? v : String(v || '').split(/[\n,]/)).map((w: any) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, n);
      const R = b.raid || {};
      const A = b.alts || {};
      const N = b.antiNuke || {};
      const Z = b.scam || {};
      patch = { automod: {
        enabled: Boolean(b.enabled),
        logChannelId: isSnowflake(b.logChannelId) ? b.logChannelId : undefined,
        ignoreChannelIds: ids(b.ignoreChannelIds), ignoreRoleIds: ids(b.ignoreRoleIds), tellMember: b.tellMember !== false,
        filters: {
          invites: filt(F.invites, D.invites),
          links: { ...filt(F.links, D.links), allowedDomains: list(F.links?.allowedDomains, 50).map((d: string) => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')) },
          caps: { ...filt(F.caps, D.caps), minLength: int(F.caps?.minLength, 5, 200, 12), percent: int(F.caps?.percent, 40, 100, 70) },
          mentions: { ...filt(F.mentions, D.mentions), max: int(F.mentions?.max, 1, 50, 5) },
          spam: { ...filt(F.spam, D.spam), messages: int(F.spam?.messages, 2, 50, 6), seconds: int(F.spam?.seconds, 2, 120, 8) },
          duplicates: { ...filt(F.duplicates, D.duplicates), count: int(F.duplicates?.count, 2, 20, 2), seconds: int(F.duplicates?.seconds, 5, 300, 30) },
          emojis: { ...filt(F.emojis, D.emojis), max: int(F.emojis?.max, 2, 100, 10) },
          words: { ...filt(F.words, D.words), list: list(F.words?.list, 500) },
        },
        raid: {
          enabled: Boolean(R.enabled), joins: int(R.joins, 3, 100, 8), seconds: int(R.seconds, 3, 300, 10),
          action: ['ALERT', 'KICK_NEW', 'LOCKDOWN'].includes(R.action) ? R.action : 'ALERT', lockMinutes: int(R.lockMinutes, 1, 1440, 15),
          minAccountAgeDays: 0, youngAction: 'KICK', // moved to the Fake-account guard
        },
        scam: { enabled: Boolean(Z.enabled), action: ['DELETE', 'TIMEOUT', 'KICK'].includes(Z.action) ? Z.action : 'TIMEOUT', timeoutMinutes: int(Z.timeoutMinutes, 1, 40320, 60), allowedDomains: list(Z.allowedDomains, 50).map((d: string) => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')) },
        antiNuke: {
          enabled: Boolean(N.enabled), channels: N.channels !== false, roles: N.roles !== false, bans: N.bans !== false, kicks: N.kicks !== false, webhooks: N.webhooks !== false, escalations: N.escalations !== false,
          limit: int(N.limit, 2, 50, 3), seconds: int(N.seconds, 5, 600, 20), action: ['ALERT', 'STRIP', 'BAN'].includes(N.action) ? N.action : 'STRIP', trustedUserIds: ids(N.trustedUserIds, 20),
        },
        alts: {
          enabled: Boolean(A.enabled), youngDays: int(A.youngDays, 1, 365, 7), checkAvatar: A.checkAvatar !== false, checkName: A.checkName !== false,
          minSigns: int(A.minSigns, 1, 3, 2), action: ['ALERT', 'TIMEOUT', 'KICK'].includes(A.action) ? A.action : 'ALERT', timeoutHours: int(A.timeoutHours, 1, 672, 24),
        },
      } };
    } else if (section === 'roleRules') {
      const types = ['ALWAYS', 'ANSWER_CONTAINS', 'ANSWER_EQUALS', 'RECRUITER_CODE', 'ANY_RECRUITER_CODE', 'CODE_PREFIX', 'SOURCE', 'SCORE_AT_LEAST', 'ACCOUNT_AGE_DAYS', 'HAS_ROLE', 'RULE_MATCHED'];
      const cond = (c: any) => {
        const t = types.includes(c?.type) ? c.type : 'ALWAYS';
        const o: any = { type: t };
        if (c?.not && t !== 'ALWAYS') o.not = true;
        if (t === 'ANSWER_CONTAINS' || t === 'ANSWER_EQUALS') { o.question = str(c.question, 120); o.value = str(c.value, 120); }
        if (t === 'RECRUITER_CODE') o.code = str(c.code, 40);
        if (t === 'CODE_PREFIX') o.prefix = str(c.prefix, 20);
        if (t === 'SOURCE') o.source = str(c.source, 40);
        if (t === 'SCORE_AT_LEAST') o.percent = int(c.percent, 0, 100, 70);
        if (t === 'ACCOUNT_AGE_DAYS') o.days = int(c.days, 0, 3650, 7);
        if (t === 'HAS_ROLE') o.roleId = isSnowflake(c.roleId) ? c.roleId : '';
        if (t === 'RULE_MATCHED') o.ruleId = c.ruleId ? key(c.ruleId) : '';
        return o;
      };
      const rules = (Array.isArray(b.rules) ? b.rules : []).slice(0, 50).map((r: any) => {
        const list = (Array.isArray(r.conditions) && r.conditions.length ? r.conditions : [r.condition || { type: 'ALWAYS' }]).slice(0, 8).map(cond);
        return { id: key(r.id || r.name), name: str(r.name, 80) || 'Rule', enabled: r.enabled !== false, conditions: list, match: r.match === 'ANY' ? 'ANY' : 'ALL', stopAfter: Boolean(r.stopAfter), scope: r.scope === 'ALL' ? 'ALL' : 'NEW', addRoleIds: ids(r.addRoleIds), removeRoleIds: ids(r.removeRoleIds) };
      });
      patch = { roleRules: { enabled: Boolean(b.enabled), rules } };
    } else if (section === 'reviewRooms') {
      const tiers = (Array.isArray(b.tiers) ? b.tiers : []).slice(0, 6).map((t: any) => ({ name: str(t.name, 40) || 'Reviewers', roleIds: ids(t.roleIds) }));
      if (!tiers.length) throw new Error('Add at least one reviewer rank.');
      patch = { reviewRooms: { enabled: Boolean(b.enabled), categoryId: isSnowflake(b.categoryId) ? b.categoryId : undefined, applicantCanSee: Boolean(b.applicantCanSee), tiers, deleteAfterHours: int(b.deleteAfterHours, 1, 720, 24), specialMemberIds: ids(b.specialMemberIds, 25) } };
    } else if (section === 'recruitment') {
      const m = b.messages || {};
      const cur = current.recruitment;
      patch = { recruitment: {
        ...cur, // keep settings this form doesn't edit (code series, sheet access, etc.)
        applyEnabled: Boolean(b.applyEnabled), askRecruiterCode: Boolean(b.askRecruiterCode), dmOnReceived: Boolean(b.dmOnReceived),
        codeRequired: b.codeRequired !== undefined ? Boolean(b.codeRequired) : (cur as any).codeRequired,
        reviewChannelId: isSnowflake(b.reviewChannelId) ? b.reviewChannelId : undefined,
        announceChannelId: isSnowflake(b.announceChannelId) ? b.announceChannelId : undefined,
        pingRoleIds: ids(b.pingRoleIds), reviewerRoleIds: ids(b.reviewerRoleIds),
        logChannelId: isSnowflake(b.logChannelId) ? b.logChannelId : undefined,
        notifyRecruiter: b.notifyRecruiter !== false,
        sheetWebhookUrl: cur.sheetWebhookUrl, sheetToken: cur.sheetToken, sheetLastSync: cur.sheetLastSync, panelPostedAt: (cur as any).panelPostedAt,
        screening: {
          mode: b.screening?.mode === 'MANUAL' ? 'MANUAL' : 'AUTO',
          onFail: b.screening?.onFail === 'GUIDE_AND_HOLD' ? 'GUIDE_AND_HOLD' : 'GUIDE_AND_CONTINUE',
          consentText: str(b.screening?.consentText, 2000) || cur.screening.consentText,
          questions: (Array.isArray(b.screening?.questions) ? b.screening.questions : []).slice(0, 25).map((q: any) => {
            const options = (Array.isArray(q.options) ? q.options : []).slice(0, 4).map((o: any) => str(o, 80));
            return { id: key(q.id || q.question), question: str(q.question, 250), options, correct: int(q.correct, 0, 3, 0), explain: str(q.explain, 500) };
          }).filter((q: any) => q.question && q.options.length === 4 && q.options.every(Boolean)),
        },
        interview: { mode: b.interview?.mode === 'AUTO' ? 'AUTO' : 'MANUAL' },
        messages: {
          received: str(m.received, 1500) || cur.messages.received, approved: str(m.approved, 1500) || cur.messages.approved,
          rejected: str(m.rejected, 1500) || cur.messages.rejected, announce: str(m.announce, 1000) || cur.messages.announce,
          panelTitle: str(m.panelTitle, 200) || cur.messages.panelTitle, panelText: str(m.panelText, 2000) || cur.messages.panelText,
        },
      } };
    } else {
      return fail(res, 'Unknown section', 404);
    }

    const saved = await saveToolkit(communityId, patch);
    // Switching recruitment on creates what it needs (applications, recruitment log, apply-to-join, roles): only what is missing.
    let provisioned: any;
    if (section === 'recruitment' && !current.recruitment.applyEnabled && saved.recruitment.applyEnabled) provisioned = await import('../integrations/discord/setupProvision.js').then(({ provisionForFeature }) => provisionForFeature(communityId, 'recruitment')).catch(() => undefined);
    if (section === 'recruitment') await import('../services/recruitment/discordRecruitment.service.js').then(({ discordRecruitment }) => discordRecruitment.refreshPanel(communityId)).catch(() => undefined);
    await auditService.log({ communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'TOOLKIT_SETTINGS_UPDATED' as any, targetType: 'toolkit', targetId: section }).catch(() => undefined);
    ok(res, provisioned ? { ...saved, provisioned } : saved);
  } catch (err) { fail(res, err); }
}

/** "Create it for me": makes the channels/roles one feature needs (reusing what exists) and tells the dashboard what happened. */
export async function provisionFeatureHandler(req: Request, res: Response) {
  try {
    const kind = String(req.body?.kind || '');
    if (!['recruitment', 'logs', 'welcome'].includes(kind)) throw new Error('Unknown feature.');
    const { provisionForFeature } = await import('../integrations/discord/setupProvision.js');
    const r = await provisionForFeature(req.params.communityId, kind as any);
    await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'TOOLKIT_SETTINGS_UPDATED' as any, targetType: 'toolkit', targetId: `provision:${kind}` }).catch(() => undefined);
    ok(res, r);
  } catch (err) { fail(res, err); }
}

export async function listModulesHandler(req: Request, res: Response) {
  try { const { listModules } = await import('../services/modules.service.js'); ok(res, await listModules(req.params.communityId)); } catch (err) { fail(res, err); }
}
/** Answers from the channel question: { needId: { mode: 'use', channelId } | { mode: 'create' } | { mode: 'skip' } }. */
function sanitizeChoices(raw: any): Record<string, any> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw as Record<string, any>).slice(0, 10)) {
    if (v?.mode === 'use' && isSnowflake(v.channelId)) out[k] = { mode: 'use', channelId: v.channelId };
    else if (v?.mode === 'create' || v?.mode === 'skip') out[k] = { mode: v.mode };
  }
  return Object.keys(out).length ? out : undefined;
}
export async function channelPlanHandler(req: Request, res: Response) {
  try { const { planFeature } = await import('../integrations/discord/channelPlan.js'); ok(res, await planFeature(req.params.communityId, req.params.key)); } catch (err) { fail(res, err); }
}
export async function setupPrefsHandler(req: Request, res: Response) {
  try {
    const { wantsChannelQuestion, setChannelQuestion } = await import('../integrations/discord/channelPlan.js');
    if (req.method === 'PUT') {
      await setChannelQuestion(req.params.communityId, Boolean(req.body?.askChannels));
      await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'TOOLKIT_SETTINGS_UPDATED' as any, targetType: 'setting', targetId: `askChannels:${req.body?.askChannels ? 'on' : 'off'}` }).catch(() => undefined);
    }
    ok(res, { askChannels: await wantsChannelQuestion(req.params.communityId) });
  } catch (err) { fail(res, err); }
}
export async function setModuleHandler(req: Request, res: Response) {
  try {
    const { listModules, setModule } = await import('../services/modules.service.js');
    const r = await setModule(req.params.communityId, req.params.key, Boolean(req.body?.enabled), sanitizeChoices(req.body?.channels));
    await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'TOOLKIT_SETTINGS_UPDATED' as any, targetType: 'feature', targetId: `${req.params.key}:${req.body?.enabled ? 'on' : 'off'}` }).catch(() => undefined);
    ok(res, { ...r, modules: await listModules(req.params.communityId) });
  } catch (err) { fail(res, err); }
}

export async function cleanupChannelsHandler(req: Request, res: Response) {
  try {
    const { cleanupUnusedChannels } = await import('../services/channelCleanup.service.js');
    const apply = req.body?.apply === true;
    const r = await cleanupUnusedChannels(req.params.communityId, apply);
    if (apply) await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'CONTROLLER', action: 'TOOLKIT_SETTINGS_UPDATED' as any, targetType: 'channels', targetId: `cleanup:${r.items.filter((i) => i.removed).map((i) => i.name).join(',')}` }).catch(() => undefined);
    ok(res, r);
  } catch (err) { fail(res, err); }
}

// ---------- tickets ----------
export async function postTicketPanelHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const guild = await guildFor(communityId);
    if (!guild) throw new Error('The bot is not connected to this server right now.');
    const channel = isSnowflake(req.body?.channelId) ? guild.channels.cache.get(req.body.channelId) : null;
    if (!channel) throw new Error('Pick a channel for the ticket panel.');
    const r = await ticketService.postPanel(communityId, channel, req.body?.mode === 'NEW');
    ok(res, { posted: true, ...r });
  } catch (err) { fail(res, err); }
}

export async function listTicketsHandler(req: Request, res: Response) {
  try { const { restyleNames } = await import('../services/displayName.service.js'); ok(res, await restyleNames(req.params.communityId, await ticketService.list(req.params.communityId, req.query.status ? String(req.query.status) : undefined), 'openerId', ['openerName'])); }
  catch (err) { fail(res, err, 500); }
}

export async function closeTicketHandler(req: Request, res: Response) {
  try {
    const guild = await guildFor(req.params.communityId);
    const t = await ticketService.close(req.params.ticketId, { id: actor(req).replace(/^usr_/, ''), username: 'dashboard' }, str(req.body?.reason, 200) || 'Closed from dashboard', guild);
    ok(res, t);
  } catch (err) { fail(res, err); }
}

// ---------- warnings ----------
export async function listWarningsHandler(req: Request, res: Response) {
  try {
    const list: any[] = await warningPolicy.recent(req.params.communityId);
    const guild = await guildFor(req.params.communityId);
    ok(res, list.map((w) => ({ ...w, memberName: guild?.members?.cache?.get(w.discordUserId)?.displayName || null, moderatorName: guild?.members?.cache?.get(w.moderatorId)?.displayName || null })));
  }
  catch (err) { fail(res, err, 500); }
}

export async function issueWarningHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    if (!isSnowflake(b.discordUserId)) throw new Error('Enter the member’s Discord user ID.');
    const result = await warningPolicy.warn({ communityId: req.params.communityId, discordUserId: b.discordUserId, reasonKey: str(b.reasonKey, 32), note: str(b.note, 300) || undefined, moderatorId: actor(req).replace(/^usr_/, '') });
    ok(res, result);
  } catch (err) { fail(res, err); }
}

export async function revokeWarningHandler(req: Request, res: Response) {
  try { ok(res, await warningPolicy.revoke(req.params.communityId, req.params.strikeId)); }
  catch (err) { fail(res, err); }
}

// ---------- review rooms ----------
export async function listReviewRoomsHandler(req: Request, res: Response) {
  try { ok(res, await reviewRooms.list(req.params.communityId)); }
  catch (err) { fail(res, err, 500); }
}

// ---------- bulk ----------
const BULK: BulkAction[] = ['ADD_ROLE', 'REMOVE_ROLE', 'DM_MEMBERS', 'CHANNEL_MESSAGE', 'NICKNAME_RESET', 'PURGE_MESSAGES', 'KICK_MEMBERS'];

function audienceOf(b: any) {
  const a = b?.audience || {};
  const modes = ['ALL', 'HAS_ROLE', 'MISSING_ROLE', 'JOINED_WITHIN_DAYS', 'JOINED_BEFORE_DAYS', 'USER_IDS'];
  return {
    mode: modes.includes(a.mode) ? a.mode : 'ALL',
    roleId: isSnowflake(a.roleId) ? a.roleId : undefined,
    days: int(a.days, 1, 3650, 7),
    userIds: ids(a.userIds, 1000),
    includeBots: Boolean(a.includeBots),
  };
}

export async function bulkPreviewHandler(req: Request, res: Response) {
  try { ok(res, await bulkTools.preview(req.params.communityId, audienceOf(req.body) as any)); }
  catch (err) { fail(res, err); }
}

export async function bulkStartHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    const action = BULK.includes(b.action) ? (b.action as BulkAction) : null;
    if (!action) throw new Error('Pick an action.');
    if (action === 'KICK_MEMBERS' && b.confirm !== 'KICK') throw new Error('Type KICK to confirm.');
    const params = {
      roleId: isSnowflake(b.roleId) ? b.roleId : undefined,
      message: b.message ? str(b.message, 2000) : undefined,
      channelIds: ids(b.channelIds),
      count: int(b.count, 1, 100, 50),
      fromUserId: isSnowflake(b.fromUserId) ? b.fromUserId : undefined,
      reason: str(b.reason, 200) || undefined,
    };
    const needsAudience = !['CHANNEL_MESSAGE', 'PURGE_MESSAGES'].includes(action);
    ok(res, await bulkTools.start(req.params.communityId, actor(req), action, params, needsAudience ? (audienceOf(b) as any) : undefined));
  } catch (err) { fail(res, err); }
}

export async function bulkListHandler(req: Request, res: Response) {
  try { ok(res, await bulkTools.list(req.params.communityId)); }
  catch (err) { fail(res, err, 500); }
}

export async function bulkRetryHandler(req: Request, res: Response) {
  try { ok(res, await bulkTools.retry(req.params.communityId, req.params.jobId, actor(req))); }
  catch (err) { fail(res, err); }
}

export async function bulkDeleteHandler(req: Request, res: Response) {
  try { await bulkTools.remove(req.params.communityId, req.params.jobId); ok(res, { deleted: true }); }
  catch (err) { fail(res, err); }
}

export async function bulkCancelHandler(req: Request, res: Response) {
  try { bulkTools.cancel(req.params.jobId); ok(res, { cancelled: true }); }
  catch (err) { fail(res, err); }
}

// ---------- recruitment in Discord ----------
export async function postApplyPanelHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const guild = await guildFor(communityId);
    if (!guild) throw new Error('The bot is not connected to this server right now.');
    const channel = isSnowflake(req.body?.channelId) ? guild.channels.cache.get(req.body.channelId) : null;
    if (!channel) throw new Error('Pick a channel for the Apply panel.');
    const { discordRecruitment } = await import('../services/recruitment/discordRecruitment.service.js');
    const r = await discordRecruitment.postPanel(communityId, channel);
    ok(res, { posted: true, updated: r.updated });
  } catch (err) { fail(res, err); }
}

/** Search server members by name for pickers (no typing IDs). */
export async function searchMembersHandler(req: Request, res: Response) {
  try {
    const guild = await guildFor(req.params.communityId);
    if (!guild) return ok(res, []);
    const q = str(req.query.q, 50);
    let members: any[] = [];
    if (isSnowflake(q)) {
      const m = await guild.members.fetch(q).catch(() => null);
      members = m ? [m] : [];
    } else if (q) {
      members = Array.from((await guild.members.search({ query: q, limit: 20 }).catch(() => new Map())).values());
    } else {
      members = Array.from(guild.members.cache.values()).slice(0, 20);
    }
    ok(res, members.filter((m: any) => !m.user.bot || req.query.bots === '1').map((m: any) => ({
      id: m.id, name: m.displayName, username: m.user.username, avatar: m.user.displayAvatarURL({ size: 64 }),
    })));
  } catch (err) { fail(res, err, 500); }
}

/** Draft rules-quiz questions from the server's rules and guide (Community Brain). Not saved until the owner saves. */
export async function draftQuizHandler(req: Request, res: Response) {
  try {
    const { communityQuestionsService } = await import('../services/communityQuestions.service.js');
    const rules = (await communityQuestionsService.listGuidelines(req.params.communityId)).filter((g: any) => g.enabled !== false);
    if (!rules.length) throw new Error('Add your server rules first (Server tools → Recruitment → Server rules, just above the quiz), then try again.');
    const count = int(req.body?.count, 3, 15, 6);
    // AI first; if it is unavailable for any reason, build questions straight from the rules (no AI needed).
    const aiQuestions = await (async () => {
    const { GeminiAIProvider } = await import('../services/ai/geminiProvider.js');
    const ai = new GeminiAIProvider();
    if (!ai.isConfigured()) throw new Error('not configured');
    const prompt = `Write ${count} multiple-choice questions that check whether a new applicant has read and understood these Discord community rules. Each question must have exactly 4 short options, one correct. Add a one-sentence friendly explanation of the rule. Reply with JSON only: [{"question":"","options":["","","",""],"correct":0,"explain":""}]\n\nRULES:\n${rules.map((g: any) => `- ${g.title}: ${g.description}`).join('\n').slice(0, 8000)}`;
    // Never wait long for the AI: after 12 seconds the quiz is built from the rules instead.
    const out: any = await Promise.race([ai.generateText(prompt, { temperature: 0.4, maxTokens: 2000 }), new Promise((_, rej) => setTimeout(() => rej(new Error('ai-timeout')), 12_000))]);
    const json = String(out.text || '').replace(/^[^\[]*/, '').replace(/[^\]]*$/, '');
    const arr = JSON.parse(json);
    const questions = (Array.isArray(arr) ? arr : []).slice(0, count).map((q: any, i: number) => ({
      id: `ai${Date.now().toString(36)}${i}`, question: str(q.question, 250), options: (q.options || []).slice(0, 4).map((o: any) => str(o, 80)), correct: int(q.correct, 0, 3, 0), explain: str(q.explain, 500),
    })).filter((q: any) => q.question && q.options.length === 4);
    if (!questions.length) throw new Error('empty');
    return questions;
    })().catch(() => null);
    ok(res, aiQuestions && aiQuestions.length ? aiQuestions : quizFromRules(rules, count));
  } catch (err: any) { fail(res, err); }
}

/** Rules quiz without AI: "Which of these is one of our rules?" with clearly wrong answers. */
const WRONG_ANSWERS = [
  'Spamming is fine as long as it is funny', 'Staff instructions are optional', 'You may share other members’ personal info',
  'Advertising other servers is welcome anywhere', 'Arguments are settled by fighting in-game', 'Rules only apply to new members',
  'Insulting others is allowed in voice chat', 'Any channel can be used for anything', 'Cheats and hacks may be shared in DMs',
  'Pinging @everyone is allowed for any reason', 'You can ignore warnings from moderators', 'NSFW content is fine in general chat',
  'Alt accounts may be used to avoid bans', 'Leaking private staff chats is allowed', 'Breaking Discord’s Terms is fine here',
];
function quizFromRules(rules: any[], count: number) {
  const pick = [...rules].sort(() => Math.random() - 0.5).slice(0, count);
  const stems = ['Which of these is one of our server rules?', 'Which statement matches our rules?', 'You are about to post in the server. Which rule applies?', 'Which of these do our rules say?'];
  return pick.map((g: any, i: number) => {
    const right = str(String(g.title || '').replace(/[*_`]/g, ''), 80);
    const wrong = [...WRONG_ANSWERS].sort(() => Math.random() - 0.5).slice(0, 3);
    const correct = Math.floor(Math.random() * 4);
    const options = [...wrong]; options.splice(correct, 0, right);
    return { id: `r${Date.now().toString(36)}${i}`, question: stems[i % stems.length], options, correct, explain: str(g.description && g.description !== g.title ? g.description : `Our rule: ${g.title}`, 500) };
  });
}

/** Where applicants read the rules: copied from rules channels (automatic) or the list below (manual). */
export async function rulesSourceHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const t: any = await getToolkit(communityId);
    const { welcomeOnboardingService } = await import('../services/welcomeOnboarding.service.js');
    const w: any = await welcomeOnboardingService.getWelcomeConfig(communityId).catch(() => null);
    const welcomeIds: string[] = (w?.rulesChannelIds?.length ? w.rulesChannelIds : w?.rulesChannelId ? [w.rulesChannelId] : []).filter(isSnowflake);
    if (req.method === 'PUT') {
      const b = req.body || {};
      const source = b.source === 'LIST' ? 'LIST' : 'CHANNELS';
      const channelIds = (Array.isArray(b.channelIds) ? b.channelIds : []).filter(isSnowflake).slice(0, 5);
      await saveToolkit(communityId, { recruitment: { ...t.recruitment, rulesSource: source, rulesChannelIds: channelIds } as any });
      return ok(res, { source, channelIds, welcomeChannelIds: welcomeIds });
    }
    const channelIds = (t.recruitment.rulesChannelIds || []).filter(isSnowflake);
    ok(res, { source: t.recruitment.rulesSource || ((channelIds.length || welcomeIds.length) ? 'CHANNELS' : 'LIST'), channelIds, welcomeChannelIds: welcomeIds });
  } catch (err) { fail(res, err); }
}

export async function screeningThresholdHandler(req: Request, res: Response) {
  try {
    const { settingsService } = await import('../services/settings.service.js');
    const s: any = await settingsService.getConsolidatedSettings(req.params.communityId);
    ok(res, { threshold: Number(s?.recruitment?.screeningThreshold ?? 75) });
  } catch (err) { fail(res, err, 500); }
}

// ---------- Secure Setup ----------
export async function gateStatusHandler(req: Request, res: Response) {
  try {
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    const s: any = await secureGate.status(req.params.communityId);
    const { snapshot, ...gate } = s.gate || {};
    ok(res, { ...s, gate: { ...gate, hasSnapshot: Boolean(snapshot?.length) } });
  } catch (err) { fail(res, err, 500); }
}
export async function gateRestoreAccessHandler(req: Request, res: Response) {
  try {
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    ok(res, await secureGate.restoreAccess(req.params.communityId));
  } catch (err) { fail(res, err); }
}
export async function gateLockHandler(req: Request, res: Response) {
  try {
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    const b = req.body || {};
    {
      const { getGate } = await import('../services/recruitment/secureGate.service.js');
      const g0: any = await getGate(req.params.communityId);
      if (b.memberRoleId && b.memberRoleId === g0.applicantRoleId) throw new Error('The Member role must be different from the Applicant role (Applicant is what newcomers get before approval).');
      const t0: any = await getToolkit(req.params.communityId);
      const staff = [t0.recruitment.reviewChannelId, t0.recruitment.logChannelId].filter(Boolean);
      if (ids(b.publicChannelIds, 10).some((id: string) => staff.includes(id))) throw new Error('Staff channels (applications, recruitment log) can’t be public.');
    }
    await secureGate.lock(req.params.communityId, { memberRoleId: isSnowflake(b.memberRoleId) ? b.memberRoleId : undefined, createMemberRole: Boolean(b.createMemberRole), publicChannelIds: ids(b.publicChannelIds, 10), actorId: actor(req), mode: 'NEWCOMERS' });
    await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'OWNER', action: 'SECURE_SETUP_LOCK' as any, targetType: 'guild', targetId: req.params.communityId }).catch(() => undefined);
    ok(res, { started: true });
  } catch (err) { fail(res, err); }
}
export async function gateDiagnoseHandler(req: Request, res: Response) {
  try { const { secureGate } = await import('../services/recruitment/secureGate.service.js'); ok(res, await secureGate.diagnose(req.params.communityId)); } catch (err) { fail(res, err); }
}
export async function gateRepairHandler(req: Request, res: Response) {
  try {
    if (!isSnowflake(req.body?.memberRoleId)) throw new Error('Choose the role approved members get.');
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    const r = await secureGate.repairRoles(req.params.communityId, { memberRoleId: req.body.memberRoleId, actorId: actor(req) });
    await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'OWNER', action: 'SECURE_SETUP_REPAIR' as any, targetType: 'guild', targetId: req.params.communityId }).catch(() => undefined);
    ok(res, r);
  } catch (err) { fail(res, err); }
}
export async function gateRolesHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    const g: any = await secureGate.setRoles(req.params.communityId, { applicantRoleId: String(b.applicantRoleId || ''), memberRoleId: String(b.memberRoleId || ''), approvedExtraRoleIds: ids(b.approvedExtraRoleIds, 10) });
    ok(res, { applicantRoleId: g.applicantRoleId, memberRoleId: g.memberRoleId, approvedExtraRoleIds: g.approvedExtraRoleIds || [] });
  } catch (err) { fail(res, err); }
}
export async function gateAccessHandler(req: Request, res: Response) {
  try { const { secureGate } = await import('../services/recruitment/secureGate.service.js'); ok(res, await secureGate.access(req.params.communityId, isSnowflake(req.query.roleId) ? String(req.query.roleId) : undefined)); } catch (err) { fail(res, err); }
}
export async function gateGameAccessHandler(req: Request, res: Response) {
  try { const { secureGate } = await import('../services/recruitment/secureGate.service.js'); ok(res, await secureGate.gameAccess(req.params.communityId, req.body?.apply !== true, { roleIds: ids(req.body?.roleIds, 10), excludeChannels: (Array.isArray(req.body?.excludeChannels) ? req.body.excludeChannels : []).map(String).slice(0, 30) })); } catch (err) { fail(res, err); }
}
export async function gateUndoHandler(req: Request, res: Response) {
  try {
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    const n = await secureGate.undo(req.params.communityId);
    await auditService.log({ communityId: req.params.communityId, actorUserId: actor(req), actorRole: 'OWNER', action: 'SECURE_SETUP_UNDO' as any, targetType: 'guild', targetId: req.params.communityId }).catch(() => undefined);
    ok(res, { restored: n });
  } catch (err) { fail(res, err); }
}
export async function gateConfirmHandler(req: Request, res: Response) {
  try {
    if (String(req.body?.confirmText || '').trim().toUpperCase() !== 'LOCKED') throw new Error('Type LOCKED to confirm.');
    const { secureGate } = await import('../services/recruitment/secureGate.service.js');
    await secureGate.confirm(req.params.communityId, actor(req), Boolean(req.body?.nativeApplyOff));
    ok(res, { verified: true });
  } catch (err) { fail(res, err); }
}

// ---------- Google Sheets ----------
export async function sheetScriptHandler(req: Request, res: Response) {
  try {
    const { sheetsSync, newSheetToken } = await import('../services/recruitment/sheetsSync.service.js');
    const t = await getToolkit(req.params.communityId);
    let token = t.recruitment.sheetToken;
    if (!token) { token = newSheetToken(); await saveToolkit(req.params.communityId, { recruitment: { ...t.recruitment, sheetToken: token } }); }
    ok(res, { script: sheetsSync.script(token), url: t.recruitment.sheetWebhookUrl || '', viewUrl: t.recruitment.sheetViewUrl || '', roleIds: t.recruitment.sheetRoleIds || [], lastSync: t.recruitment.sheetLastSync || null });
  } catch (err) { fail(res, err, 500); }
}
export async function sheetConnectHandler(req: Request, res: Response) {
  try {
    const { sheetsSync, isSheetUrl } = await import('../services/recruitment/sheetsSync.service.js');
    const url = String(req.body?.url || '').trim();
    if (url && !isSheetUrl(url)) throw new Error('Paste the Web app URL from Apps Script. It looks like https://script.google.com/macros/s/…/exec');
    const t = await getToolkit(req.params.communityId);
    await saveToolkit(req.params.communityId, { recruitment: { ...t.recruitment, sheetWebhookUrl: url || undefined } });
    if (!url) return ok(res, { connected: false });
    const rows = await sheetsSync.resync(req.params.communityId);
    ok(res, { connected: true, rows });
  } catch (err) { fail(res, err); }
}
export async function sheetResyncHandler(req: Request, res: Response) {
  try {
    const { sheetsSync } = await import('../services/recruitment/sheetsSync.service.js');
    ok(res, { rows: await sheetsSync.resync(req.params.communityId) });
  } catch (err) { fail(res, err); }
}

export async function provisionWorkspaceHandler(req: Request, res: Response) {
  try {
    const { workspace } = await import('../services/serverWorkspace.service.js');
    ok(res, await workspace.provision(req.params.communityId));
  } catch (err) { fail(res, err); }
}

/** Server rules used for the consent step and the rules quiz. */
export async function listRulesHandler(req: Request, res: Response) {
  try {
    const { communityQuestionsService } = await import('../services/communityQuestions.service.js');
    ok(res, await communityQuestionsService.listGuidelines(req.params.communityId));
  } catch (err) { fail(res, err, 500); }
}
export async function addRuleHandler(req: Request, res: Response) {
  try {
    const { communityQuestionsService } = await import('../services/communityQuestions.service.js');
    const list = await communityQuestionsService.listGuidelines(req.params.communityId);
    ok(res, await communityQuestionsService.addGuideline(req.params.communityId, {
      title: str(req.body?.title, 120), description: str(req.body?.description, 1000), category: 'RULE', order: list.length + 1,
    }));
  } catch (err) { fail(res, err); }
}
export async function deleteRuleHandler(req: Request, res: Response) {
  try {
    const { communityGuidelinesRepository } = await import('../repositories/index.js');
    const g: any = await communityGuidelinesRepository.findById(req.params.ruleId);
    if (!g || g.communityId !== req.params.communityId) throw new Error('Rule not found.');
    await communityGuidelinesRepository.delete(g.id);
    ok(res, { deleted: true });
  } catch (err) { fail(res, err); }
}
/** Import rules from the server's Discord rules channel (or a picked channel): one rule per line/message. */
export async function importRulesHandler(req: Request, res: Response) {
  try {
    const communityId = req.params.communityId;
    const guild: any = await guildFor(communityId);
    if (!guild) throw new Error('The bot is not connected to this server.');
    const wanted: string[] = (Array.isArray(req.body?.channelIds) ? req.body.channelIds : [req.body?.channelId]).filter(isSnowflake).slice(0, 10);
    const chans: any[] = wanted.length ? wanted.map((id) => guild.channels.cache.get(id)).filter(Boolean) : [guild.rulesChannel].filter(Boolean);
    if (!chans.length) throw new Error('No rules channel found. Pick the channel that has your rules.');
    const compText = (c: any): string[] => [c?.content, c?.data?.content, ...((c?.components || []).flatMap(compText))].filter((x) => typeof x === 'string');
    const lines: string[] = []; let msgCount = 0; const problems: string[] = [];
    for (const ch of chans) {
      if (!ch?.messages) { problems.push(`#${ch?.name} is not a text channel`); continue; }
      let msgs: any[] = [];
      try { msgs = Array.from((await ch.messages.fetch({ limit: 50 })).values()).reverse() as any[]; }
      catch { problems.push(`the bot can't read #${ch.name} (give it View Channel and Read Message History there)`); continue; }
      msgCount += msgs.length;
      const text = msgs.map((m) => [m.content, ...m.embeds.map((e: any) => [e.title, e.description, ...(e.fields || []).map((f: any) => `${f.name}: ${f.value}`)].filter(Boolean).join('\n')), ...(m.components || []).flatMap(compText)].filter(Boolean).join('\n')).join('\n');
      for (const raw of text.split('\n')) {
        const l = raw.replace(/<a?:\w+:\d+>/g, '').replace(/^[\s>*_#`~|•\-–\d.)]+/, '').replace(/[*_`~]/g, '').trim();
        if (l.length < 6) continue;
        if (l.length <= 300) lines.push(l);
        else lines.push(...(l.match(/[^.!?]+[.!?]?/g) || []).map((x) => x.trim()).filter((x) => x.length >= 6 && x.length <= 300));
      }
    }
    const names = chans.map((c) => '#' + c.name).join(', ');
    if (!lines.length) throw new Error(problems.length ? `Couldn't import: ${problems.join('; ')}.` : msgCount ? `${names} has ${msgCount} message${msgCount === 1 ? '' : 's'} but no readable text (rules posted as images can't be read). Type them in the box instead.` : `${names} has no messages yet.`);
    const { communityQuestionsService } = await import('../services/communityQuestions.service.js');
    const existing = new Set((await communityQuestionsService.listGuidelines(communityId)).map((g: any) => g.title.toLowerCase()));
    let n = 0;
    for (const l of lines.slice(0, 40)) {
      const title = l.slice(0, 120);
      if (existing.has(title.toLowerCase())) continue;
      existing.add(title.toLowerCase());
      await communityQuestionsService.addGuideline(communityId, { title, description: l.length > 120 ? l : '', category: 'RULE', order: existing.size + ++n });
    }
    ok(res, { added: n, channel: names.replace(/^#/, ''), skipped: problems });
  } catch (err) { fail(res, err); }
}

/** Who may open the sheet from Discord (/sheet). */
export async function sheetAccessHandler(req: Request, res: Response) {
  try {
    const viewUrl = String(req.body?.viewUrl || '').trim();
    if (viewUrl && !/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+/.test(viewUrl)) throw new Error('Paste the sheet link from your browser. It looks like https://docs.google.com/spreadsheets/d/…');
    const roleIds = (Array.isArray(req.body?.roleIds) ? req.body.roleIds : []).filter(isSnowflake).slice(0, 25);
    const t = await getToolkit(req.params.communityId);
    await saveToolkit(req.params.communityId, { recruitment: { ...t.recruitment, sheetViewUrl: viewUrl || undefined, sheetRoleIds: roleIds } });
    ok(res, { saved: true });
  } catch (err) { fail(res, err); }
}

/** The bot's display name in THIS server only (Discord nickname). Other servers and the bot's account are unchanged. */
export async function botNicknameHandler(req: Request, res: Response) {
  try {
    const guild: any = await guildFor(req.params.communityId);
    if (!guild?.members?.me) throw new Error('The bot is not connected to this server.');
    const nick = String(req.body?.nickname || '').trim().slice(0, 32);
    await guild.members.me.setNickname(nick || null, 'Changed from the Community Manager dashboard');
    ok(res, { nickname: guild.members.me.nickname || '', botName: guild.members.me.user.username });
  } catch (err: any) {
    fail(res, /Missing Permissions/i.test(err?.message || '') ? new Error('The bot needs the “Change Nickname” permission in this server.') : err);
  }
}

/* ------------------------------------------------------------------ */
/* Recruiter codes: naming series, import/export, edit, status, history */
/* ------------------------------------------------------------------ */
async function codeRepos() {
  const repos = await import('../repositories/index.js');
  return { codes: repos.recruiterCodesRepository as any, apps: (repos as any).applicationsRepository, flags: new (await import('../repositories/firestore.repository.js')).FirestoreRepository<any>('recruiterCodeLogs') };
}
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const nowIso = () => new Date().toISOString();

async function codeLog(communityId: string, codeId: string, code: string, action: string, by: string, detail?: string) {
  const { flags } = await codeRepos();
  await flags.create({ communityId, codeId, code, action, by, detail, at: nowIso() }).catch(() => undefined);
  if (action === 'CREATED' || action === 'UPDATED') void import('../services/recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.syncCode(communityId, codeId)).catch(() => undefined);
}

/**
 * Code pattern. Modes:
 *  FIXED       prefix + number              e.g. KTECH-007
 *  INITIALS    initials of the member's name e.g. Kunal Pareek -> KP-007
 *  FIRST       first N letters               e.g. KUN-007
 *  FIRST_LAST  first N + last M letters      e.g. KU + EK -> KUEK-007
 * An optional fixed text can go before the name part, and a suffix after the number.
 */
function seriesCode(s: any, n: number, name = '') { return buildCode(s, n, name); }

/** Picks the series for a member: the first role-based series whose roles they have, else the default. */
async function pickSeries(t: any, communityId: string, discordId?: string): Promise<{ series: any; ruleId: string | null }> {
  const rules: any[] = (t.recruitment as any).codeRules || [];
  if (discordId && rules.some((r) => r.enabled !== false && r.roleIds?.length)) {
    const guild: any = await guildFor(communityId);
    const member: any = guild ? await guild.members.fetch(discordId).catch(() => null) : null;
    const has = (id: string) => !!member?.roles?.cache?.has(id);
    const rule = rules.find((r) => r.enabled !== false && (r.roleIds || []).some(has));
    if (rule) return { series: { ...rule.series, enabled: true }, ruleId: rule.id };
  }
  return { series: (t.recruitment as any).codeSeries || {}, ruleId: null };
}

async function nextSeriesCode(communityId: string, name = '', discordId?: string) {
  const t = await getToolkit(communityId);
  const { series: s, ruleId } = await pickSeries(t, communityId, discordId);
  if (!s.enabled) return null;
  const { codes } = await codeRepos();
  const existing = new Set((await codes.listForTenant(communityId)).map((c: any) => c.code));
  let n = Math.max(1, Number(s.next) || 1);
  while (existing.has(seriesCode(s, n, name))) n++;
  const rec: any = t.recruitment;
  if (ruleId) await saveToolkit(communityId, { recruitment: { ...rec, codeRules: (rec.codeRules || []).map((r: any) => (r.id === ruleId ? { ...r, series: { ...r.series, next: n + 1 } } : r)) } as any });
  else await saveToolkit(communityId, { recruitment: { ...rec, codeSeries: { ...s, next: n + 1 } } as any });
  return seriesCode(s, n, name);
}

/**
 * Give a newly approved member their own recruiter code (once), using the naming series, and DM it.
 * Called when an application is approved and the member is in the server.
 */
/** After approval: the in-game name they wrote in the application becomes their server nickname (if this is switched on). */
export async function applyApplicationNickname(communityId: string, discordId: string): Promise<string | null> {
  const tk: any = await getToolkit(communityId);
  const qid = tk?.recruitment?.nicknameQuestionId;
  if (!qid) return null;
  const { apps } = await codeRepos();
  const list: any[] = await apps.list({ where: [{ field: 'communityId', operator: '==', value: communityId }, { field: 'applicantDiscordUserId', operator: '==', value: discordId }] } as any).catch(() => []);
  const app = list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  const raw = String((app?.answers || []).find((x: any) => x.questionId === qid)?.answerText || '');
  const name = raw.replace(/<[@#&!]+\d+>/g, '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
  if (!name) return null;
  const guild = await guildFor(communityId);
  const member: any = await guild?.members?.fetch(discordId).catch(() => null);
  if (!member || member.nickname === name) return name;
  if (!member.manageable) return null; // the bot's role is below theirs, or they own the server
  await member.setNickname(name, 'In-game name from their application').catch(() => undefined);
  return name;
}

const issuing = new Set<string>();
const pendingCodes = async () => new (await import('../repositories/firestore.repository.js')).FirestoreRepository<any>('pendingRecruiterCodes');
/** Role-based series that are switched on (they have roles to look for). */
function activeRoleRules(t: any): any[] { return ((t.recruitment as any).codeRules || []).filter((r: any) => r.enabled !== false && (r.roleIds || []).length); }

/**
 * Only when "Different series by role" is on: a code is given once the member holds one of those roles.
 * Approved members who do not have the role yet wait here, and get their code the moment the role is added.
 * Without role series, nothing waits: the code is given right at approval.
 */
export async function issuePendingCodeOnRole(communityId: string, member: any): Promise<string | null> {
  if (!member?.id || member.user?.bot) return null;
  const repo: any = await pendingCodes();
  const id = `${communityId}_${member.id}`;
  const pending = await repo.getById(id).catch(() => null);
  if (!pending) return null;
  const t: any = await getToolkit(communityId);
  const rules = activeRoleRules(t);
  if (rules.length && !rules.some((r) => (r.roleIds || []).some((rid: string) => member.roles?.cache?.has(rid)))) return null; // still waiting
  const code = await issueMemberCode(communityId, member.id, pending.name || member.displayName || member.user?.username || '');
  if (code) await repo.delete(id).catch(() => undefined);
  return code;
}

export async function issueMemberCode(communityId: string, discordId: string, name: string): Promise<string | null> {
  const t: any = await getToolkit(communityId);
  if (!t.recruitment.codeForNewMembers) return null;
  const lockKey = `${communityId}:${discordId}`;
  if (issuing.has(lockKey)) return null; // approval and a role event at the same moment: only one makes the code
  issuing.add(lockKey);
  try {
  const { codes, apps } = await codeRepos();
  const mine = (await codes.listForTenant(communityId)).find((c: any) => (c.recruiterDiscordId || c.recruiterUserId) === discordId);
  if (mine) return mine.code;
  // Role-based series: wait until the member has one of the chosen roles.
  const rules = activeRoleRules(t);
  if (rules.length) {
    const guild: any = await guildFor(communityId);
    const gm: any = guild ? await guild.members.fetch(discordId).catch(() => null) : null;
    if (!gm || !rules.some((r) => (r.roleIds || []).some((rid: string) => gm.roles.cache.has(rid)))) {
      const repo: any = await pendingCodes();
      const pid = `${communityId}_${discordId}`;
      if (!(await repo.getById(pid).catch(() => null))) await repo.create(pid, { communityId, discordId, name: String(name || '').slice(0, 64), createdAt: nowIso() }).catch(() => undefined);
      return null;
    }
  }
  // The name for the code can come from an application answer (e.g. their in-game name).
  const qid = t.recruitment.codeNameQuestionId;
  if (qid) {
    const list: any[] = await apps.list({ where: [{ field: 'communityId', operator: '==', value: communityId }, { field: 'applicantDiscordUserId', operator: '==', value: discordId }] } as any).catch(() => []);
    const app = list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    const ans = String((app?.answers || []).find((a: any) => a.questionId === qid)?.answerText || '').trim();
    if (ans) name = ans.slice(0, 64);
  }
  let code = await nextSeriesCode(communityId, name, discordId);
  if (!code) code = seriesCode({ mode: 'FIRST', firstN: 4, padding: 3, prefix: '' }, Math.floor(100 + Math.random() * 900), name);
  const doc = await codes.create({
    communityId, code, recruiterUserId: discordId, recruiterDiscordId: discordId, recruiterName: String(name).slice(0, 64),
    status: 'ACTIVE', isActive: true, totalUses: 0, source: 'AUTO_ON_APPROVAL', createdAt: nowIso(), updatedAt: nowIso(),
  });
  await codeLog(communityId, doc.id, code, 'CREATED', 'bot', 'Given automatically when the member was approved');
  const sent = await dmCode(communityId, discordId, code);
  await codeLog(communityId, doc.id, code, sent ? 'DM_SENT' : 'DM_FAILED', 'bot', sent ? 'Code sent to the member by DM' : 'The member has DMs closed');
  return code;
  } finally { issuing.delete(lockKey); }
}

async function dmCode(communityId: string, discordId: string, code: string) {
  try {
    const guild: any = await guildFor(communityId);
    const user = await guild?.client?.users?.fetch(discordId);
    await user?.send(`🎟️ Your recruiter code for [**${guild?.name || 'the server'}**](https://discord.com/channels/${guild?.id || ''}) is **${code}**.\nShare it with people you invite: they enter it when they apply, and you get credit when they join. Use \`/mycode\` in the server any time to see it again (only you can see the reply).`);
    return true;
  } catch { return false; }
}

export async function listCodesHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const { codes } = await codeRepos();
    const t = await getToolkit(communityId);
    const list = (await codes.listForTenant(communityId)).sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
    ok(res, { codes: list, rules: (t.recruitment as any).codeRules || [], series: (t.recruitment as any).codeSeries || { enabled: false, mode: 'FIXED', prefix: 'REC-', padding: 3, next: 1, suffix: '', separator: '-', firstN: 3, lastM: 2 }, dmOnCreate: !!(t.recruitment as any).codeDmOnCreate, codeForNewMembers: !!(t.recruitment as any).codeForNewMembers, codeNameQuestionId: (t.recruitment as any).codeNameQuestionId || '', codeChannelId: (t.recruitment as any).codeChannelId || '', rewardBoardChannelId: (t.recruitment as any).rewardBoardChannelId || '', codeViewRoleIds: (t.recruitment as any).codeViewRoleIds || [] });
  } catch (err) { fail(res, err, 500); }
}

function cleanSeries(x: any) {
  return {
    mode: ['FIXED', 'INITIALS', 'FIRST', 'FIRST_LAST'].includes(x?.mode) ? x.mode : 'FIXED',
    prefix: String(x?.prefix || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16),
    suffix: String(x?.suffix || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 8),
    separator: ['-', '_', ''].includes(x?.separator) ? x.separator : '-',
    firstN: Math.max(1, Math.min(8, Number(x?.firstN) || 3)), lastM: Math.max(1, Math.min(8, Number(x?.lastM) || 2)),
    padding: Math.max(1, Math.min(8, Number(x?.padding) || 3)), next: Math.max(1, Number(x?.next) || 1),
  };
}

export async function codeSettingsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const series = { ...cleanSeries(b.series), enabled: !!b.series?.enabled };
    const rules = (Array.isArray(b.rules) ? b.rules : []).slice(0, 20).map((r: any, i: number) => ({
      id: String(r.id || `r${Date.now().toString(36)}${i}`).replace(/[^\w-]/g, '').slice(0, 32),
      name: String(r.name || '').trim().slice(0, 60) || `Series ${i + 1}`,
      enabled: r.enabled !== false,
      roleIds: (Array.isArray(r.roleIds) ? r.roleIds : []).filter(isSnowflake).slice(0, 10),
      series: cleanSeries(r.series),
    }));
    if (series.enabled && rules.some((r: any) => r.enabled && r.roleIds.length)) throw new Error('Only one can be on: the normal naming pattern or the role series. Turn one off first, then save.');
    const t = await getToolkit(communityId);
    const codeChannelId = isSnowflake(b.codeChannelId) ? b.codeChannelId : '';
    const rewardBoardChannelId = 'rewardBoardChannelId' in b ? (isSnowflake(b.rewardBoardChannelId) ? b.rewardBoardChannelId : '') : String((t.recruitment as any).rewardBoardChannelId || '');
    const prev: any = t.recruitment;
    await saveToolkit(communityId, { recruitment: { ...t.recruitment, codeSeries: series, codeRules: rules, codeDmOnCreate: !!b.dmOnCreate, codeForNewMembers: !!b.codeForNewMembers, ...('codeNameQuestionId' in b ? { codeNameQuestionId: String(b.codeNameQuestionId || '') } : {}), codeChannelId, rewardBoardChannelId, ...('codeViewRoleIds' in b ? { codeViewRoleIds: (Array.isArray(b.codeViewRoleIds) ? b.codeViewRoleIds : []).filter(isSnowflake).slice(0, 15) } : {}) } as any });
    const { recruiterBoards } = await import('../services/recruitment/recruiterBoards.service.js');
    if (codeChannelId && codeChannelId !== prev.codeChannelId) void recruiterBoards.syncAllCodes(communityId).catch(() => undefined);
    ok(res, { series, rules, dmOnCreate: !!b.dmOnCreate, codeForNewMembers: !!b.codeForNewMembers, codeChannelId, rewardBoardChannelId, example: seriesCode(series, series.next, 'Kunal Pareek') });
  } catch (err) { fail(res, err); }
}

/** Saves just the two channel pickers (they save as soon as one is picked). */
export async function codeChannelsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const t: any = await getToolkit(communityId);
    const rec: any = { ...t.recruitment };
    if ('codeChannelId' in b) rec.codeChannelId = isSnowflake(b.codeChannelId) ? b.codeChannelId : '';
    if ('rewardBoardChannelId' in b) rec.rewardBoardChannelId = isSnowflake(b.rewardBoardChannelId) ? b.rewardBoardChannelId : '';
    await saveToolkit(communityId, { recruitment: rec });
    let posted = 0;
    if (rec.codeChannelId && rec.codeChannelId !== t.recruitment.codeChannelId) {
      const { recruiterBoards } = await import('../services/recruitment/recruiterBoards.service.js');
      posted = await recruiterBoards.syncAllCodes(communityId).catch(() => 0);
    }
    ok(res, { codeChannelId: rec.codeChannelId || '', rewardBoardChannelId: rec.rewardBoardChannelId || '', posted });
  } catch (err) { fail(res, err); }
}

/** Create one code. Without a code, the next one in the naming series is used. */
export async function createCodeHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const { codes } = await codeRepos();
    if (!isSnowflake(b.recruiterDiscordId)) throw new Error('Pick the recruiter (Discord member) who owns this code.');
    let code = String(b.code || '').trim().toUpperCase();
    if (!code) code = (await nextSeriesCode(communityId, String(b.recruiterName || ''), b.recruiterDiscordId)) || '';
    if (!code) throw new Error('Type a code, or turn on a naming series to create codes automatically.');
    if (!CODE_RE.test(code)) throw new Error('Codes can use letters, numbers, - and _ (2–32 characters).');
    const all = await codes.listForTenant(communityId);
    if (all.some((c: any) => c.code === code)) throw new Error(`The code ${code} already exists.`);
    const has = all.find((c: any) => (c.recruiterDiscordId || c.recruiterUserId) === b.recruiterDiscordId);
    if (has) throw new Error(`This recruiter already has the code ${has.code}. Each recruiter gets one code: change that one instead.`);
    const doc = await codes.create({
      communityId, code, recruiterUserId: b.recruiterDiscordId, recruiterDiscordId: b.recruiterDiscordId, recruiterName: String(b.recruiterName || '').slice(0, 64),
      status: 'ACTIVE', isActive: true, totalUses: 0, usesRemaining: b.maxUses ? Math.max(1, Number(b.maxUses)) : undefined,
      expiresAt: b.expiresAt ? new Date(b.expiresAt).toISOString() : undefined, notes: String(b.notes || '').slice(0, 300),
      source: 'DASHBOARD', createdAt: nowIso(), updatedAt: nowIso(),
    });
    await codeLog(communityId, doc.id, code, 'CREATED', (req as any).user?.username || (req as any).user?.userId || 'staff');
    const t = await getToolkit(communityId);
    let dmSent = false;
    if (b.dm ?? (t.recruitment as any).codeDmOnCreate) {
      dmSent = await dmCode(communityId, b.recruiterDiscordId, code);
      await codeLog(communityId, doc.id, code, dmSent ? 'DM_SENT' : 'DM_FAILED', 'bot', dmSent ? 'Code sent to the recruiter by DM' : 'The recruiter has DMs closed');
    }
    ok(res, { code: doc, dmSent });
  } catch (err) { fail(res, err); }
}

export async function updateCodeHandler(req: Request, res: Response) {
  try {
    const { communityId, codeId } = req.params;
    const b = req.body || {};
    const { codes } = await codeRepos();
    const c: any = await codes.getById(codeId);
    if (!c || c.communityId !== communityId) throw new Error('Code not found.');
    const patch: any = { updatedAt: nowIso() };
    const changes: string[] = [];
    if (b.code !== undefined) {
      const code = String(b.code).trim().toUpperCase();
      if (!CODE_RE.test(code)) throw new Error('Codes can use letters, numbers, - and _ (2–32 characters).');
      if (code !== c.code) {
        if ((await codes.listForTenant(communityId)).some((x: any) => x.code === code)) throw new Error(`The code ${code} already exists.`);
        patch.code = code; changes.push(`code ${c.code} → ${code}`);
      }
    }
    if (b.recruiterDiscordId !== undefined && b.recruiterDiscordId !== c.recruiterDiscordId) {
      if (!isSnowflake(b.recruiterDiscordId)) throw new Error('Pick a recruiter.');
      const other = (await codes.listForTenant(communityId)).find((x: any) => x.id !== codeId && (x.recruiterDiscordId || x.recruiterUserId) === b.recruiterDiscordId);
      if (other) throw new Error(`This member already has the code ${other.code}. One member, one code.`);
      patch.recruiterDiscordId = b.recruiterDiscordId; patch.recruiterUserId = b.recruiterDiscordId; patch.recruiterName = String(b.recruiterName || '').slice(0, 64);
      changes.push(`recruiter → ${patch.recruiterName || b.recruiterDiscordId}`);
    }
    if (b.status && ['ACTIVE', 'INACTIVE'].includes(b.status) && b.status !== c.status) {
      patch.status = b.status; patch.isActive = b.status === 'ACTIVE'; changes.push(b.status === 'ACTIVE' ? 'activated' : 'deactivated');
    }
    if (b.maxUses !== undefined) { patch.usesRemaining = b.maxUses ? Math.max(1, Number(b.maxUses)) : null; changes.push(`limit ${b.maxUses || 'none'}`); }
    if (b.expiresAt !== undefined) { patch.expiresAt = b.expiresAt ? new Date(b.expiresAt).toISOString() : null; changes.push(`expires ${b.expiresAt ? new Date(b.expiresAt).toDateString() : 'never'}`); }
    if (b.notes !== undefined) patch.notes = String(b.notes).slice(0, 300);
    const updated = await codes.update(codeId, patch);
    if (changes.length) await codeLog(communityId, codeId, patch.code || c.code, 'UPDATED', (req as any).user?.username || 'staff', changes.join(', '));
    if (b.dm) {
      const sent = await dmCode(communityId, patch.recruiterDiscordId || c.recruiterDiscordId || c.recruiterUserId, patch.code || c.code);
      await codeLog(communityId, codeId, patch.code || c.code, sent ? 'DM_SENT' : 'DM_FAILED', 'bot');
    }
    ok(res, updated);
  } catch (err) { fail(res, err); }
}

export async function deleteCodeHandler(req: Request, res: Response) {
  try {
    const { communityId, codeId } = req.params;
    const { codes } = await codeRepos();
    const c: any = await codes.getById(codeId);
    if (!c || c.communityId !== communityId) throw new Error('Code not found.');
    await codes.delete(codeId);
    await codeLog(communityId, codeId, c.code, 'DELETED', (req as any).user?.username || 'staff');
    void import('../services/recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.syncCode(communityId, codeId, { code: c.code, owner: c.recruiterDiscordId || c.recruiterUserId })).catch(() => undefined);
    ok(res, { deleted: true });
  } catch (err) { fail(res, err); }
}

/** History of one code: changes plus the applications that used it. */
export async function codeHistoryHandler(req: Request, res: Response) {
  try {
    const { communityId, codeId } = req.params;
    const { codes, apps, flags } = await codeRepos();
    const c: any = await codes.getById(codeId);
    if (!c || c.communityId !== communityId) throw new Error('Code not found.');
    const logs = (await flags.listForTenant(communityId)).filter((l: any) => l.codeId === codeId);
    const used = apps ? (await apps.listForTenant(communityId)).filter((a: any) => String(a.recruiterCode || '').toUpperCase() === c.code)
      .map((a: any) => ({ at: a.createdAt, action: 'USED', by: a.applicantUsername || a.applicantName || 'applicant', detail: `Application ${String(a.status || '').toLowerCase()}` })) : [];
    ok(res, [...logs, ...used].sort((a: any, b: any) => String(b.at).localeCompare(String(a.at))).slice(0, 200));
  } catch (err) { fail(res, err); }
}

/** Import up to 200 rows per call; the dashboard sends batches and shows progress. */
export async function importCodesHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 200) : [];
    const mode = req.body?.mode === 'update' ? 'update' : 'skip';
    // One import at a time per server: a retried or repeated upload must not run beside the first one and make a second code.
    const prev = importLocks.get(communityId) || Promise.resolve();
    let release!: () => void;
    importLocks.set(communityId, new Promise<void>((r) => { release = r; }));
    await prev.catch(() => undefined);
    try {
    const { codes } = await codeRepos();
    const all: any[] = await codes.listForTenant(communityId);
    const byCode = new Map(all.map((c) => [c.code, c]));
    // Each recruiter has one code: remember who already has one.
    const byRecruiter = new Map<string, any>();
    for (const c of all) { const k = c.recruiterDiscordId || c.recruiterUserId; if (k && !byRecruiter.has(k)) byRecruiter.set(k, c); }
    const guild: any = await guildFor(communityId);
    const results: { row: number; code: string; result: 'created' | 'updated' | 'skipped' | 'error'; message?: string }[] = [];
    const touched = new Set<string>();
    // Read the "invites before the bot" credits once, not once per row (that made big files time out).
    const openingSums = new Map<string, number>();
    if (rows.some((r) => r.totalUses !== undefined && r.totalUses !== '')) {
      const { inviteCreditsRepository } = await import('../services/rewards/inviteRewards.service.js');
      for (const c of (await inviteCreditsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })) as any[]) {
        if (c.openingFor) openingSums.set(c.openingFor, (openingSums.get(c.openingFor) || 0) + (c.delta || 0));
      }
    }
    const work = async (r: any, i: number) => {
      const rowNo = Number(r.__row) || i + 2;
      const code = String(r.code || '').trim().toUpperCase();
      if (!code) return; // a member row from the template with no code filled in
      try {
        if (!CODE_RE.test(code)) throw new Error('Invalid code (letters, numbers, - and _, 2–32 characters).');
        let discordId = String(r.recruiterDiscordId || '').trim();
        if (!isSnowflake(discordId) && r.recruiterUsername && guild) {
          const q = String(r.recruiterUsername).replace(/^@/, '').toLowerCase();
          const found = (await guild.members.fetch({ query: q, limit: 5 }).catch(() => null))?.find((m: any) => m.user.username.toLowerCase() === q || m.displayName.toLowerCase() === q);
          if (found) discordId = found.id;
        }
        if (!isSnowflake(discordId)) throw new Error('Recruiter not found: add their Discord ID or exact username.');
        const status = String(r.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
        const gm: any = guild?.members?.cache?.get(discordId); // in the server: use their real server name and username
        const data: any = {
          recruiterUserId: discordId, recruiterDiscordId: discordId,
          recruiterName: String(gm?.displayName || r.recruiterName || r.recruiterUsername || '').slice(0, 64),
          recruiterUsername: String(gm?.user?.username || r.recruiterUsername || '').replace(/^@/, '').slice(0, 64),
          status, isActive: status === 'ACTIVE', usesRemaining: r.maxUses ? Math.max(1, Number(r.maxUses)) : undefined,
          expiresAt: r.expiresAt && !isNaN(new Date(r.expiresAt).getTime()) ? new Date(r.expiresAt).toISOString() : undefined,
          notes: String(r.notes || '').slice(0, 300), updatedAt: nowIso(),
        };
        const existing = byCode.get(code);
        const theirs = byRecruiter.get(discordId);
        if (!existing && theirs) { results.push({ row: rowNo, code, result: 'skipped', message: `Already has the code ${theirs.code} (one code per recruiter)` }); return; }
        if (existing && (existing.recruiterDiscordId || existing.recruiterUserId) !== discordId && mode === 'update') { results.push({ row: rowNo, code, result: 'error', message: 'This code belongs to another recruiter.' }); return; }
        if (existing) {
          if (mode === 'skip') { results.push({ row: rowNo, code, result: 'skipped', message: 'Already exists' }); return; }
          await codes.update(existing.id, data);
          await codeLog(communityId, existing.id, code, 'IMPORTED', 'import', 'Updated from file');
          if (r.totalUses !== undefined && r.totalUses !== '' && !isNaN(Number(r.totalUses))) {
            const d = await openingCount(communityId, code, discordId, Math.max(0, Math.round(Number(r.totalUses))), existing.id, existing.totalUses || 0, false, openingSums);
            if (d) { touched.add(discordId); }
          }
          results.push({ row: rowNo, code, result: 'updated' });
        } else {
          byRecruiter.set(discordId, { code }); // claimed before any waiting, so two rows for one person cannot both create
          const doc = await codes.create({ communityId, code, totalUses: Math.max(0, Number(r.totalUses) || 0), source: 'IMPORT', createdAt: nowIso(), ...data }).catch((e: any) => { byRecruiter.delete(discordId); throw e; });
          byCode.set(code, doc);
          await codeLog(communityId, doc.id, code, 'IMPORTED', 'import', 'Created from file');
          if (Number(r.totalUses) > 0) { await openingCount(communityId, code, discordId, Math.round(Number(r.totalUses)), doc.id, Math.round(Number(r.totalUses)), true, openingSums); touched.add(discordId); }
          results.push({ row: rowNo, code, result: 'created' });
        }
      } catch (e: any) {
        results.push({ row: rowNo, code, result: 'error', message: e.message });
      }
    };
    // A few rows at a time: each row waits on Discord and the database, so this is much faster than one by one.
    for (let i = 0; i < rows.length; i += 5) await Promise.all(rows.slice(i, i + 5).map((r, j) => work(r, i + j)));
    results.sort((a, b) => a.row - b.row);
    // Invites made before the bot count towards invite rewards, so reward roles apply straight away.
    if (touched.size) {
      const { inviteRewards } = await import('../services/rewards/inviteRewards.service.js');
      for (const id of touched) await inviteRewards.evaluate(communityId, id).catch(() => undefined);
    }
    // Imported counts change the code message and the reward board: refresh them now instead of waiting for the next activity.
    if (touched.size || results.some((x) => x.result === 'created' || x.result === 'updated')) {
      void (async () => {
        const { recruiterBoards } = await import('../services/recruitment/recruiterBoards.service.js');
        const fresh: any[] = await codes.listForTenant(communityId).catch(() => []);
        const done = new Set(results.filter((x) => x.result === 'created' || x.result === 'updated').map((x) => x.code));
        for (const c of fresh) {
          if (!done.has(c.code)) continue;
          await recruiterBoards.syncCode(communityId, c.id).catch(() => undefined);
          if (touched.has(c.recruiterDiscordId || c.recruiterUserId)) await recruiterBoards.refreshRecruiter(communityId, c.recruiterDiscordId || c.recruiterUserId).catch(() => undefined);
        }
      })();
    }
    ok(res, results);
    } finally { release(); }
  } catch (err) { fail(res, err); }
}
const importLocks = new Map<string, Promise<void>>();

/** Keeps one "opening count" credit per code, so earlier invites carry on into the reward count. */
async function openingCount(communityId: string, code: string, recruiterId: string, total: number, codeId: string, _current: number, created = false, sums?: Map<string, number>): Promise<number> {
  const { inviteCreditsRepository } = await import('../services/rewards/inviteRewards.service.js');
  const { codes } = await codeRepos();
  const have = sums
    ? (sums.get(code) || 0)
    : (await inviteCreditsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })).filter((c: any) => c.openingFor === code).reduce((n: number, c: any) => n + (c.delta || 0), 0);
  const delta = total - have;
  if (!delta) return 0;
  sums?.set(code, have + delta);
  await inviteCreditsRepository.create({ communityId, recruiterId, delta, note: `Invites before the bot (code ${code})`, by: 'import', openingFor: code, createdAt: nowIso() } as any);
  if (!created) { const cur: any = await codes.getById(codeId).catch(() => null); await codes.update(codeId, { totalUses: Math.max(0, (cur?.totalUses || 0) + delta), updatedAt: nowIso() }); }
  return delta;
}

/** Real status of what this server is connected to (no storage internals). */
export async function integrationsStatusHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const guild: any = await guildFor(communityId);
    const t = await getToolkit(communityId);
    ok(res, {
      discord: { connected: !!guild, guildId: guild?.id || '', guildName: guild?.name || '', memberCount: guild?.memberCount || 0, ping: guild?.client?.ws?.ping ?? null },
      sheets: { connected: !!t.recruitment.sheetWebhookUrl, viewUrl: (t.recruitment as any).sheetViewUrl || '' },
      ai: { configured: Boolean(process.env.GEMINI_API_KEY) },
    });
  } catch (err) { fail(res, err, 500); }
}

/** The basic recruitment switches (used by Recruitment → Settings). */
export async function recruitmentBasicsHandler(req: Request, res: Response) {
  try {
    const t = await getToolkit(req.params.communityId);
    const b = req.body || {};
    const rec: any = { ...t.recruitment };
    if (b.applyEnabled !== undefined) rec.applyEnabled = Boolean(b.applyEnabled);
    if (b.askRecruiterCode !== undefined) rec.askRecruiterCode = Boolean(b.askRecruiterCode);
    if (b.codeRequired !== undefined) rec.codeRequired = Boolean(b.codeRequired);
    await saveToolkit(req.params.communityId, { recruitment: rec });
    const provisioned = !t.recruitment.applyEnabled && rec.applyEnabled ? await import('../integrations/discord/setupProvision.js').then(({ provisionForFeature }) => provisionForFeature(req.params.communityId, 'recruitment')).catch(() => undefined) : undefined;
    ok(res, { applyEnabled: rec.applyEnabled, askRecruiterCode: rec.askRecruiterCode, codeRequired: !!rec.codeRequired, provisioned });
  } catch (err) { fail(res, err); }
}

/** Live member list from Discord: server nickname, username, roles, join date. Paged and searchable. */
export async function membersListHandler(req: Request, res: Response) {
  try {
    const guild: any = await guildFor(req.params.communityId);
    if (!guild) throw new Error('The bot is not connected to this server.');
    await allMembers(guild).catch(() => undefined);
    const q = str(req.query.q, 50).toLowerCase();
    const role = String(req.query.role || '');
    const kind = String(req.query.kind || 'humans');
    const sort = req.query.sort === 'name' ? 'name' : 'joined';
    const page = Math.max(1, Number(req.query.page) || 1);
    let list = Array.from(guild.members.cache.values()) as any[];
    if (kind === 'humans') list = list.filter((m) => !m.user.bot); else if (kind === 'bots') list = list.filter((m) => m.user.bot);
    if (role) list = list.filter((m) => m.roles.cache.has(role));
    if (q) list = list.filter((m) => m.displayName.toLowerCase().includes(q) || m.user.username.toLowerCase().includes(q) || m.id === q);
    list.sort((a, b) => (sort === 'name' ? a.displayName.localeCompare(b.displayName) : (b.joinedTimestamp || 0) - (a.joinedTimestamp || 0)));
    const total = list.length;
    const pageList = list.slice((page - 1) * 50, page * 50);
    const communityId = req.params.communityId;
    // Extra details for the 50 people on this page: level, voice time, warnings, application.
    const [levels, strikes, apps] = await Promise.all([
      Promise.all(pageList.map((m) => import('../services/features/levels.service.js').then(({ memberLevelsRepository }) => memberLevelsRepository.getById(`${communityId}_${m.id}`).catch(() => null)))),
      Promise.all(pageList.map((m) => warningPolicy.activePoints(communityId, m.id).then((r) => r.points).catch(() => 0))),
      (async () => {
        const out = new Map<string, any>();
        const { applicationsRepository } = await import('../repositories/index.js');
        for (let i = 0; i < pageList.length; i += 10) {
          const found: any[] = await applicationsRepository.list({ where: [{ field: 'applicantDiscordUserId', operator: 'in', value: pageList.slice(i, i + 10).map((m) => m.id) }] } as any).catch(() => []);
          for (const a of found) if (a.communityId === communityId && (!out.get(a.applicantDiscordUserId) || String(a.createdAt) > String(out.get(a.applicantDiscordUserId).createdAt))) out.set(a.applicantDiscordUserId, a);
        }
        return out;
      })(),
    ]);
    const repAll: Record<string, { score: number }> | null = await import('../services/toolkit/reputation.service.js').then(async (r) => ((await r.getRep(communityId)).enabled ? r.forMembers(communityId, pageList) : null)).catch(() => null);
    const me = guild.members.me;
    const myTop = me?.roles?.highest?.position ?? 0;
    const canManage = Boolean(me?.permissions?.has?.('ManageRoles'));
    const assignable = canManage ? Array.from(guild.roles.cache.values()).filter((r: any) => r.id !== guild.id && !r.managed && r.position < myTop && !r.permissions.has('Administrator')).sort((a: any, b: any) => b.position - a.position).map((r: any) => ({ id: r.id, name: r.name, color: r.hexColor })) : [];
    const ok_ = new Set(assignable.map((r: any) => r.id));
    const rows = pageList.map((m, i) => {
      const lv: any = levels[i];
      const app: any = apps.get(m.id);
      return {
        id: m.id, name: m.displayName, username: m.user.username, avatar: m.user.displayAvatarURL({ size: 64 }), bot: m.user.bot,
        joinedAt: m.joinedAt?.toISOString(), createdAt: m.user.createdAt?.toISOString(), timedOut: !!m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > Date.now(),
        boosting: !!m.premiumSinceTimestamp, level: lv ? lv.level || 0 : null, messages: lv?.messages || 0, voiceHours: lv?.voiceMinutes ? Math.round((lv.voiceMinutes / 60) * 10) / 10 : 0,
        reputation: repAll?.[m.id]?.score ?? null, warnPoints: strikes[i] || 0, application: app ? { status: app.status, code: app.recruiterCodeUsed || '' } : null,
        roles: m.roles.cache.filter((r: any) => r.id !== guild.id).sort((a: any, b: any) => b.position - a.position).map((r: any) => ({ id: r.id, name: r.name, color: r.hexColor, removable: ok_.has(r.id) })),
      };
    });
    ok(res, { total, page, pages: Math.max(1, Math.ceil(total / 50)), rows, assignableRoles: assignable, canManageRoles: canManage });
  } catch (err) { fail(res, err); }
}

/** Add or remove one role on one member from the dashboard (the small + and x on the Member list). */
export async function memberRoleHandler(req: Request, res: Response) {
  try {
    const guild: any = await guildFor(req.params.communityId);
    if (!guild) throw new Error('The bot is not connected to this server.');
    const roleId = String(req.body?.roleId || '');
    const add = req.body?.action !== 'remove';
    if (!isSnowflake(roleId) || !isSnowflake(req.params.userId)) throw new Error('Pick a member and a role.');
    const me = guild.members.me;
    if (!me?.permissions?.has?.('ManageRoles')) throw new Error('The bot needs the “Manage Roles” permission to change roles.');
    const role = guild.roles.cache.get(roleId);
    if (!role || role.id === guild.id) throw new Error('That role does not exist.');
    if (role.managed) throw new Error('That role belongs to a bot or integration and cannot be changed by hand.');
    if (role.position >= me.roles.highest.position) throw new Error(`The bot’s role must be above “${role.name}”. Move the bot’s role higher in Server Settings → Roles.`);
    if (role.permissions.has('Administrator')) throw new Error('Roles with Administrator can only be changed in Discord itself.');
    const member = await guild.members.fetch(req.params.userId).catch(() => null);
    if (!member) throw new Error('That member is no longer in the server.');
    if (member.id !== guild.ownerId && member.roles.highest.position >= me.roles.highest.position && !member.roles.cache.has(roleId)) throw new Error('The bot cannot change roles of someone ranked above it.');
    const by = (req as any).user?.username || (req as any).user?.userId || 'dashboard';
    if (add) await member.roles.add(roleId, `Dashboard: added by ${by}`); else await member.roles.remove(roleId, `Dashboard: removed by ${by}`);
    ok(res, { roles: member.roles.cache.filter((r: any) => r.id !== guild.id).sort((a: any, b: any) => b.position - a.position).map((r: any) => ({ id: r.id, name: r.name, color: r.hexColor, removable: !r.managed && r.position < me.roles.highest.position && !r.permissions.has('Administrator') })) });
  } catch (err) { fail(res, err); }
}

/** Preview a code pattern for a sample name (dashboard live preview). */
export function previewCode(series: any, name: string) { return seriesCode(series, Number(series?.next) || 1, name); }

/** Bots that join get this role automatically (Members & onboarding). */
/** Apply the "also current members" rules to everyone already in the server (dryRun = only count). */
export async function roleRulesSyncHandler(req: Request, res: Response) {
  try {
    const { roleRules } = await import('../services/toolkit/roleRules.service.js');
    ok(res, await roleRules.syncExisting(req.params.communityId, Boolean(req.body?.dryRun)));
  } catch (err) { fail(res, err); }
}

export async function botRoleHandler(req: Request, res: Response) {
  try {
    const t: any = await getToolkit(req.params.communityId);
    const botRoleId = isSnowflake(req.body?.botRoleId) ? req.body.botRoleId : undefined;
    await saveToolkit(req.params.communityId, { roleRules: { ...t.roleRules, botRoleId } } as any);
    ok(res, { botRoleId: botRoleId || '' });
  } catch (err) { fail(res, err); }
}

/** Remove one member's special access from an open review room (dashboard). */
export async function roomUninviteHandler(req: Request, res: Response) {
  try {
    const { reviewRooms } = await import('../services/toolkit/reviewRooms.service.js');
    ok(res, await reviewRooms.removeAccessFromDashboard(req.params.communityId, req.params.roomId, req.params.userId, (req as any).user?.userId));
  } catch (err) { fail(res, err); }
}

/** "How did you find us?" sources and what each one changes (recruiter code, extra question, pings, tag). */
export async function sourcesHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const t: any = await getToolkit(communityId);
    const sources = (Array.isArray(b.sources) ? b.sources : []).slice(0, 25).map((x: any, i: number) => ({
      id: String(x.id || `s${Date.now().toString(36)}${i}`).replace(/[^\w-]/g, '').slice(0, 32),
      name: str(x.name, 80), emoji: str(x.emoji, 64), description: str(x.description, 100), enabled: x.enabled !== false,
      codeMode: ['INHERIT', 'NONE', 'OPTIONAL', 'REQUIRED'].includes(x.codeMode) ? x.codeMode : 'INHERIT',
      detailLabel: str(x.detailLabel, 45), detailRequired: !!x.detailRequired,
      pingRoleIds: (Array.isArray(x.pingRoleIds) ? x.pingRoleIds : []).filter(isSnowflake).slice(0, 10),
      tag: str(x.tag, 40),
    })).filter((x: any) => x.name);
    if (b.askSource && !sources.some((x: any) => x.enabled)) throw new Error('Add at least one source (and keep it on) before asking applicants.');
    await saveToolkit(communityId, { recruitment: { ...t.recruitment, askSource: !!b.askSource, sources } as any });
    ok(res, { askSource: !!b.askSource, sources });
  } catch (err) { fail(res, err); }
}

/* ---------- Application questions (the Apply form) ---------- */
const QTYPES = ['SHORT_TEXT', 'LONG_TEXT', 'YES_NO', 'SINGLE_SELECT', 'NUMBER'];
export async function appQuestionsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const { applicationQuestionsRepository } = await import('../repositories/index.js');
    const repo: any = applicationQuestionsRepository;
    const t: any = await getToolkit(communityId);
    const list = async () => (await repo.listForTenant(communityId)).sort((a: any, b: any) => (a.order || 0) - (b.order || 0));
    const b = req.body || {};
    const clean = (x: any) => ({
      questionText: str(x.questionText, 300), guidance: str(x.guidance, 300),
      type: QTYPES.includes(x.type) ? x.type : 'SHORT_TEXT',
      options: (Array.isArray(x.options) ? x.options : String(x.options || '').split(',')).map((o: any) => str(o, 80)).filter(Boolean).slice(0, 25),
      required: x.required !== false, enabled: x.enabled !== false,
    });
    if (req.method === 'POST') {
      const q = clean(b);
      if (!q.questionText) throw new Error('Write the question.');
      const all = await list();
      await repo.create({ ...q, communityId, order: ((all[all.length - 1] as any)?.order || 0) + 1, createdAt: nowIso(), updatedAt: nowIso() });
    } else if (req.method === 'PUT' && req.params.questionId) {
      const cur: any = await repo.getById(req.params.questionId);
      if (!cur || cur.communityId !== communityId) throw new Error('Question not found.');
      const q = clean({ ...cur, ...b });
      if (!q.questionText) throw new Error('Write the question.');
      await repo.update(cur.id, { ...q, updatedAt: nowIso() });
    } else if (req.method === 'DELETE') {
      const cur: any = await repo.getById(req.params.questionId);
      if (!cur || cur.communityId !== communityId) throw new Error('Question not found.');
      await repo.delete(cur.id);
    } else if (req.method === 'PUT') {
      // order + special uses
      const ids: string[] = Array.isArray(b.order) ? b.order : [];
      for (let i = 0; i < ids.length; i++) await repo.update(ids[i], { order: i + 1 } as any).catch(() => undefined);
      const patch: any = {};
      if ('codeNameQuestionId' in b) patch.codeNameQuestionId = String(b.codeNameQuestionId || '');
      if ('nicknameQuestionId' in b) patch.nicknameQuestionId = String(b.nicknameQuestionId || '');
      if ('sourceQuestionId' in b) patch.sourceQuestionId = String(b.sourceQuestionId || '');
      if (Object.keys(patch).length) await saveToolkit(communityId, { recruitment: { ...t.recruitment, ...patch } as any });
    }
    const t2: any = await getToolkit(communityId);
    const qs = await list();
    const { sourceQuestionId } = await import('../services/recruitment/discordRecruitment.service.js');
    ok(res, { questions: qs, codeNameQuestionId: t2.recruitment.codeNameQuestionId || '', nicknameQuestionId: (t2.recruitment as any).nicknameQuestionId || '', sourceQuestionId: t2.recruitment.sourceQuestionId || '', autoSourceQuestionId: sourceQuestionId(t2.recruitment, qs.filter((q: any) => q.enabled !== false)), sourcesOn: !!t2.recruitment.askSource });
  } catch (err) { fail(res, err); }
}


// ---------- temporary roles ----------
export async function tempRolesListHandler(req: Request, res: Response) {
  try { ok(res, await (await import('../services/toolkit/tempRoles.service.js')).tempRoles.list(req.params.communityId)); } catch (err) { fail(res, err); }
}
export async function tempRolesGrantHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params; const b = req.body || {};
    const svc = await import('../services/toolkit/tempRoles.service.js');
    if (!isSnowflake(b.roleId)) throw new Error('Choose the role to give.');
    let userIds: string[] = ids(b.userIds, 100);
    if (isSnowflake(b.fromRoleId)) {
      const guild: any = await guildFor(communityId);
      if (!guild) throw new Error('The bot is not connected to this server right now.');
      await guild.members.fetch().catch(() => undefined);
      userIds = Array.from(guild.members.cache.values()).filter((m: any) => !m.user.bot && m.roles.cache.has(b.fromRoleId)).map((m: any) => m.id).slice(0, 500) as string[];
    }
    if (!userIds.length) throw new Error('Choose at least one member (or a role whose members get it).');
    const amount = int(b.amount, 1, 100000, 1); const unit = ['minutes', 'hours', 'days'].includes(b.unit) ? b.unit : 'days';
    ok(res, await svc.tempRoles.grant({ communityId, userIds, roleId: b.roleId, ms: svc.toMs(amount, unit), by: actor(req), reason: str(b.reason, 200) || undefined, dm: b.dm !== false }));
  } catch (err) { fail(res, err); }
}
export async function tempRolesEndHandler(req: Request, res: Response) {
  try { ok(res, { ended: await (await import('../services/toolkit/tempRoles.service.js')).tempRoles.end(req.params.communityId, req.params.id, `ended by ${actor(req)}`) }); } catch (err) { fail(res, err); }
}
export async function tempRolesExtendHandler(req: Request, res: Response) {
  try {
    const svc = await import('../services/toolkit/tempRoles.service.js');
    const unit = ['minutes', 'hours', 'days'].includes(req.body?.unit) ? req.body.unit : 'days';
    ok(res, { expiresAt: await svc.tempRoles.extend(req.params.communityId, req.params.id, svc.toMs(int(req.body?.amount, 1, 100000, 1), unit)) });
  } catch (err) { fail(res, err); }
}


// ---------- suggestions & feedback ----------
export async function suggestionsListHandler(req: Request, res: Response) {
  try { ok(res, await (await import('../services/toolkit/suggestions.service.js')).suggestions.list(req.params.communityId, { status: req.query.status ? String(req.query.status) : undefined, kind: req.query.kind ? String(req.query.kind) : undefined })); } catch (err) { fail(res, err); }
}
export async function suggestionsStatusHandler(req: Request, res: Response) {
  try {
    const b = req.body || {};
    ok(res, await (await import('../services/toolkit/suggestions.service.js')).suggestions.setStatus(req.params.communityId, req.params.id, String(b.status), actor(req), actor(req), str(b.reason, 300)));
  } catch (err) { fail(res, err); }
}


/** Phone push: each signed-in person manages their own devices. */
export async function pushKeyHandler(_req: Request, res: Response) {
  try { const { pushService } = await import('../services/push.service.js'); ok(res, { publicKey: await pushService.publicKey() }); } catch (err) { fail(res, err); }
}
export async function pushMineHandler(req: Request, res: Response) {
  try { const { pushService } = await import('../services/push.service.js'); ok(res, { devices: await pushService.mine(String((req as any).user?.discordUserId || (req as any).user?.userId)) }); } catch (err) { fail(res, err); }
}
export async function pushSubscribeHandler(req: Request, res: Response) {
  try {
    const { pushService } = await import('../services/push.service.js');
    const me = String((req as any).user?.discordUserId || (req as any).user?.userId);
    ok(res, await pushService.subscribe(me, req.body?.subscription, String(req.body?.device || ''), Array.isArray(req.body?.kinds) ? req.body.kinds : undefined));
  } catch (err) { fail(res, err); }
}
export async function pushUpdateHandler(req: Request, res: Response) {
  try {
    const { pushService } = await import('../services/push.service.js');
    const me = String((req as any).user?.discordUserId || (req as any).user?.userId);
    if (req.method === 'DELETE') await pushService.remove(me, req.params.id); else await pushService.setKinds(me, req.params.id, Array.isArray(req.body?.kinds) ? req.body.kinds : []);
    ok(res, { done: true });
  } catch (err) { fail(res, err); }
}
export async function pushTestHandler(req: Request, res: Response) {
  try { const { pushService } = await import('../services/push.service.js'); ok(res, { sent: await pushService.testMe(String((req as any).user?.discordUserId || (req as any).user?.userId)) }); } catch (err) { fail(res, err); }
}

// ---------------------------------------------------------------- server kit (templates, AI builder, backups)
export async function kitTemplatesHandler(req: Request, res: Response) {
  try {
    const { TEMPLATES } = await import('../services/serverKit.service.js');
    const t: any = await getToolkit(String(req.params.communityId));
    ok(res, { templates: TEMPLATES.map((x) => ({ id: x.id, name: x.name, description: x.description, roles: x.plan.roles.length, channels: x.plan.categories.reduce((n, c) => n + c.channels.length, 0) })), autoBackup: Boolean(t.serverKit?.autoBackup), enabled: Boolean(t.serverKit?.enabled) });
  } catch (err) { fail(res, err); }
}
async function planFrom(req: Request) {
  const k = await import('../services/serverKit.service.js');
  const b: any = req.body || {};
  if (b.templateId) { const tpl = k.TEMPLATES.find((x) => x.id === String(b.templateId)); if (!tpl) throw new Error('Unknown template.'); return { k, plan: tpl.plan }; }
  if (b.plan) return { k, plan: k.cleanPlan(b.plan) };
  const prompt = str(b.prompt, 400); if (prompt.length < 5) throw new Error('Describe the server in a few words, for example “a Valorant clan with scrims and a staff area”.');
  return { k, plan: await k.aiPlan(prompt) };
}
export async function kitPlanHandler(req: Request, res: Response) {
  try {
    const { k, plan } = await planFrom(req);
    const guild: any = await guildFor(String(req.params.communityId));
    ok(res, { plan, preview: guild ? k.previewPlan(guild, plan) : null });
  } catch (err) { fail(res, err); }
}
export async function kitApplyHandler(req: Request, res: Response) {
  try {
    const cid = String(req.params.communityId);
    const { k, plan } = await planFrom(req);
    const r = await k.applyPlan(cid, plan);
    await k.snapshot(cid, 'Before “' + plan.title + '”', true).catch(() => undefined);
    ok(res, r);
  } catch (err) { fail(res, err); }
}
export async function kitBackupsHandler(req: Request, res: Response) {
  try { const k = await import('../services/serverKit.service.js'); ok(res, await k.listBackups(String(req.params.communityId))); } catch (err) { fail(res, err); }
}
export async function kitBackupCreateHandler(req: Request, res: Response) {
  try { const k = await import('../services/serverKit.service.js'); ok(res, await k.snapshot(String(req.params.communityId), str((req.body || {}).label, 60), false)); } catch (err) { fail(res, err); }
}
export async function kitRestoreHandler(req: Request, res: Response) {
  try { const k = await import('../services/serverKit.service.js'); ok(res, await k.restore(String(req.params.communityId), String(req.params.backupId), Boolean((req.body || {}).withSettings))); } catch (err) { fail(res, err); }
}
export async function kitBackupDeleteHandler(req: Request, res: Response) {
  try {
    const k = await import('../services/serverKit.service.js');
    const b = await k.backupsRepository.getById(String(req.params.backupId)).catch(() => null);
    if (!b || b.communityId !== String(req.params.communityId)) throw new Error('Backup not found.');
    await k.backupsRepository.delete(b.id); ok(res, { deleted: true });
  } catch (err) { fail(res, err); }
}
export async function kitSettingsHandler(req: Request, res: Response) {
  try {
    const cid = String(req.params.communityId); const t: any = await getToolkit(cid);
    await saveToolkit(cid, { serverKit: { ...(t.serverKit || {}), autoBackup: Boolean((req.body || {}).autoBackup) } } as any); ok(res, { saved: true });
  } catch (err) { fail(res, err); }
}

// ---------------------------------------------------------------- embed & sticky kit
export async function embedsHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); const cid = String(req.params.communityId); ok(res, { kit: await k.getKit(cid), posts: await k.listPosts(cid) }); } catch (err) { fail(res, err); }
}
export async function embedSendHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); const b: any = req.body || {}; ok(res, await k.sendNow(String(req.params.communityId), String(b.channelId), k.cleanDesign(b.design), Boolean(b.publish), (Array.isArray(b.extraDesigns) ? b.extraDesigns : []).slice(0, 9).map((d: any) => k.cleanDesign(d)), /^\d{15,25}$/.test(String(b.editMessageId || '')) ? String(b.editMessageId) : '')); } catch (err) { fail(res, err); }
}
export async function embedScheduleHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); const b: any = req.body || {}; ok(res, await k.schedule(String(req.params.communityId), actor(req), String(b.channelId), k.cleanDesign(b.design), String(b.at), Boolean(b.publish))); } catch (err) { fail(res, err); }
}
export async function embedCancelHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); await k.cancelPost(String(req.params.communityId), String(req.params.postId)); ok(res, { cancelled: true }); } catch (err) { fail(res, err); }
}
export async function stickySetHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); const b: any = req.body || {}; ok(res, await k.setSticky(String(req.params.communityId), { id: b.id ? String(b.id) : undefined, channelId: String(b.channelId), design: k.cleanDesign(b.design) })); } catch (err) { fail(res, err); }
}
export async function stickyRemoveHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/embedKit.service.js'); await k.removeSticky(String(req.params.communityId), String(req.params.stickyId)); ok(res, { removed: true }); } catch (err) { fail(res, err); }
}
export async function autoPublishHandler(req: Request, res: Response) {
  try {
    const k = await import('../services/toolkit/embedKit.service.js'); const cid = String(req.params.communityId); const b: any = req.body || {};
    const kit = await k.getKit(cid); kit.autoPublish = { enabled: Boolean(b.enabled), channelIds: ids(b.channelIds, 25) };
    if (kit.autoPublish.enabled) kit.enabled = true;
    await k.saveKit(cid, kit); ok(res, kit);
  } catch (err) { fail(res, err); }
}

// ---------------------------------------------------------------- reputation + staff report
export async function reputationGetHandler(req: Request, res: Response) {
  try {
    const r = await import('../services/toolkit/reputation.service.js'); const cid = String(req.params.communityId);
    ok(res, { config: await r.getRep(cid), board: await r.leaderboard(cid, 50).catch(() => null) });
  } catch (err) { fail(res, err); }
}
export async function reputationSaveHandler(req: Request, res: Response) {
  try {
    const r = await import('../services/toolkit/reputation.service.js'); const cid = String(req.params.communityId); const b: any = req.body || {};
    const cur = await r.getRep(cid); const w: any = b.weights || {};
    const next = { ...cur, enabled: Boolean(b.enabled), takeBack: Boolean(b.takeBack), promoteHint: int(b.promoteHint, 50, 100, 85),
      weights: { tenure: int(w.tenure, 0, 50, cur.weights.tenure), level: int(w.level, 0, 50, cur.weights.level), voice: int(w.voice, 0, 50, cur.weights.voice), referrals: int(w.referrals, 0, 50, cur.weights.referrals), warnings: int(w.warnings, 0, 80, cur.weights.warnings) },
      unlocks: (Array.isArray(b.unlocks) ? b.unlocks : []).filter((u: any) => isSnowflake(u?.roleId)).slice(0, 10).map((u: any) => ({ score: int(u.score, 1, 100, 70), roleId: String(u.roleId) })) };
    await r.saveRep(cid, next); ok(res, next);
  } catch (err) { fail(res, err); }
}
export async function staffReportHandler(req: Request, res: Response) {
  try { const r = await import('../services/toolkit/staffReport.service.js'); ok(res, await r.staffReport(String(req.params.communityId), int(req.query.days, 1, 365, 30))); } catch (err) { fail(res, err); }
}

// ---------------------------------------------------------------- journey autopilot
export async function journeyGetHandler(req: Request, res: Response) {
  try { const j = await import('../services/toolkit/journey.service.js'); ok(res, await j.overview(String(req.params.communityId))); } catch (err) { fail(res, err); }
}
export async function journeySaveHandler(req: Request, res: Response) {
  try {
    const j = await import('../services/toolkit/journey.service.js'); const cid = String(req.params.communityId); const b: any = req.body || {};
    const cur = await j.getJourney(cid);
    const nz = (x: any, d: any) => ({ on: x?.on !== false, text: str(x?.text, 1500) || d.text });
    const next = { enabled: Boolean(b.enabled), quietDays: int(b.quietDays, 3, 90, cur.quietDays), welcome: nz(b.welcome, cur.welcome), firstEvent: nz(b.firstEvent, cur.firstEvent), checkIn: nz(b.checkIn, cur.checkIn),
      buddy: { ...nz(b.buddy, cur.buddy), roleId: isSnowflake(b.buddy?.roleId) ? b.buddy.roleId : undefined } };
    await j.saveJourney(cid, next as any); ok(res, next);
  } catch (err) { fail(res, err); }
}

// ---------------------------------------------------------------- roster + languages
export async function rosterGetHandler(req: Request, res: Response) {
  try { const r = await import('../services/toolkit/roster.service.js'); ok(res, await r.overview(String(req.params.communityId))); } catch (err) { fail(res, err); }
}
export async function rosterConfigHandler(req: Request, res: Response) {
  try {
    const r = await import('../services/toolkit/roster.service.js'); const cid = String(req.params.communityId); const b: any = req.body || {};
    const slots = (Array.isArray(b.slots) ? b.slots : []).slice(0, 30).map((x: any) => ({ role: str(x?.role, 40), target: int(x?.target, 0, 99, 1) })).filter((x: any) => x.role);
    const ranks = (Array.isArray(b.ranks) ? b.ranks : String(b.ranks || '').split(',')).map((x: any) => str(x, 40)).filter(Boolean).slice(0, 30);
    await r.saveRoster(cid, { enabled: Boolean(b.enabled), slots, ranks }); ok(res, { saved: true });
  } catch (err) { fail(res, err); }
}
export async function rosterEntryHandler(req: Request, res: Response) {
  try { const r = await import('../services/toolkit/roster.service.js'); await r.setEntry(String(req.params.communityId), req.body || {}); ok(res, { saved: true }); } catch (err) { fail(res, err); }
}
export async function rosterRemoveHandler(req: Request, res: Response) {
  try { const r = await import('../services/toolkit/roster.service.js'); await r.removeEntry(String(req.params.communityId), String(req.params.userId)); ok(res, { removed: true }); } catch (err) { fail(res, err); }
}
export async function rosterSuggestHandler(req: Request, res: Response) {
  try { const r = await import('../services/toolkit/roster.service.js'); ok(res, await r.suggestFromApplications(String(req.params.communityId))); } catch (err) { fail(res, err); }
}
export async function languagesGetHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/languageKit.service.js'); const cid = String(req.params.communityId); ok(res, { config: await k.getLang(cid), all: k.LANGS, stats: await k.stats(cid) }); } catch (err) { fail(res, err); }
}
export async function languagesSaveHandler(req: Request, res: Response) {
  try {
    const k = await import('../services/toolkit/languageKit.service.js'); const b: any = req.body || {};
    const offered = (Array.isArray(b.offered) ? b.offered : []).filter((x: any) => k.LANGS[String(x)]).map(String);
    await k.saveLang(String(req.params.communityId), { enabled: Boolean(b.enabled), defaultLang: k.LANGS[String(b.defaultLang)] ? String(b.defaultLang) : 'en', offered: offered.length ? offered : ['en'] }); ok(res, { saved: true });
  } catch (err) { fail(res, err); }
}
export async function languagesTestHandler(req: Request, res: Response) {
  try { const k = await import('../services/toolkit/languageKit.service.js'); const b: any = req.body || {}; if (!k.LANGS[String(b.lang)]) throw new Error('Pick a language.'); ok(res, { text: await k.translate(str(b.text, 800), String(b.lang)) }); } catch (err) { fail(res, err); }
}

export async function jobHealthHandler(_req: Request, res: Response) {
  try { const { jobSnapshot } = await import('../services/jobHealth.js'); ok(res, { jobs: jobSnapshot(), at: new Date().toISOString() }); } catch (err) { fail(res, err); }
}

export async function aiStatusHandler(_req: Request, res: Response) {
  try { const { aiStatus } = await import('../services/ai/geminiProvider.js'); ok(res, await aiStatus()); } catch (err) { fail(res, err); }
}

/**
 * Every log / report channel in one place (Settings -> Log channels). Each value is written to the setting the
 * feature already reads, and nothing else in that feature's settings is touched.
 */
export async function logChannelsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const [t, f] = await Promise.all([getToolkit(communityId), (await import('../services/features/featuresConfig.js')).getFeatures(communityId, true)]);
    ok(res, { serverLogs: f.logs.channelId || '', serverLogsEnabled: f.logs.enabled, tickets: t.tickets.logChannelId || '', recruitment: t.recruitment.logChannelId || '', automod: t.automod.logChannelId || '' });
  } catch (err) { fail(res, err); }
}

export async function saveLogChannelsHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const b = req.body || {};
    const pick = (v: unknown) => (v === '' ? '' : isSnowflake(v) ? String(v) : undefined);
    const t = await getToolkit(communityId);
    const patch: any = {};
    if (pick(b.tickets) !== undefined) patch.tickets = { ...t.tickets, logChannelId: pick(b.tickets) || undefined };
    if (pick(b.recruitment) !== undefined) patch.recruitment = { ...t.recruitment, logChannelId: pick(b.recruitment) || undefined };
    if (pick(b.automod) !== undefined) patch.automod = { ...t.automod, logChannelId: pick(b.automod) || undefined };
    if (Object.keys(patch).length) await saveToolkit(communityId, patch);
    if (pick(b.serverLogs) !== undefined) {
      const { getFeatures, saveFeatures } = await import('../services/features/featuresConfig.js');
      const f = await getFeatures(communityId, true);
      await saveFeatures(communityId, { logs: { ...f.logs, channelId: pick(b.serverLogs) || undefined } });
    }
    await logChannelsHandler(req, res);
  } catch (err) { fail(res, err); }
}

const boardJobs = new Map<string, any>();
/** Posts a reward card for every recruiter who does not have one yet. Runs in the background (it can take a few minutes); call again to see the result. */
export async function syncRecruiterBoardsHandler(req: Request, res: Response) {
  try {
    const id = req.params.communityId;
    const cur = boardJobs.get(id);
    if (cur?.state === 'running' || (cur?.state === 'done' && req.query.force !== '1' && Date.now() - Date.parse(cur.finishedAt || 0) < 30 * 60_000)) return res.json({ success: true, data: cur });
    const { recruiterBoards } = await import('../services/recruitment/recruiterBoards.service.js');
    boardJobs.set(id, { state: 'running', startedAt: new Date().toISOString() });
    recruiterBoards.createMissingBoards(id).then((r) => boardJobs.set(id, { state: 'done', finishedAt: new Date().toISOString(), ...r })).catch((e: any) => boardJobs.set(id, { state: 'error', error: String(e?.message || e) }));
    res.json({ success: true, data: boardJobs.get(id) });
  } catch (err: any) { res.status(400).json({ success: false, error: { message: err?.message || String(err) } }); }
}
