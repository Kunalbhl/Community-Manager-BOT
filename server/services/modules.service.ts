/**
 * One place that knows every switchable feature ("module") and whether it is on.
 * Everything starts OFF. Turning one on also creates the channels it needs, reusing any that already exist
 * (setupProvision.ts); turning it off never deletes anything.
 */
import { getToolkit, saveToolkit } from './toolkit/toolkitConfig.js';
import { getFeatures, saveFeatures } from './features/featuresConfig.js';
import { welcomeOnboardingService } from './welcomeOnboarding.service.js';
import { applyFeature, PLAN_FEATURES, type Choice } from '../integrations/discord/channelPlan.js';

export interface ModuleInfo { key: string; label: string; description: string; enabled: boolean; group: 'Core' | 'Community' | 'Moderation' }

const DEFS: { key: string; label: string; description: string; group: ModuleInfo['group'] }[] = [
  { key: 'recruitment', label: 'Recruitment', description: 'Applications, review channel, recruitment log and the Apply to join channel for new joiners.', group: 'Core' },
  { key: 'welcome', label: 'Welcome & onboarding', description: 'Greets new members in a welcome channel.', group: 'Core' },
  { key: 'logs', label: 'Server logs', description: 'Joins, leaves, edits, deletions and role changes in a private log channel.', group: 'Core' },
  { key: 'roleRules', label: 'Role rules', description: 'Roles given automatically when an applicant is approved.', group: 'Core' },
  { key: 'reviewRooms', label: 'Review rooms', description: 'A private channel and voice room for each application.', group: 'Core' },
  { key: 'tickets', label: 'Tickets', description: 'Private support tickets opened with a button.', group: 'Moderation' },
  { key: 'warnings', label: 'Warnings', description: 'Warning points with automatic timeouts, kicks or bans.', group: 'Moderation' },
  { key: 'automod', label: 'Auto-moderation', description: 'Catches spam, invite links, mass mentions and bad words by itself. Raid protection is set up in the same place.', group: 'Moderation' },
  { key: 'scamShield', label: 'Scam & phishing shield', description: 'Removes links to known scam sites, fake Nitro pages and look-alikes of Discord and Steam. The scam list updates daily.', group: 'Moderation' },
  { key: 'altGuard', label: 'Alt & fake-account guard', description: 'Checks every new member for signs of a throwaway account: very new, no picture, random name.', group: 'Moderation' },
  { key: 'antiNuke', label: 'Anti-nuke (rogue admin protection)', description: 'Stops a hacked or rogue admin who deletes many channels or roles, or bans many people, in seconds.', group: 'Moderation' },
  { key: 'modmail', label: 'Modmail', description: 'Members send the bot a private message; staff answer from a private ticket channel.', group: 'Moderation' },
  { key: 'roster', label: 'Roster & skill matcher', description: 'Members have a role, rank and availability; the roster shows who covers what and flags the gaps.', group: 'Community' },
  { key: 'languages', label: 'Multi-language', description: 'Members pick a language with /language; the bot’s private messages to them are translated. /translate for any text.', group: 'Community' },
  { key: 'journey', label: 'Journey Autopilot', description: 'Follows each member from application to regular, sends welcome, buddy, first-event and check-in messages, and shows what keeps people.', group: 'Community' },
  { key: 'reputation', label: 'Reputation score', description: 'A clear trust score for every member from time in server, level, voice, referrals and warnings. Roles can unlock at a score.', group: 'Community' },
  { key: 'embedKit', label: 'Designed posts, sticky messages & auto-publish', description: 'Build good-looking announcements with a preview, schedule them, pin a message to the bottom of a channel and publish announcements automatically.', group: 'Community' },
  { key: 'serverKit', label: 'Server templates, AI builder & backups', description: 'Build a whole server from a template or one sentence, and keep daily backups you can restore with one click.', group: 'Core' },
  { key: 'verification', label: 'Verification', description: 'Members press a button or solve a question to unlock the server.', group: 'Moderation' },
  { key: 'levels', label: 'Levels & XP', description: 'XP for chatting, level roles and a leaderboard.', group: 'Community' },
  { key: 'suggestions', label: 'Suggestions & feedback', description: 'Members send ideas with /suggest and /feedback; staff approve or decline them.', group: 'Community' },
  { key: 'starboard', label: 'Starboard', description: 'Posts popular messages in a showcase channel.', group: 'Community' },
  { key: 'birthdays', label: 'Birthdays', description: 'Birthday messages and an optional birthday role.', group: 'Community' },
  { key: 'customCommands', label: 'Custom commands', description: 'Your own text commands such as !rules.', group: 'Community' },
];
export const MODULE_KEYS = DEFS.map((d) => d.key);

export async function listModules(communityId: string): Promise<ModuleInfo[]> {
  const [t, f, w] = await Promise.all([getToolkit(communityId), getFeatures(communityId, true), welcomeOnboardingService.getWelcomeConfig(communityId)]);
  const state: Record<string, boolean> = {
    recruitment: Boolean(t.recruitment.applyEnabled), welcome: Boolean(w.enableServerWelcome), logs: Boolean(f.logs.enabled),
    roleRules: Boolean(t.roleRules.enabled), reviewRooms: Boolean(t.reviewRooms.enabled), tickets: Boolean(t.tickets.enabled), automod: Boolean((t as any).automod?.enabled), scamShield: Boolean((t as any).automod?.scam?.enabled), altGuard: Boolean((t as any).automod?.alts?.enabled), antiNuke: Boolean((t as any).automod?.antiNuke?.enabled), modmail: Boolean(t.tickets.enabled && (t.tickets as any).modmail), serverKit: Boolean((t as any).serverKit?.enabled), embedKit: Boolean((t as any).embedKit?.enabled), reputation: Boolean((t as any).reputation?.enabled), journey: Boolean((t as any).journey?.enabled), roster: Boolean((t as any).roster?.enabled), languages: Boolean((t as any).languages?.enabled), suggestions: Boolean((t as any).suggestions?.enabled), warnings: Boolean(t.warnings.enabled),
    verification: Boolean(f.verification.enabled), levels: Boolean(f.levels.enabled), starboard: Boolean(f.starboard.enabled),
    birthdays: Boolean(f.birthdays.enabled), customCommands: Boolean(f.customCommands.enabled),
  };
  return DEFS.map((d) => ({ ...d, enabled: state[d.key] }));
}

/**
 * Switches one module on or off. Switching on first settles the channels the feature needs: the ones chosen in the
 * question (`choices`), or, with no answers, a similar channel that already exists, and only then a new one.
 * Returns the channels it created and anything it could not do.
 */
export async function setModule(communityId: string, key: string, enabled: boolean, choices?: Record<string, Choice>): Promise<{ made: string[]; errors: string[]; used: string[] }> {
  if (!MODULE_KEYS.includes(key)) throw new Error('Unknown feature.');
  const out = { made: [] as string[], errors: [] as string[], used: [] as string[] };

  // Channels first, so a feature never switches on pointing at nothing (and the welcome switch cannot create its own).
  if (enabled && PLAN_FEATURES.includes(key)) {
    const r = await applyFeature(communityId, key, choices).catch((e: any) => ({ made: [] as string[], errors: [String(e?.message || e)], used: [] as string[] }));
    out.made = r.made; out.errors = r.errors; out.used = r.used;
  }

  const t: any = await getToolkit(communityId);
  const f: any = await getFeatures(communityId, true);
  if (key === 'recruitment') await saveToolkit(communityId, { recruitment: { ...t.recruitment, applyEnabled: enabled } });
  else if (key === 'welcome') await welcomeOnboardingService.updateWelcomeConfig(communityId, { enableServerWelcome: enabled } as any);
  else if (key === 'logs') await saveFeatures(communityId, { logs: { ...f.logs, enabled } });
  else if (key === 'scamShield') await saveToolkit(communityId, { automod: { ...t.automod, scam: { ...t.automod.scam, enabled } } } as any);
  else if (key === 'roster') await saveToolkit(communityId, { roster: { slots: [], ranks: [], ...(t.roster || {}), enabled } } as any);
  else if (key === 'languages') await saveToolkit(communityId, { languages: { ...(t.languages || {}), enabled } } as any);
  else if (key === 'journey') await saveToolkit(communityId, { journey: { ...(t.journey || {}), enabled } } as any);
  else if (key === 'reputation') await saveToolkit(communityId, { reputation: { ...(t.reputation || {}), enabled } } as any);
  else if (key === 'embedKit') await saveToolkit(communityId, { embedKit: { stickies: [], autoPublish: { enabled: false, channelIds: [] }, ...(t.embedKit || {}), enabled } } as any);
  else if (key === 'serverKit') await saveToolkit(communityId, { serverKit: { ...(t.serverKit || {}), enabled, autoBackup: enabled ? (t.serverKit?.autoBackup ?? true) : false } } as any);
  else if (key === 'altGuard') await saveToolkit(communityId, { automod: { ...t.automod, alts: { ...t.automod.alts, enabled } } } as any);
  else if (key === 'antiNuke') await saveToolkit(communityId, { automod: { ...t.automod, antiNuke: { ...t.automod.antiNuke, enabled } } } as any);
  else if (key === 'modmail') await saveToolkit(communityId, { tickets: { ...t.tickets, ...(enabled ? { enabled: true } : {}), modmail: enabled } } as any);
  else if (key === 'automod') await saveToolkit(communityId, { automod: { ...t.automod, enabled } } as any);
  else if (key === 'suggestions') await saveToolkit(communityId, { suggestions: { ...t.suggestions, enabled } } as any);
  else if (['roleRules', 'reviewRooms', 'tickets', 'warnings'].includes(key)) await saveToolkit(communityId, { [key]: { ...t[key], enabled } } as any);
  else await saveFeatures(communityId, { [key]: { ...f[key], enabled } } as any);
  return out;
}
