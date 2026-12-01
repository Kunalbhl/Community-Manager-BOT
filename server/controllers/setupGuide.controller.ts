/**
 * Setup guide: one checklist per module, computed from real settings and the live server,
 * so an admin can set everything up step by step in one place.
 */
import { Request, Response } from 'express';
import { PermissionFlagsBits } from 'discord.js';
import { getToolkit, guildFor } from '../services/toolkit/toolkitConfig.js';
import { getFeatures } from '../services/features/featuresConfig.js';
import { getGate } from '../services/recruitment/secureGate.service.js';
import { communityQuestionsService } from '../services/communityQuestions.service.js';
import { autoModerationRulesRepository } from '../repositories/index.js';
import { listModules } from '../services/modules.service.js';
import { welcomeOnboardingService } from '../services/welcomeOnboarding.service.js';
import { communitiesRepository } from '../repositories/index.js';

/** feature: the switch in "Choose your features" this step belongs to (hidden while it is off). check: just a place to review, not counted. */
interface Step { label: string; done: boolean; section: string; tab?: string; hint?: string; required?: boolean; find?: string; feature?: string; check?: boolean }
interface Module { key: string; title: string; description: string; steps: Step[]; offFeatures?: string[] }

export async function setupGuideHandler(req: Request, res: Response) {
  try {
    const { communityId } = req.params;
    const [t, f, gate, guild, qs, iqs, rules, automod, mods, welcome, community] = await Promise.all([
      getToolkit(communityId), getFeatures(communityId, true), getGate(communityId), guildFor(communityId),
      communityQuestionsService.listApplicationQuestions(communityId).catch(() => []),
      communityQuestionsService.listInterviewQuestions(communityId).catch(() => []),
      communityQuestionsService.listGuidelines(communityId).catch(() => []),
      autoModerationRulesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] } as any).catch(() => []),
      listModules(communityId).catch(() => []),
      welcomeOnboardingService.getWelcomeConfig(communityId).catch(() => ({} as any)),
      communitiesRepository.getById(communityId).catch(() => null),
    ]);
    const me = guild?.members?.me;
    const perm = (p: bigint) => Boolean(me?.permissions?.has(p));
    const r = t.recruitment;

    const modules: Module[] = [
      {
        key: 'server', title: 'Server connection', description: 'The bot is in your server with the permissions it needs.',
        steps: [
          { required: true, label: 'Bot is online in this server', done: Boolean(guild), section: 'home' },
          { required: true, label: 'Manage Roles and Manage Channels', done: perm(PermissionFlagsBits.ManageRoles) && perm(PermissionFlagsBits.ManageChannels), section: 'home', hint: 'Server Settings → Roles → Community Manager' },
          { label: 'Moderation permissions (timeout, kick, ban)', done: perm(PermissionFlagsBits.ModerateMembers) && perm(PermissionFlagsBits.KickMembers) && perm(PermissionFlagsBits.BanMembers), section: 'home' },
          { required: true, label: 'Workspace channels ready (applications, logs)', done: Boolean(r.reviewChannelId && r.logChannelId), section: 'server-tools', tab: 'recruit', find: 'Where things happen', hint: 'Press “Auto-configure workspace”.' , feature: 'recruitment' },
        ],
      },
      {
        key: 'secure', title: 'Secure Setup', description: 'Newcomers only see your public channels until they are approved.',
        steps: [
          { required: true, label: 'Lock the server for newcomers', done: Boolean(gate.memberRoleId && gate.publicChannelIds?.length && gate.job?.status !== 'FAILED'), section: 'server-tools', tab: 'recruit', find: 'Secure Setup' , feature: 'recruitment' },
          { required: true, label: 'Confirm Discord’s Apply to Join is off', done: gate.verified, section: 'server-tools', tab: 'recruit', find: 'Secure Setup' , feature: 'recruitment' },
        ],
      },
      {
        key: 'recruitment', title: 'Recruitment', description: 'People apply in Discord, get a private application chat, and staff decide.',
        steps: [
          { label: 'Rules & guidelines written', done: rules.length > 0, section: 'server-tools', tab: 'recruit', find: 'Server rules', hint: 'Shown to applicants before the quiz.' , feature: 'recruitment' },
          { required: true, label: 'Application questions', done: qs.length > 0, section: 'server-tools', tab: 'recruit', find: 'Application questions' , feature: 'recruitment' },
          { label: 'Rules quiz (4-answer questions)', done: r.screening.questions.length > 0, section: 'server-tools', tab: 'recruit', find: 'Rules quiz' , feature: 'recruitment' },
          { label: 'Messages to applicants', done: true, section: 'server-tools', tab: 'recruit', find: 'Your messages' , feature: 'recruitment' },
          { label: 'Reviewer ranks for escalation', done: t.reviewRooms.tiers.some((x) => x.roleIds.length), section: 'server-tools', tab: 'rooms', find: 'Reviewer ranks' , feature: 'reviewRooms' },
          { label: 'Roles given on approval', done: Boolean(gate.memberRoleId) || t.roleRules.rules.length > 0, section: 'server-tools', tab: 'roles', find: 'Role rules on approval' , feature: 'roleRules' },
          { label: 'Apply panel posted', done: Boolean((r as any).panelPostedAt), section: 'server-tools', tab: 'recruit', find: 'Apply panel' , feature: 'recruitment' },
          { label: 'Where applicants come from (“How did you find us?”)', done: Boolean((r as any).askSource), section: 'recruitment-settings', find: 'Where applicants come from', feature: 'recruitment' },
          { label: 'Recruiter codes for approved members', done: Boolean((r as any).codeForNewMembers || (r as any).codeSeries?.enabled), section: 'recruiter-codes', find: 'Code naming and delivery', feature: 'recruitment', hint: 'Choose the code name rule and the naming pattern.' },
        ],
      },
      {
        key: 'welcome', title: 'Welcome', description: 'Greet new members when they join.',
        steps: [
          { label: 'Welcome message in a channel', done: Boolean((welcome as any).enableServerWelcome && (welcome as any).welcomeChannelId), section: 'community', find: 'Welcome and goodbye', feature: 'welcome', hint: 'Pick the channel and write the message.' },
        ],
      },
      {
        key: 'interviews', title: 'Interviews', description: 'Automatic by Community Manager or manual by your interviewers.',
        steps: [
          { label: `Mode chosen (${r.interview.mode === 'AUTO' ? 'automatic' : 'manual'})`, done: true, section: 'server-tools', tab: 'recruit', find: 'Interview is run by' , feature: 'recruitment' },
          { label: 'Interview questions', done: r.interview.mode === 'MANUAL' || iqs.length > 0, section: 'server-tools', tab: 'recruit', find: 'Interview questions', hint: 'Needed for automatic interviews.' , feature: 'recruitment' },
        ],
      },
      {
        key: 'moderation', title: 'Moderation & safety', description: 'Warnings with automatic actions, auto-moderation and logs.',
        steps: [
          { label: 'Warning system on', done: t.warnings.enabled, section: 'server-tools', tab: 'warnings', find: 'How warnings work' , feature: 'warnings' },
          { label: 'Auto-moderation rules', done: (automod as any[]).length > 0, section: 'automod', find: 'Auto-Moderation' },
          { label: 'Server logs channel', done: Boolean(f.logs.enabled && f.logs.channelId), section: 'community-features', tab: 'logs', find: 'Server logs' , feature: 'logs' },
        ],
      },
      {
        key: 'tickets', title: 'Tickets', description: 'Members open private tickets by type; staff claim and close them.',
        steps: [
          { label: 'Ticket types and staff roles', done: t.tickets.enabled && t.tickets.staffRoleIds.length > 0, section: 'server-tools', tab: 'tickets', find: 'Ticket settings' , feature: 'tickets' },
          { label: 'Ticket panel posted', done: Boolean((t.tickets as any).panelPostedAt), section: 'server-tools', tab: 'tickets', find: 'Ticket panel' , feature: 'tickets' },
        ],
      },
      {
        key: 'community', title: 'Community features', description: 'Levels, giveaways, self-roles, verification, starboard, birthdays.',
        steps: [
          { label: 'Levels & XP', done: f.levels.enabled, section: 'community-features', tab: 'levels', find: 'Levels' , feature: 'levels' },
          { label: 'Verification for new members', done: f.verification.enabled, section: 'community-features', tab: 'verification', find: 'Verification', feature: 'verification' },
          { label: 'Birthdays', done: f.birthdays.enabled, section: 'community-features', tab: 'birthdays', find: 'Birthdays', feature: 'birthdays' },
          { label: 'Starboard', done: f.starboard.enabled, section: 'community-features', tab: 'starboard', find: 'Starboard', feature: 'starboard' },
          { label: 'Custom commands', done: f.customCommands.enabled, section: 'community-features', tab: 'custom', find: 'Custom commands', feature: 'customCommands' },
        ],
      },
      {
        key: 'dashboard', title: 'Team & alerts', description: 'Who can use the dashboard and where staff alerts go. Review these once.',
        steps: [
          { label: 'Who can use the dashboard (Team & access)', done: false, check: true, section: 'team-access' },
          { label: 'Where staff alerts are sent (Notifications)', done: false, check: true, section: 'notifications' },
          { label: 'Server time zone and bot name', done: false, check: true, section: 'settings', tab: 'server', find: 'Server time zone' },
        ],
      },
      {
        key: 'integrations', title: 'Integrations', description: 'Google Sheets record and SocialCord social media alerts.',
        steps: [
          { label: 'Google Sheets live record', done: Boolean(r.sheetWebhookUrl), section: 'server-tools', tab: 'recruit', find: '📊 Google Sheets' },
          { label: 'SocialCord social media alerts', done: Boolean((community as any)?.socialcordEnabled), section: 'integrations', find: 'SocialCord Notifier' },
        ],
      },
    ];
    // Everything starts off: only show the steps for features that are switched on, and say which ones are not.
    const on: Record<string, boolean> = Object.fromEntries((mods as any[]).map((x) => [x.key, x.enabled]));
    const labelOf: Record<string, string> = Object.fromEntries((mods as any[]).map((x) => [x.key, x.label]));
    for (const m of modules) {
      const hidden = m.steps.filter((st) => st.feature && on[st.feature] === false);
      m.steps = m.steps.filter((st) => !(st.feature && on[st.feature] === false));
      const off = Array.from(new Set(hidden.map((st) => labelOf[st.feature!] || st.feature!)));
      if (off.length) m.offFeatures = off;
    }
    const shown = modules.filter((m) => m.steps.length || m.offFeatures?.length);
    modules.length = 0; modules.push(...shown);
    const all = modules.flatMap((m) => m.steps).filter((st) => !st.check);
    res.json({ success: true, data: { modules, done: all.filter((s) => s.done).length, total: all.length, requiredLeft: all.filter((s) => s.required && !s.done).length } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: { message: err?.message } });
  }
}
