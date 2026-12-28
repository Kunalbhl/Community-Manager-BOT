/**
 * Per-server settings for the toolkit modules: tickets, warning rules, recruitment role rules
 * and application review rooms. One document per community, created with sensible defaults.
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { communitiesRepository } from '../../repositories/index.js';
import { discordService } from '../../integrations/discord/discord.service.js';

export interface TicketType {
  key: string; label: string; emoji: string; description: string; staffRoleIds: string[];
  /** Button colour when the panel uses buttons. */
  buttonStyle?: 'PRIMARY' | 'SECONDARY' | 'SUCCESS' | 'DANGER';
  /** Extra people and roles pinged when this type is opened. */
  pingRoleIds?: string[]; pingUserIds?: string[];
  /** First message inside the ticket. Variables: {member} {type} {number} {subject} {server}. */
  welcomeTitle?: string; welcomeMessage?: string;
}
export interface TicketEmbed {
  title: string; description: string; color: string; url?: string;
  authorName?: string; authorIcon?: string; thumbnail?: string; image?: string;
  footerText?: string; footerIcon?: string; timestamp?: boolean;
  /** Add the list of ticket types under the description. */
  listTypes: boolean;
}
export interface TicketPanel {
  style: 'DROPDOWN' | 'BUTTONS';
  placeholder: string;
  /** Text above the embed; mentions here notify people when the panel is posted. */
  content: string;
  embed: TicketEmbed;
  /** Ping the staff roles when a ticket opens. */
  pingStaff: boolean;
  channelId?: string; messageId?: string;
}
export interface WarningReason { key: string; label: string; points: number }
export type PunishAction = 'TIMEOUT' | 'KICK' | 'BAN';
export interface WarningThreshold { points: number; action: PunishAction; durationMinutes?: number }
/** One test inside a role rule. `not` flips the result ("is not"). */
export type RuleCondition = { not?: boolean } & (
  | { type: 'ALWAYS' }
  | { type: 'ANSWER_CONTAINS'; question: string; value: string }
  | { type: 'ANSWER_EQUALS'; question: string; value: string }
  | { type: 'RECRUITER_CODE'; code: string }
  | { type: 'ANY_RECRUITER_CODE' }
  | { type: 'CODE_PREFIX'; prefix: string }
  | { type: 'SOURCE'; source: string }
  | { type: 'SCORE_AT_LEAST'; percent: number }
  | { type: 'ACCOUNT_AGE_DAYS'; days: number }
  | { type: 'HAS_ROLE'; roleId: string }
  | { type: 'RULE_MATCHED'; ruleId: string }
);
export interface RoleRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Old single condition, still read for rules saved before conditions[] existed. */
  condition?: RuleCondition;
  /** All of them (match ALL) or at least one (match ANY) must be true. */
  conditions?: RuleCondition[];
  match?: 'ALL' | 'ANY';
  /** When this rule matches, the rules below it are ignored. */
  stopAfter?: boolean;
  /** NEW = only when someone is approved (default). ALL = also applies to people already in the server. */
  scope?: 'NEW' | 'ALL';
  addRoleIds: string[];
  removeRoleIds: string[];
}
export const DEFAULT_TICKET_PANEL: TicketPanel = {
  style: 'DROPDOWN', placeholder: 'Choose what you need help with', content: '', pingStaff: true,
  embed: { title: '🎫 Need help? Open a ticket', description: 'Pick a type below and a private channel opens for you and our staff.', color: '#7c8cff', listTypes: true, timestamp: false },
};
export type AutoModAction = 'DELETE' | 'WARN' | 'TIMEOUT';
export interface AutoModFilter { enabled: boolean; action: AutoModAction; timeoutMinutes: number; message?: string }
export interface AutoModConfig {
  enabled: boolean;
  /** Where each catch is reported. Empty = the Server logs channel (if on). */
  logChannelId?: string;
  ignoreChannelIds: string[];
  ignoreRoleIds: string[];
  /** Post a short notice in the channel (disappears after a few seconds) telling the member why. */
  tellMember: boolean;
  filters: {
    invites: AutoModFilter;
    links: AutoModFilter & { allowedDomains: string[] };
    caps: AutoModFilter & { minLength: number; percent: number };
    mentions: AutoModFilter & { max: number };
    spam: AutoModFilter & { messages: number; seconds: number };
    duplicates: AutoModFilter & { count?: number; seconds?: number };
    emojis: AutoModFilter & { max: number };
    words: AutoModFilter & { list: string[] };
  };
  raid: {
    enabled: boolean;
    /** This many joins within `seconds` counts as a raid. */
    joins: number; seconds: number;
    action: 'ALERT' | 'KICK_NEW' | 'LOCKDOWN';
    lockMinutes: number;
    /** Accounts younger than this many days get `youngAction` when they join (0 = off). */
    minAccountAgeDays: number;
    youngAction: 'KICK' | 'TIMEOUT';
  };
  /** Scam and phishing link shield. */
  scam: { enabled: boolean; action: 'DELETE' | 'TIMEOUT' | 'KICK'; timeoutMinutes: number; allowedDomains: string[] };
  /** Protects against a compromised or rogue admin. */
  antiNuke: {
    enabled: boolean;
    channels: boolean; roles: boolean; bans: boolean; kicks: boolean; webhooks: boolean; escalations: boolean;
    /** This many of the same kind by one person within `seconds` counts as an attack. */
    limit: number; seconds: number;
    action: 'ALERT' | 'STRIP' | 'BAN';
    trustedUserIds: string[];
  };
  /** Alt and fake-account guard: scores every new member and acts on the suspicious ones. */
  alts: {
    enabled: boolean;
    /** Accounts younger than this count as a warning sign. */
    youngDays: number;
    /** Members with no profile picture, or a random-looking name, count as warning signs too. */
    checkAvatar: boolean;
    checkName: boolean;
    /** Act when this many warning signs are found (1 = very strict, 3 = only the most obvious). */
    minSigns: number;
    action: 'ALERT' | 'TIMEOUT' | 'KICK';
    timeoutHours: number;
  };
}
export const DEFAULT_AUTOMOD: AutoModConfig = {
  enabled: false, ignoreChannelIds: [], ignoreRoleIds: [], tellMember: true,
  filters: {
    invites: { enabled: true, action: 'DELETE', timeoutMinutes: 10 },
    links: { enabled: false, action: 'DELETE', timeoutMinutes: 10, allowedDomains: [] },
    caps: { enabled: false, action: 'DELETE', timeoutMinutes: 10, minLength: 12, percent: 70 },
    mentions: { enabled: true, action: 'DELETE', timeoutMinutes: 10, max: 5 },
    spam: { enabled: true, action: 'DELETE', timeoutMinutes: 10, messages: 6, seconds: 8 },
    duplicates: { enabled: false, action: 'DELETE', timeoutMinutes: 10, count: 2, seconds: 30 },
    emojis: { enabled: false, action: 'DELETE', timeoutMinutes: 10, max: 10 },
    words: { enabled: false, action: 'DELETE', timeoutMinutes: 10, list: [] },
  },
  raid: { enabled: false, joins: 8, seconds: 10, action: 'ALERT', lockMinutes: 15, minAccountAgeDays: 0, youngAction: 'KICK' },
  scam: { enabled: false, action: 'TIMEOUT', timeoutMinutes: 60, allowedDomains: [] },
  antiNuke: { enabled: false, channels: true, roles: true, bans: true, kicks: true, webhooks: true, escalations: true, limit: 3, seconds: 20, action: 'STRIP', trustedUserIds: [] },
  alts: { enabled: false, youngDays: 7, checkAvatar: true, checkName: true, minSigns: 2, action: 'ALERT', timeoutHours: 24 },
};
export interface SuggestionsConfig {
  enabled: boolean;
  /** Where every suggestion and piece of feedback is posted (one message each). */
  channelId?: string;
  /** Members can post without their name showing (staff still see who in the dashboard). */
  allowAnonymous: boolean;
  /** Members vote with 👍 / 👎 on suggestions. */
  voting: boolean;
  /** Who can change the status. Empty = people with Manage Server. */
  staffRoleIds: string[];
  /** A member can send one every N minutes. */
  cooldownMinutes: number;
  /** DM the author when staff change the status. */
  dmAuthor: boolean;
}
export interface ReviewTier { name: string; roleIds: string[] }

export interface ToolkitConfig {
  id: string;
  communityId: string;
  tickets: { enabled: boolean; /** Members can write to the bot in a DM and staff answer from a ticket channel. */ modmail?: boolean; categoryId?: string; logChannelId?: string; staffRoleIds: string[]; types: TicketType[]; counter: number; panelPostedAt?: string; panel?: TicketPanel };
  warnings: { enabled: boolean; expiryDays: number; dmMember: boolean; reasons: WarningReason[]; thresholds: WarningThreshold[] };
  roleRules: { enabled: boolean; rules: RoleRule[] };
  reviewRooms: { enabled: boolean; categoryId?: string; applicantCanSee: boolean; tiers: ReviewTier[]; deleteAfterHours: number; specialMemberIds?: string[] };
  recruitment: RecruitmentDiscordConfig;
  automod: AutoModConfig;
  suggestions: SuggestionsConfig;
  /** 2 = features start switched off. Older saved configs (no value) keep the settings they were working with. */
  defaultsVersion?: number;
  updatedAt: string;
}

/** How recruitment runs inside Discord: where people apply, where staff review, and the messages sent. */
export interface RecruitmentDiscordConfig {
  applyEnabled: boolean;
  askRecruiterCode: boolean;
  /** When asking for a code, applicants must enter one. */
  codeRequired?: boolean;
  reviewChannelId?: string;
  logChannelId?: string;
  notifyRecruiter: boolean;
  sheetWebhookUrl?: string;
  sheetToken?: string;
  /** Link to open the Google Sheet (shown only to sheetRoleIds via /sheet). */
  sheetViewUrl?: string;
  sheetRoleIds?: string[];
  sheetLastSync?: { at: string; ok: boolean; error?: string };
  panelPostedAt?: string;
  pingRoleIds: string[];
  reviewerRoleIds: string[];
  dmOnReceived: boolean;
  announceChannelId?: string;
  messages: { received: string; approved: string; rejected: string; announce: string; panelTitle: string; panelText: string };
  /** Rules screening inside the private application chat. */
  screening: {
    mode: 'AUTO' | 'MANUAL';
    consentText: string;
    questions: ScreeningQuizQuestion[];
    onFail: 'GUIDE_AND_CONTINUE' | 'GUIDE_AND_HOLD';
  };
  /** Interview inside the private application chat. */
  interview: { mode: 'AUTO' | 'MANUAL' };
}

export interface ScreeningQuizQuestion { id: string; question: string; options: string[]; correct: number; explain: string }

export const DEFAULT_RECRUITMENT_MESSAGES = {
  received: '📥 Hi {applicant}, we received your application to **{server}**. Our team will review it soon and you will hear from us here.',
  approved: '🎉 Congratulations {applicant}! Your application to **{server}** was approved by {reviewer}. Welcome aboard!',
  rejected: 'Hi {applicant}, thank you for applying to **{server}**. This time your application was not approved.\nReason: {reason}',
  announce: '🎉 Please welcome {mention} to the team!',
  panelTitle: '📋 Join our team',
  panelText: [
    'Want to join **{server}**? Here is how it works:',
    '',
    '**1️⃣ Press Apply** below. A short form opens; answer the questions honestly (about 5 minutes). If you have a recruiter code, enter it there.',
    '**2️⃣ Read the rules** we send you and press **I agree**. You may also get a quick rules quiz; you need to pass it to continue.',
    '**3️⃣ Wait for review.** Our team reads your application. You get a private chat with staff, and they may ask questions or invite you to a short interview.',
    '**4️⃣ Get the result by DM.** If you are approved you get your member role and can pick your game roles. If not, you get the reason.',
    '',
    '🔔 Keep your **DMs open** for this server so you don’t miss our messages.',
    '❓ Stuck or have a question? Ask a staff member.',
  ].join('\n'),
};

/** The short text used before the step-by-step version; replaced automatically when posting. */
export const OLD_PANEL_TEXT = 'Press **Apply** to fill in a short application. It only takes a few minutes, and you will get a DM when it is reviewed.';

export const toolkitRepository = new FirestoreRepository<ToolkitConfig>('serverToolkitConfigs');

export function defaultToolkit(communityId: string): ToolkitConfig {
  return {
    id: communityId,
    communityId,
    tickets: {
      enabled: false,
      staffRoleIds: [],
      counter: 0,
      types: [
        { key: 'report', label: 'Report a member', emoji: '🚩', description: 'Report rule breaking, harassment or scams', staffRoleIds: [] },
        { key: 'help', label: 'Get help', emoji: '🙋', description: 'Questions about the server or the bot', staffRoleIds: [] },
        { key: 'appeal', label: 'Appeal a punishment', emoji: '⚖️', description: 'Ask staff to review a warning, timeout or ban', staffRoleIds: [] },
        { key: 'bug', label: 'Report a bug', emoji: '🐞', description: 'Something is broken', staffRoleIds: [] },
        { key: 'business', label: 'Business or partnership', emoji: '🤝', description: 'Collaborations, sponsorships and partnerships', staffRoleIds: [] },
      ],
    },
    warnings: {
      enabled: false,
      expiryDays: 30,
      dmMember: true,
      reasons: [
        { key: 'spam', label: 'Spam or flooding', points: 1 },
        { key: 'offtopic', label: 'Off-topic or wrong channel', points: 1 },
        { key: 'language', label: 'Inappropriate language', points: 2 },
        { key: 'harassment', label: 'Harassment or bullying', points: 3 },
        { key: 'nsfw', label: 'NSFW content', points: 4 },
        { key: 'scam', label: 'Scam or malicious link', points: 5 },
      ],
      thresholds: [
        { points: 3, action: 'TIMEOUT', durationMinutes: 60 },
        { points: 5, action: 'TIMEOUT', durationMinutes: 24 * 60 },
        { points: 8, action: 'KICK' },
        { points: 10, action: 'BAN' },
      ],
    },
    roleRules: { enabled: false, rules: [] },
    reviewRooms: { enabled: false, applicantCanSee: true, tiers: [{ name: 'Recruiters', roleIds: [] }, { name: 'Senior staff', roleIds: [] }, { name: 'Leadership', roleIds: [] }], deleteAfterHours: 24 },
    recruitment: {
      applyEnabled: false, askRecruiterCode: true, notifyRecruiter: true, pingRoleIds: [], reviewerRoleIds: [], dmOnReceived: true, messages: { ...DEFAULT_RECRUITMENT_MESSAGES },
      screening: { mode: 'AUTO', onFail: 'GUIDE_AND_CONTINUE', questions: [], consentText: 'Before we continue, please read our rules and guide below carefully. Press **I have read and agree** when you are done.' },
      interview: { mode: 'MANUAL' },
    },
    automod: JSON.parse(JSON.stringify(DEFAULT_AUTOMOD)),
    suggestions: { enabled: false, allowAnonymous: true, voting: true, staffRoleIds: [], cooldownMinutes: 5, dmAuthor: true },
    defaultsVersion: 2,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * The saved settings document is kept in memory for a few seconds. Every message, join and sweep reads these settings,
 * so this removes most database reads. A save in this process clears it at once; a save from another process
 * (the website while the bot is running elsewhere) shows up within the TTL.
 */
const SAVED_TTL_MS = 10_000;
const savedCache = new Map<string, { at: number; doc: any }>();
async function savedDoc(communityId: string): Promise<any | null> {
  const hit = savedCache.get(communityId);
  if (hit && Date.now() - hit.at < SAVED_TTL_MS) return hit.doc;
  const doc = await toolkitRepository.getById(communityId).catch(() => null);
  if (savedCache.size > 2000) savedCache.clear();
  savedCache.set(communityId, { at: Date.now(), doc });
  return doc;
}
/** Read-only, no copy: for hot paths that only check one switch (do not change what it returns). */
export async function peekSaved(communityId: string): Promise<any | null> { return savedDoc(communityId); }

export async function getToolkit(communityId: string): Promise<ToolkitConfig> {
  const raw = await savedDoc(communityId);
  const saved = raw ? structuredClone(raw) : null; // callers may change what they get; never the cached copy
  const fresh = defaultToolkit(communityId);
  if (!saved) return fresh;
  // Configs saved before features started switched off keep behaving exactly as they did: the old on-by-default
  // values apply to anything they never changed, and recruitment counts as on only if it was actually set up.
  const d = (saved as any).defaultsVersion >= 2 ? fresh : legacyDefaults(fresh, saved);
  const out: any = {
    ...d,
    ...saved,
    tickets: { ...d.tickets, ...(saved.tickets || {}) },
    warnings: { ...d.warnings, ...(saved.warnings || {}) },
    roleRules: { ...d.roleRules, ...(saved.roleRules || {}) },
    suggestions: { ...d.suggestions, ...((saved as any).suggestions || {}) },
    automod: (() => { const sv: any = (saved as any).automod || {}; const f: any = {}; for (const k of Object.keys(d.automod.filters)) f[k] = { ...(d.automod.filters as any)[k], ...(sv.filters?.[k] || {}) }; return { ...d.automod, ...sv, filters: f, raid: { ...d.automod.raid, ...(sv.raid || {}) }, alts: { ...d.automod.alts, ...(sv.alts || {}) }, scam: { ...d.automod.scam, ...(sv.scam || {}) }, antiNuke: { ...d.automod.antiNuke, ...(sv.antiNuke || {}) } }; })(),
    reviewRooms: { ...d.reviewRooms, ...(saved.reviewRooms || {}) },
    recruitment: { ...d.recruitment, ...((saved as any).recruitment || {}), messages: (() => { const m = { ...d.recruitment.messages, ...((saved as any).recruitment?.messages || {}) }; if (m.panelText === OLD_PANEL_TEXT) m.panelText = d.recruitment.messages.panelText; return m; })(), screening: { ...d.recruitment.screening, ...((saved as any).recruitment?.screening || {}) }, interview: { ...d.recruitment.interview, ...((saved as any).recruitment?.interview || {}) } },
  };
  // One place for "is this account fake?": the Fake-account guard. An older "young accounts" rule inside Raid
  // protection becomes the same rule there, so nothing a server relied on stops working.
  const am: any = out.automod;
  if (am?.raid?.minAccountAgeDays > 0 && !am.alts?.enabled) {
    am.alts = { ...(am.alts || {}), enabled: true, youngDays: am.raid.minAccountAgeDays, minSigns: 1, action: am.raid.youngAction === 'TIMEOUT' ? 'TIMEOUT' : 'KICK', timeoutHours: 24, checkAvatar: false, checkName: false };
  }
  if (am?.raid) { am.raid.minAccountAgeDays = 0; }
  return out as ToolkitConfig;
}

function legacyDefaults(d: ToolkitConfig, saved: any): ToolkitConfig {
  const r = saved.recruitment || {};
  const setUp = Boolean(r.panelChannelId || r.reviewChannelId || r.panelPostedAt);
  return {
    ...d,
    tickets: { ...d.tickets, enabled: true },
    warnings: { ...d.warnings, enabled: true },
    roleRules: { ...d.roleRules, enabled: true },
    reviewRooms: { ...d.reviewRooms, enabled: true },
    recruitment: { ...d.recruitment, applyEnabled: setUp },
  };
}

/** One-time pass at startup: write the settings older servers were running with, so the new defaults never change them. */
export async function freezeLegacyToolkits(): Promise<number> {
  const all = await toolkitRepository.list({ limit: 5000 } as any).catch(() => [] as ToolkitConfig[]);
  let n = 0;
  for (const doc of all) {
    if ((doc as any).defaultsVersion >= 2) continue;
    await saveToolkit(doc.id, {}).catch(() => undefined); // saveToolkit stamps defaultsVersion 2 with the merged (legacy) values
    n++;
  }
  return n;
}

export async function saveToolkit(communityId: string, patch: Partial<ToolkitConfig>): Promise<ToolkitConfig> {
  const current = await getToolkit(communityId);
  const next: ToolkitConfig = { ...current, ...patch, id: communityId, communityId, defaultsVersion: 2, updatedAt: new Date().toISOString() };
  const exists = await toolkitRepository.getById(communityId).catch(() => null);
  if (exists) await toolkitRepository.update(communityId, next as any);
  else await toolkitRepository.create(communityId, next);
  savedCache.delete(communityId);
  return next;
}

/** communityId -> live discord.js Guild (null when the bot is not connected or not in the server). */
export async function guildFor(communityId: string): Promise<any | null> {
  const client: any = discordService.client;
  if (!client || !discordService.isConnected()) return null;
  const community: any = await communitiesRepository.getById(communityId).catch(() => null);
  const guildId = community?.guildId || communityId.replace(/^comm_/, '');
  return client.guilds.cache.get(guildId) || (await client.guilds.fetch(guildId).catch(() => null));
}

/** Which community a server belongs to. It almost never changes, and this is asked for every message, so it is remembered for 10 minutes. */
const guildCommunity = new Map<string, { id: string; at: number }>();
export async function communityForGuild(guildId: string): Promise<string> {
  const hit = guildCommunity.get(guildId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.id;
  const list = await communitiesRepository.list({ where: [{ field: 'guildId', operator: '==', value: guildId }], limit: 1 });
  const id = list[0]?.id || `comm_${guildId}`;
  guildCommunity.set(guildId, { id, at: Date.now() });
  return id;
}

export const isSnowflake = (v: unknown): v is string => typeof v === 'string' && /^\d{15,21}$/.test(v);
