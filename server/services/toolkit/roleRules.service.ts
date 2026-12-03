/**
 * Recruitment role rules: when an application is approved, every enabled rule whose condition
 * matches adds / removes Discord roles. If the applicant has not joined the server yet,
 * the rules run again automatically when they join.
 */
import { applicationsRepository } from '../../repositories/index.js';
import { logger } from '../../logging/logger.js';
import { getToolkit, guildFor, isSnowflake, RoleRule, RuleCondition } from './toolkitConfig.js';

function answersOf(app: any): { q: string; a: string }[] {
  const raw = app?.answers;
  if (Array.isArray(raw)) return raw.map((x: any) => ({ q: String(x.questionText || x.questionId || ''), a: [x.answerText, ...(x.answerValues || [])].filter(Boolean).join(' ') }));
  if (raw && typeof raw === 'object') return Object.entries(raw).map(([q, a]) => ({ q, a: Array.isArray(a) ? a.join(' ') : String(a ?? '') }));
  return [];
}

/** What a rule may look at besides the application. */
export interface RuleContext { memberRoleIds?: string[] | null; matched?: Set<string>; now?: number }

/** Discord account creation time, from the user id (snowflake). */
export function accountCreatedAt(userId: unknown): number | null {
  try { return Number((BigInt(String(userId)) >> 22n) + 1420070400000n); } catch { return null; }
}

export function conditionsOf(rule: RoleRule): RuleCondition[] {
  if (Array.isArray(rule.conditions) && rule.conditions.length) return rule.conditions;
  return [rule.condition || { type: 'ALWAYS' }];
}
/** True when a rule needs the member to be in the server before it can be decided. */
export function needsMember(rule: RoleRule): boolean { return conditionsOf(rule).some((c: any) => c.type === 'HAS_ROLE'); }

export function conditionMatches(c: RuleCondition, app: any, ctx: RuleContext = {}): boolean {
  const x: any = c;
  const code = String(app.recruiterCodeUsed || app.recruiterCode || '').toLowerCase();
  const say = (q: string) => answersOf(app).filter((a) => !q || a.q.toLowerCase().includes(q.toLowerCase()));
  let r: boolean;
  switch (x.type) {
    case 'ALWAYS': r = true; break;
    case 'ANY_RECRUITER_CODE': r = Boolean(code); break;
    case 'RECRUITER_CODE': r = code === String(x.code || '').toLowerCase(); break;
    case 'CODE_PREFIX': r = Boolean(x.prefix) && code.startsWith(String(x.prefix).toLowerCase()); break;
    case 'SOURCE': r = String(app.source || app.recruitmentSource || '').toLowerCase() === String(x.source || '').toLowerCase(); break;
    case 'ANSWER_CONTAINS': r = say(String(x.question || '')).some((a) => a.a.toLowerCase().includes(String(x.value || '').toLowerCase())); break;
    case 'ANSWER_EQUALS': r = say(String(x.question || '')).some((a) => a.a.trim().toLowerCase() === String(x.value || '').trim().toLowerCase()); break;
    case 'SCORE_AT_LEAST': r = typeof app.screeningScore === 'number' && app.screeningScore >= Number(x.percent || 0); break;
    case 'ACCOUNT_AGE_DAYS': {
      const made = accountCreatedAt(app.applicantDiscordUserId || app.applicantDiscordId);
      r = made !== null && ((ctx.now ?? Date.now()) - made) / 86_400_000 >= Number(x.days || 0);
      break;
    }
    case 'HAS_ROLE': r = Boolean(ctx.memberRoleIds?.includes(String(x.roleId))); break;
    case 'RULE_MATCHED': r = x.ruleId ? Boolean(ctx.matched?.has(String(x.ruleId))) : Boolean(ctx.matched && ctx.matched.size > 0); break;
    default: r = false;
  }
  return x.not ? !r : r;
}

export function ruleMatches(rule: RoleRule, app: any, ctx: RuleContext = {}): boolean {
  const list = conditionsOf(rule);
  return rule.match === 'ANY' ? list.some((c) => conditionMatches(c, app, ctx)) : list.every((c) => conditionMatches(c, app, ctx));
}

/**
 * Goes through the rules from top to bottom. A rule can depend on earlier rules ("another rule matched"),
 * and a rule marked "stop here" ends the list when it matches.
 */
export function evaluateRules(rules: RoleRule[], app: any, ctx: RuleContext = {}): { rule: RoleRule; matched: boolean; stopped?: boolean }[] {
  const matched = new Set<string>();
  const out: { rule: RoleRule; matched: boolean; stopped?: boolean }[] = [];
  let stopped = false;
  for (const rule of rules) {
    if (!rule.enabled) { out.push({ rule, matched: false }); continue; }
    if (stopped) { out.push({ rule, matched: false, stopped: true }); continue; }
    const ok = ruleMatches(rule, app, { ...ctx, matched });
    if (ok) { matched.add(rule.id); if (rule.stopAfter) stopped = true; }
    out.push({ rule, matched: ok });
  }
  return out;
}

export const roleRules = {
  /** Applies matching rules. Returns a summary; marks the application if the member is not in the server yet. */
  async applyForApplication(applicationId: string): Promise<{ applied: string[]; pending: boolean; errors: string[] }> {
    const app: any = await applicationsRepository.getById(applicationId);
    const out = { applied: [] as string[], pending: false, errors: [] as string[] };
    if (!app) return out;
    const cfg = (await getToolkit(app.communityId)).roleRules;
    if (!cfg.enabled || !cfg.rules.some((r) => r.enabled)) return out;

    const guild = await guildFor(app.communityId);
    const userId = app.applicantDiscordUserId || app.applicantDiscordId;
    const member = guild && isSnowflake(userId) ? await guild.members.fetch(userId).catch(() => null) : null;
    const decided = evaluateRules(cfg.rules, app, { memberRoleIds: member ? Array.from(member.roles.cache.keys()) : null });
    // Rules that look at the member's current roles cannot be decided until they have joined.
    if (!member && decided.some((d) => d.rule.enabled && needsMember(d.rule))) {
      await applicationsRepository.update(applicationId, { pendingRoleRules: true } as any).catch(() => undefined);
      return { ...out, pending: true };
    }
    const rules = decided.filter((d) => d.matched).map((d) => d.rule);
    if (!rules.length) return out;
    if (!member) {
      await applicationsRepository.update(applicationId, { pendingRoleRules: true } as any).catch(() => undefined);
      return { ...out, pending: true };
    }
    for (const rule of rules) {
      for (const id of rule.addRoleIds.filter(isSnowflake)) {
        try { await member.roles.add(id, `Role rule: ${rule.name}`); out.applied.push(`+${guild.roles.cache.get(id)?.name || id}`); }
        catch (err: any) { out.errors.push(`${rule.name}: ${err?.message}`); }
      }
      for (const id of rule.removeRoleIds.filter(isSnowflake)) {
        try { await member.roles.remove(id, `Role rule: ${rule.name}`); out.applied.push(`-${guild.roles.cache.get(id)?.name || id}`); }
        catch (err: any) { out.errors.push(`${rule.name}: ${err?.message}`); }
      }
    }
    await applicationsRepository.update(applicationId, { pendingRoleRules: false, roleRulesAppliedAt: new Date().toISOString(), roleRulesResult: out } as any).catch(() => undefined);
    if (out.errors.length) logger.warn(`[RoleRules] ${applicationId}: ${out.errors.join('; ')}`);
    return out;
  },

  /** Called when a member joins: runs rules that were waiting for them. */
  async onMemberJoin(communityId: string, discordUserId: string) {
    const apps = await applicationsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }, { field: 'applicantDiscordId', operator: '==', value: discordUserId }] });
    for (const a of apps as any[]) if (a.pendingRoleRules) await this.applyForApplication(a.id);
  },

  /** Dry run for the dashboard: which rules would match this application. */
  async preview(applicationId: string) {
    const app: any = await applicationsRepository.getById(applicationId);
    if (!app) return [];
    const cfg = (await getToolkit(app.communityId)).roleRules;
    const guild = await guildFor(app.communityId);
    const userId = app.applicantDiscordUserId || app.applicantDiscordId;
    const member = guild && isSnowflake(userId) ? await guild.members.fetch(userId).catch(() => null) : null;
    return evaluateRules(cfg.rules, app, { memberRoleIds: member ? Array.from(member.roles.cache.keys()) : null })
      .map((d) => ({ id: d.rule.id, name: d.rule.name, enabled: d.rule.enabled, matches: d.matched, skippedByStop: Boolean(d.stopped) }));
  },

};
