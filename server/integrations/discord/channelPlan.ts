/**
 * Channel plan: what channels a feature needs, which ones already exist in the server (similar names count),
 * and how to create a missing one with the right permissions.
 *
 * Used when a feature is switched on:
 *  - the dashboard asks planFeature() and shows a small question ("use #suggestions or create a new one?");
 *  - the answer goes to applyFeature(), which saves the chosen channel or creates the new one;
 *  - with no answer (the question is switched off in Settings) applyFeature() decides: reuse the best match, else create.
 * Existing channels are never changed. A feature's switch is never turned off or deleted here.
 */
import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
import { getToolkit, saveToolkit, guildFor } from '../../services/toolkit/toolkitConfig.js';
import { getFeatures, saveFeatures } from '../../services/features/featuresConfig.js';
import { welcomeOnboardingService } from '../../services/welcomeOnboarding.service.js';
import { postIntro } from '../../services/serverWorkspace.service.js';
import { uniqueName } from './channelEmoji.js';
import { BOT_PERMS, PATTERNS, applyChannel, category, create, isPrivate, live, words, type Created } from './setupProvision.js';

export type Preset = 'staff' | 'public-read' | 'category' | 'apply';
export type Choice = { mode: 'use'; channelId: string } | { mode: 'create' } | { mode: 'skip' };

interface Need {
  id: string;
  label: string;
  why: string;
  preset: Preset;
  pattern: keyof typeof PATTERNS;
  /** Suggested name for a new channel. */
  name: string;
  topic?: string;
  intro?: string;
  /** Not needed for the feature to work: the question offers "leave it as it is". */
  optional?: boolean;
  /** Optional and left alone unless the user asks for it (the feature works fine without it). */
  lazy?: boolean;
  get: (c: { t: any; f: any; w: any }) => string | undefined;
  set: (communityId: string, id: string, name: string) => Promise<void>;
}

const tk = async (communityId: string, key: string, patch: any): Promise<void> => { const t: any = await getToolkit(communityId); await saveToolkit(communityId, { [key]: { ...t[key], ...patch } } as any); };
const ft = async (communityId: string, key: string, patch: any): Promise<void> => { const f: any = await getFeatures(communityId, true); await saveFeatures(communityId, { [key]: { ...f[key], ...patch } } as any); };

const NEEDS: Record<string, Need[]> = {
  recruitment: [
    { id: 'review', label: 'Applications channel', why: 'New applications arrive here with Approve and Reject buttons.', preset: 'staff', pattern: 'review', name: '📥・applications', topic: 'New applications with Approve / Reject. Staff only.', intro: 'applications', get: ({ t }) => t.recruitment.reviewChannelId, set: (c, id) => tk(c, 'recruitment', { reviewChannelId: id }) },
    { id: 'recruitLog', label: 'Recruitment log', why: 'Every application, decision and recruiter credit is written here.', preset: 'staff', pattern: 'recruitmentLog', name: '📋・recruitment-log', topic: 'Every application, screening result, decision and recruiter credit.', intro: 'recruitmentLog', get: ({ t }) => t.recruitment.logChannelId, set: (c, id) => tk(c, 'recruitment', { logChannelId: id }) },
    { id: 'apply', label: 'Apply to join channel', why: 'Where new people press Apply. Only people waiting for approval can see it.', preset: 'apply', pattern: 'apply', name: '📝・apply-to-join', get: ({ t }) => t.recruitment.panelChannelId, set: (c, id) => tk(c, 'recruitment', { panelChannelId: id, panelMessageId: undefined, panelPostedAt: undefined }) },
  ],
  welcome: [
    { id: 'welcome', label: 'Welcome channel', why: 'New members are greeted here.', preset: 'public-read', pattern: 'welcome', name: '👋・welcome', topic: 'Welcome to the server!', get: ({ w }) => w.welcomeChannelId, set: async (c, id, name) => { await welcomeOnboardingService.updateWelcomeConfig(c, { welcomeChannelId: id, welcomeChannelNameSnapshot: name } as any); } },
  ],
  logs: [
    { id: 'logs', label: 'Server log channel', why: 'Joins, leaves, edits, deletions and role changes are recorded here. It should be private.', preset: 'staff', pattern: 'serverLog', name: '📋・community-manager-log', topic: 'Community Manager log: joins, leaves, edits, deletions, role changes and warnings.', intro: 'serverLog', get: ({ f }) => f.logs.channelId, set: (c, id) => ft(c, 'logs', { channelId: id }) },
  ],
  suggestions: [
    { id: 'suggestions', label: 'Suggestions channel', why: 'Members’ ideas from /suggest and /feedback are posted here for voting.', preset: 'public-read', pattern: 'suggestions', name: '💡・suggestions', topic: 'Ideas and feedback from members. Use /suggest or /feedback.', get: ({ t }) => t.suggestions?.channelId, set: (c, id) => tk(c, 'suggestions', { channelId: id }) },
  ],
  tickets: [
    { id: 'category', label: 'Tickets category', why: 'Each new ticket opens as a private channel inside this category.', preset: 'category', pattern: 'ticketCategory', name: '🎫 TICKETS', optional: true, lazy: true, get: ({ t }) => t.tickets.categoryId, set: (c, id) => tk(c, 'tickets', { categoryId: id }) },
    { id: 'log', label: 'Ticket log', why: 'Closed tickets and transcripts are saved here for staff.', preset: 'staff', pattern: 'ticketLog', name: '🧾・ticket-log', topic: 'Closed tickets and transcripts. Staff only.', optional: true, get: ({ t }) => t.tickets.logChannelId, set: (c, id) => tk(c, 'tickets', { logChannelId: id }) },
  ],
  reviewRooms: [
    { id: 'category', label: 'Review rooms category', why: 'Each application gets a private review room inside this category.', preset: 'category', pattern: 'reviewCategory', name: '🗂️ APPLICATION REVIEWS', get: ({ t }) => t.reviewRooms.categoryId, set: (c, id) => tk(c, 'reviewRooms', { categoryId: id }) },
  ],
  automod: [
    { id: 'alerts', label: 'Auto-moderation alerts', why: 'Every message the bot catches is reported here. Left empty, alerts go to the server log.', preset: 'staff', pattern: 'modAlert', name: '🛡️・automod-alerts', topic: 'Messages caught by auto-moderation. Staff only.', optional: true, get: ({ t }) => t.automod?.logChannelId, set: (c, id) => tk(c, 'automod', { logChannelId: id }) },
  ],
  levels: [
    { id: 'levelUp', label: 'Level-up announcements', why: 'Level-ups can be announced in their own channel. Left as it is, they appear in the channel where the member chatted.', preset: 'public-read', pattern: 'levelUp', name: '🆙・level-ups', topic: 'Level-up announcements.', optional: true, lazy: true, get: ({ f }) => (f.levels.announce === 'CHANNEL' ? f.levels.channelId : undefined), set: (c, id) => ft(c, 'levels', { announce: 'CHANNEL', channelId: id }) },
  ],
  starboard: [
    { id: 'starboard', label: 'Starboard channel', why: 'Popular messages are shown here.', preset: 'public-read', pattern: 'starboard', name: '⭐・starboard', topic: 'The best messages in the server.', get: ({ f }) => f.starboard.channelId, set: (c, id) => ft(c, 'starboard', { channelId: id }) },
  ],
  birthdays: [
    { id: 'birthdays', label: 'Birthday channel', why: 'Birthday messages are posted here.', preset: 'public-read', pattern: 'birthday', name: '🎂・birthdays', topic: 'Birthday wishes.', get: ({ f }) => f.birthdays.channelId, set: (c, id) => ft(c, 'birthdays', { channelId: id }) },
  ],
};

export const PLAN_FEATURES = Object.keys(NEEDS);

const PERMISSION_NOTES: Record<Preset, string[]> = {
  staff: ['Hidden from @everyone', 'Visible to the bot, your reviewer roles and roles with Manage Server', 'Placed inside the private 💠 COMMUNITY MANAGER category'],
  'public-read': ['@everyone can read it, only the bot can post', 'The bot can send messages, embeds and use threads', 'Placed inside the 💠 COMMUNITY MANAGER category'],
  category: ['Hidden from @everyone', 'The bot can create and manage the channels inside it', 'Each channel opened inside gets its own staff and member access'],
  apply: ['Only the Applicant role can see it (read only)', 'Approved members cannot see it', 'The bot can post the Apply button'],
};

const kindOf = (n: Need) => (n.preset === 'category' ? 'category' : 'text');

interface Candidate { id: string; name: string; isPublic: boolean; best: boolean }

function candidates(guild: any, n: Need, exclude: string[]): Candidate[] {
  const pats = PATTERNS[n.pattern];
  const type = kindOf(n);
  const pool = Array.from(guild.channels.cache.values()).filter((c: any) => (type === 'category' ? c.type === ChannelType.GuildCategory : (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)) && !exclude.includes(c.id)) as any[];
  const hits: { c: any; i: number }[] = [];
  for (const c of pool) { const w = words(c.name); const i = pats.findIndex((re) => re.test(w)); if (i >= 0) hits.push({ c, i }); }
  // Staff-only needs prefer channels that are already private; a public look-alike is still listed, but with a warning.
  const mustBePrivate = n.preset === 'staff' || n.preset === 'apply' || n.preset === 'category';
  hits.sort((a, b) => (mustBePrivate ? Number(!isPrivate(guild, a.c)) - Number(!isPrivate(guild, b.c)) : 0) || a.i - b.i || (a.c.rawPosition ?? 0) - (b.c.rawPosition ?? 0));
  return hits.slice(0, 5).map(({ c }, idx) => ({ id: c.id, name: c.name, isPublic: !isPrivate(guild, c), best: idx === 0 && !(mustBePrivate && !isPrivate(guild, c)) }));
}

export async function wantsChannelQuestion(communityId: string): Promise<boolean> {
  const t: any = await getToolkit(communityId);
  return t.setupPrefs?.askChannels !== false;
}

export async function setChannelQuestion(communityId: string, ask: boolean) {
  await saveToolkit(communityId, { setupPrefs: { askChannels: Boolean(ask) } } as any);
}

export interface PlanNeed {
  id: string; label: string; why: string; preset: Preset; optional: boolean; lazy: boolean; kind: 'text' | 'category';
  current: { id: string; name: string } | null;
  candidates: Candidate[];
  suggestion: { name: string; permissions: string[] };
}
export interface Plan { feature: string; ask: boolean; connected: boolean; canCreate: boolean; missing: string[]; needs: PlanNeed[]; allReady: boolean }

export async function planFeature(communityId: string, key: string): Promise<Plan> {
  const defs = NEEDS[key] || [];
  const ask = await wantsChannelQuestion(communityId);
  const guild: any = defs.length ? await guildFor(communityId).catch(() => null) : null;
  if (!guild) return { feature: key, ask, connected: Boolean(guild) || !defs.length, canCreate: false, missing: [], needs: [], allReady: !defs.length };
  const [t, f, w] = await Promise.all([getToolkit(communityId), getFeatures(communityId, true), welcomeOnboardingService.getWelcomeConfig(communityId)]);
  const me = guild.members.me;
  const missing: string[] = [];
  if (!me?.permissions.has(P.ManageChannels)) missing.push('Manage Channels');
  if (key === 'recruitment' && !me?.permissions.has(P.ManageRoles)) missing.push('Manage Roles');
  const used = defs.map((d) => d.get({ t, f, w })).filter(Boolean) as string[];
  const needs: PlanNeed[] = defs.map((d) => {
    const curId = d.get({ t, f, w });
    const cur = curId && live(guild, curId) ? guild.channels.cache.get(curId) : null;
    return {
      id: d.id, label: d.label, why: d.why, preset: d.preset, optional: Boolean(d.optional), lazy: Boolean(d.lazy), kind: kindOf(d),
      current: cur ? { id: cur.id, name: cur.name } : null,
      candidates: cur ? [] : candidates(guild, d, used),
      suggestion: { name: d.name, permissions: PERMISSION_NOTES[d.preset] },
    };
  });
  return { feature: key, ask, connected: true, canCreate: missing.length === 0, missing, needs, allReady: needs.every((n) => n.current || n.lazy) };
}

async function createFor(guild: any, communityId: string, n: Need, made: Created): Promise<any> {
  const name = uniqueName(guild, n.name);
  if (n.preset === 'apply') {
    await create.staff(guild, communityId, made); await create.roles(guild, communityId, made);
    const gate: any = await (await import('../../services/recruitment/secureGate.service.js')).getGate(communityId);
    return applyChannel(guild, gate.applicantRoleId, gate.memberRoleId, made, true);
  }
  if (n.preset === 'category') {
    const c = await guild.channels.create({
      name, type: ChannelType.GuildCategory, reason: `Community Manager: ${n.label}`,
      permissionOverwrites: [{ id: guild.roles.everyone.id, deny: [P.ViewChannel] }, { id: guild.members.me.id, allow: [...BOT_PERMS, P.ManageChannels] }],
    });
    made.push(`📁 ${c.name} (private category)`);
    return c;
  }
  const cat = await category(guild, communityId, made);
  if (n.preset === 'staff') {
    const c = await guild.channels.create({ name, type: ChannelType.GuildText, parent: cat.id, topic: n.topic, reason: `Community Manager: ${n.label}` });
    made.push(`<#${c.id}> (staff only)`);
    if (n.intro) await postIntro(c, n.intro);
    return c;
  }
  const c = await guild.channels.create({
    name, type: ChannelType.GuildText, parent: cat.id, topic: n.topic, reason: `Community Manager: ${n.label}`,
    permissionOverwrites: [
      { id: guild.members.me.id, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageThreads, P.SendMessagesInThreads, P.AttachFiles] },
      { id: guild.roles.everyone.id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages] },
    ],
  });
  made.push(`<#${c.id}> (everyone can read)`);
  return c;
}

/**
 * Saves the channels for a feature. `choices` come from the question; without them each missing channel is matched
 * to the best existing one, and only created when nothing similar exists.
 */
export async function applyFeature(communityId: string, key: string, choices?: Record<string, Choice>): Promise<{ made: Created; errors: string[]; used: string[] }> {
  const made: Created = []; const errors: string[] = []; const used: string[] = [];
  const defs = NEEDS[key];
  if (!defs) return { made, errors, used };
  const guild: any = await guildFor(communityId).catch(() => null);
  if (!guild) return { made, errors: ['The bot is not connected to this server right now.'], used };
  const [t, f, w] = await Promise.all([getToolkit(communityId), getFeatures(communityId, true), welcomeOnboardingService.getWelcomeConfig(communityId)]);
  const taken = defs.map((d) => d.get({ t, f, w })).filter(Boolean) as string[];
  const canCreate = guild.members.me?.permissions.has(P.ManageChannels) && (key !== 'recruitment' || guild.members.me?.permissions.has(P.ManageRoles));
  for (const d of defs) {
    const cur = d.get({ t, f, w });
    if (cur && live(guild, cur) && !choices?.[d.id]) continue; // already set and working
    let choice: Choice | undefined = choices?.[d.id];
    try {
      if (!choice) {
        const best = candidates(guild, d, taken).find((c) => !(d.preset !== 'public-read' && c.isPublic));
        choice = best ? { mode: 'use', channelId: best.id } : d.lazy ? { mode: 'skip' } : { mode: 'create' };
      }
      if (choice.mode === 'skip') continue;
      if (choice.mode === 'use') {
        const ch = guild.channels.cache.get(choice.channelId);
        if (!ch) throw new Error('That channel no longer exists.');
        if (kindOf(d) === 'text' && ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement) throw new Error('Pick a text channel.');
        if (kindOf(d) === 'category' && ch.type !== ChannelType.GuildCategory) throw new Error('Pick a category.');
        if (d.preset === 'staff' && !isPrivate(guild, ch)) throw new Error(`#${ch.name} is visible to everyone. Pick a private channel or create a new one for ${d.label.toLowerCase()}.`);
        await d.set(communityId, ch.id, ch.name);
        taken.push(ch.id); used.push(`<#${ch.id}>`);
        continue;
      }
      if (!canCreate) throw new Error(`The Community Manager role needs ${key === 'recruitment' ? 'Manage Channels and Manage Roles' : 'Manage Channels'} (or Administrator) to create ${d.label.toLowerCase()}. Give it that in Server Settings → Roles, then try again.`);
      const ch = await createFor(guild, communityId, d, made);
      await d.set(communityId, ch.id, ch.name);
      taken.push(ch.id);
    } catch (e: any) { errors.push(`${d.label}: ${e?.message || e}`); }
  }
  if (key === 'recruitment') { try { await create.staff(guild, communityId, made); await create.roles(guild, communityId, made); } catch (e: any) { errors.push(`roles: ${e?.message || e}`); } }
  return { made, errors, used };
}
