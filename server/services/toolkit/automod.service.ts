/**
 * Auto-moderation and raid protection.
 * Message filters (invites, links, caps, mentions, spam, repeats, emoji, bad words) with a plain action each:
 * delete, delete + warn (uses the Warning system points), or delete + timeout. Everyone is checked except the channels and roles the owner excludes.
 * Raid protection watches joins: too many at once raises an alert, removes the newcomers or locks the server.
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';
import { getToolkit, guildFor, AutoModFilter } from './toolkitConfig.js';
import { warningPolicy } from './warningPolicy.service.js';
import { activity } from '../activityLog.service.js';
import { serverLogs } from '../features/community.service.js';

interface LockDoc { id: string; communityId: string; guildId: string; until?: string; saved: Record<string, 'allow' | 'deny' | 'neutral'>; by: string; at: string }
export const lockdownRepository = new FirestoreRepository<LockDoc>('serverLockdowns');
interface TempBan { id: string; communityId: string; guildId: string; userId: string; unbanAt: string }
export const tempBanRepository = new FirestoreRepository<TempBan>('serverTempBans');

const rate = new Map<string, number[]>();
const lastText = new Map<string, { t: string; at: number }>();
const joins = new Map<string, { id: string; at: number }[]>();
const raidCooldown = new Map<string, number>();

const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg|invite\.gg)\/[\w-]+/i;
const URL_RE = /\bhttps?:\/\/[^\s<>]+|\bwww\.[^\s<>]+/gi;
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hostOf = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

export function inspect(text: string, cfg: any, key: string): { filter: string; why: string } | null {
  const f = cfg.filters;
  if (f.invites.enabled && INVITE.test(text)) return { filter: 'invites', why: 'Discord invite links are not allowed here.' };
  if (f.links.enabled) {
    const bad = (text.match(URL_RE) || []).map(hostOf).filter((h) => h && !INVITE.test(h) && !f.links.allowedDomains.some((d: string) => h === d || h.endsWith(`.${d}`)));
    if (bad.length) return { filter: 'links', why: 'Links are not allowed here.' };
  }
  if (f.mentions.enabled && (text.match(/<@[!&]?\d+>|@everyone|@here/g) || []).length > f.mentions.max) return { filter: 'mentions', why: 'Too many mentions in one message.' };
  if (f.caps.enabled) {
    const letters = text.replace(/[^\p{L}]/gu, '');
    if (letters.length >= f.caps.minLength && (letters.replace(/[^\p{Lu}]/gu, '').length / letters.length) * 100 >= f.caps.percent) return { filter: 'caps', why: 'Please don’t write in all capitals.' };
  }
  if (f.emojis.enabled && ((text.match(/<a?:\w+:\d+>/g) || []).length + (text.match(/\p{Extended_Pictographic}/gu) || []).length) > f.emojis.max) return { filter: 'emojis', why: 'Too many emoji in one message.' };
  if (f.words.enabled && f.words.list.length) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${f.words.list.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
    if (re.test(text)) return { filter: 'words', why: 'That word is not allowed here.' };
  }
  const now = Date.now();
  if (f.duplicates.enabled && text.trim()) {
    const last = lastText.get(key);
    lastText.set(key, { t: text.trim().toLowerCase(), at: now });
    if (last && last.t === text.trim().toLowerCase() && now - last.at < 30_000) return { filter: 'duplicates', why: 'Please don’t repeat the same message.' };
  }
  if (f.spam.enabled) {
    const list = (rate.get(key) || []).filter((t) => now - t < f.spam.seconds * 1000);
    list.push(now); rate.set(key, list);
    if (list.length > f.spam.messages) return { filter: 'spam', why: 'You are sending messages too fast.' };
  }
  return null;
}

/** Fills {user} {reason} {server} {points} {total} in the owner's own message. */
function fill(t: string | undefined, message: any, hit: { why: string }, r?: any): string {
  return String(t || '').trim()
    .replace(/\{user\}/gi, `<@${message.author.id}>`).replace(/\{reason\}/gi, hit.why).replace(/\{server\}/gi, message.guild?.name || 'the server')
    .replace(/\{points\}/gi, String(r?.reason?.points ?? '')).replace(/\{total\}/gi, String(r?.pointsAfter ?? '')).slice(0, 1000);
}

const LABEL: Record<string, string> = { invites: 'Invite link', links: 'Link', caps: 'Capitals', mentions: 'Mass mentions', spam: 'Fast spam', duplicates: 'Repeated message', emojis: 'Emoji spam', words: 'Blocked word' };

async function report(communityId: string, guild: any, cfg: any, title: string, text: string, fields: { name: string; value: string; inline?: boolean }[]) {
  activity.record({ communityId, source: 'BOT', actorId: 'AUTOMOD', area: 'Moderation', summary: `${title.replace(/^\S+\s/, '')}: ${text.replace(/<[@#]&?(\d+)>/g, '$1').replace(/\*\*/g, '').replace(/\n/g, ' · ')}`.slice(0, 280) });
  import('../push.service.js').then((m) => m.pushService.toStaff(communityId, 'alert', title.replace(/^\S+\s/, ''), text)).catch(() => undefined);
  const ch: any = cfg.logChannelId ? guild.channels.cache.get(cfg.logChannelId) : null;
  if (ch) await ch.send({ allowedMentions: { parse: [] }, embeds: [{ title, description: text, color: 0xff5c8a, fields, timestamp: new Date().toISOString() }] }).catch(() => undefined);
  else await serverLogs.send(communityId, guild, 'moderation', title, text, fields).catch(() => undefined);
}

export const automod = {
  /** Returns true when the message was removed. */
  async onMessage(communityId: string, message: any): Promise<boolean> {
    const cfg = (await getToolkit(communityId)).automod;
    if (cfg.scam?.enabled && message.guild && !message.author?.bot && message.member && await this.onScam(communityId, message, cfg)) return true;
    if (!cfg.enabled || !message.guild || message.author?.bot || !message.member) return false;
    if (cfg.ignoreChannelIds.includes(message.channel.id) || (message.channel.parentId && cfg.ignoreChannelIds.includes(message.channel.parentId))) return false;
    if (cfg.ignoreRoleIds.some((r: string) => message.member.roles?.cache?.has(r))) return false;

    const hit = inspect(message.content || '', cfg, `${communityId}_${message.author.id}`);
    if (!hit) return false;
    const rule = (cfg.filters as any)[hit.filter] as AutoModFilter;
    await message.delete().catch(() => undefined);
    let did = 'Message deleted';
    let r0: any = null;
    if (rule.action === 'WARN') {
      const r = await warningPolicy.warn({ communityId, discordUserId: message.author.id, reasonKey: hit.filter === 'words' ? 'language' : hit.filter === 'links' ? 'scam' : 'spam', note: `Auto-moderation: ${LABEL[hit.filter]}`, moderatorId: 'AUTOMOD', message: fill(rule.message, message, hit) }).catch(() => null);
      r0 = r;
      did = r ? `Message deleted · warned (+${r.reason.points}, now ${r.pointsAfter} points)${r.actionResult ? ` · ${r.actionResult}` : ''}` : 'Message deleted · warning failed';
    } else if (rule.action === 'TIMEOUT') {
      const ok = await message.member.timeout(rule.timeoutMinutes * 60_000, `Auto-moderation: ${LABEL[hit.filter]}`).then(() => true).catch(() => false);
      did = ok ? `Message deleted · timed out for ${rule.timeoutMinutes} min` : 'Message deleted · could not time out (check the bot’s role is above theirs)';
    }
    if (cfg.tellMember && message.channel?.send) {
      const m = await message.channel.send({ content: rule.message?.trim() ? fill(rule.message, message, hit, r0) : `<@${message.author.id}> ${hit.why}`, allowedMentions: { users: [message.author.id] } }).catch(() => null);
      if (m) setTimeout(() => m.delete().catch(() => undefined), 8000);
    }
    await report(communityId, message.guild, cfg, `🛡️ Auto-moderation · ${LABEL[hit.filter]}`, `<@${message.author.id}> in <#${message.channel.id}>\n**${did}**`, [{ name: 'Message', value: (message.content || '—').slice(0, 900) }]);
    return true;
  },

  /** Signs that a joining account may be an alt or a fake. Never looks at message content. */
  altSigns(member: any, a: any): string[] {
    const signs: string[] = [];
    const ageDays = (Date.now() - (member.user?.createdTimestamp || 0)) / 86_400_000;
    if (ageDays < a.youngDays) signs.push(`Account is only ${ageDays < 1 ? 'a few hours' : `${Math.floor(ageDays)} day(s)`} old`);
    if (a.checkAvatar && !member.user?.avatar) signs.push('No profile picture');
    const name = String(member.user?.username || '');
    if (a.checkName && (/\d{4,}$/.test(name) || /^[a-z]{1,3}\d{3,}/i.test(name) || (name.length >= 8 && !/[aeiou]/i.test(name)))) signs.push('Name looks randomly generated');
    return signs;
  },

  async onAltGuard(communityId: string, member: any): Promise<boolean> {
    const cfg = (await getToolkit(communityId)).automod;
    const a = cfg.alts;
    if (!a?.enabled || member.user?.bot) return false;
    const signs = this.altSigns(member, a);
    if (signs.length < a.minSigns) return false;
    const guild = member.guild;
    const did = a.action === 'KICK'
      ? await member.kick(`Alt/fake-account guard: ${signs.join(', ')}`).then(() => 'Removed from the server').catch(() => 'Could not remove (check the bot’s role is above theirs)')
      : a.action === 'TIMEOUT'
        ? await member.timeout(a.timeoutHours * 3600_000, 'Alt/fake-account guard').then(() => `Timed out for ${a.timeoutHours} hour(s)`).catch(() => 'Could not time out')
        : 'Alert only';
    await report(communityId, guild, cfg, '🕵️ Suspicious new account', `<@${member.id}> · ${signs.length} warning sign(s)\n**${did}**`, [{ name: 'Signs', value: signs.map((x) => `• ${x}`).join('\n') }]);
    return a.action === 'KICK' && did.startsWith('Removed');
  },

  /** Scam and phishing links. Applies to everyone, because hijacked accounts of staff post scams too. */
  async onScam(communityId: string, message: any, cfg: any): Promise<boolean> {
    const { scamShield } = await import('./scamShield.service.js');
    const hit = await scamShield.inspect(message.content || '', cfg.scam.allowedDomains || []).catch(() => null);
    if (!hit) return false;
    await message.delete().catch(() => undefined);
    const staff = message.member.permissions?.has?.('Administrator') || message.member.permissions?.has?.('ManageMessages');
    let did = 'Message deleted';
    if (!staff && cfg.scam.action === 'TIMEOUT') did += await message.member.timeout(cfg.scam.timeoutMinutes * 60_000, 'Scam link').then(() => ` · timed out for ${cfg.scam.timeoutMinutes} min`).catch(() => ' · could not time out (check the bot’s role is above theirs)');
    else if (!staff && cfg.scam.action === 'KICK') did += await message.member.kick('Scam link').then(() => ' · removed from the server').catch(() => ' · could not remove');
    if (staff) did += ' · this is a staff account: it may be hijacked, please check with them';
    if (cfg.tellMember && message.channel?.send) {
      const m = await message.channel.send({ content: `<@${message.author.id}> that link was removed: it ${hit.why}. Never log in or scan a QR code from a link like that.`, allowedMentions: { users: [message.author.id] } }).catch(() => null);
      if (m) setTimeout(() => m.delete().catch(() => undefined), 10_000);
    }
    await report(communityId, message.guild, cfg, '🎣 Scam link removed', `<@${message.author.id}> in <#${message.channel.id}>\n**${did}**`, [{ name: 'Link', value: `\`${hit.host.replace(/\./g, '[.]')}\` ${hit.why}` }]);
    return true;
  },

  async onJoin(communityId: string, member: any) {
    const cfg = (await getToolkit(communityId)).automod;
    const raid = cfg.raid;
    if (await this.onAltGuard(communityId, member).catch(() => false)) return;
    if (!raid.enabled || member.user?.bot) return;
    const guild = member.guild;
    // Brand-new accounts
    if (raid.minAccountAgeDays > 0) {
      const ageDays = (Date.now() - (member.user?.createdTimestamp || 0)) / 86_400_000;
      if (ageDays < raid.minAccountAgeDays) {
        const did = raid.youngAction === 'KICK'
          ? await member.kick(`Auto-moderation: account younger than ${raid.minAccountAgeDays} day(s)`).then(() => 'Removed from the server').catch(() => 'Could not remove')
          : await member.timeout(24 * 3600_000, 'Auto-moderation: new account').then(() => 'Timed out for 1 day').catch(() => 'Could not time out');
        await report(communityId, guild, cfg, '🛡️ New account blocked', `<@${member.id}> · account is ${Math.floor(ageDays)} day(s) old (minimum ${raid.minAccountAgeDays}).\n**${did}**`, []);
        return;
      }
    }
    // Join flood
    const now = Date.now();
    const list = (joins.get(communityId) || []).filter((j) => now - j.at < raid.seconds * 1000);
    list.push({ id: member.id, at: now }); joins.set(communityId, list);
    if (list.length < raid.joins || now - (raidCooldown.get(communityId) || 0) < Math.max(raid.lockMinutes, 5) * 60_000) return;
    raidCooldown.set(communityId, now);
    let did = 'Alert only';
    if (raid.action === 'KICK_NEW') {
      let n = 0;
      for (const j of list) { const m = guild.members.cache.get(j.id); if (m && !m.permissions?.has?.('ManageMessages') && await m.kick('Auto-moderation: raid protection').then(() => true).catch(() => false)) n++; }
      did = `Removed ${n} new member(s)`;
    } else if (raid.action === 'LOCKDOWN') {
      const r = await this.lock(communityId, guild, 'AUTOMOD', raid.lockMinutes, 'Raid protection');
      did = `Server locked for ${raid.lockMinutes} min (${r} channels). Staff can use /unlock`;
    }
    await report(communityId, guild, cfg, '🚨 Possible raid', `**${list.length} members** joined within ${raid.seconds} seconds.\n**${did}**`, [{ name: 'Joined', value: list.map((j) => `<@${j.id}>`).join(' ').slice(0, 900) }]);
  },

  /** Stops @everyone from sending messages in the text channels (remembers what each channel had, to restore it exactly). */
  async lock(communityId: string, guild: any, by: string, minutes = 0, reason = 'Lockdown', onlyChannelId?: string): Promise<number> {
    const everyone = guild.roles.everyone;
    const saved: LockDoc['saved'] = ((await lockdownRepository.getById(communityId).catch(() => null))?.saved) || {};
    let n = 0;
    for (const ch of guild.channels.cache.values()) {
      if (![0, 5].includes(ch.type) || (onlyChannelId && ch.id !== onlyChannelId)) continue;
      const cur = ch.permissionOverwrites?.cache?.get(everyone.id);
      if (!(ch.id in saved)) saved[ch.id] = cur?.allow?.has?.('SendMessages') ? 'allow' : cur?.deny?.has?.('SendMessages') ? 'deny' : 'neutral';
      if (await ch.permissionOverwrites.edit(everyone, { SendMessages: false }, { reason }).then(() => true).catch(() => false)) n++;
    }
    const doc: LockDoc = { id: communityId, communityId, guildId: guild.id, until: minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : undefined, saved, by, at: new Date().toISOString() };
    if (await lockdownRepository.getById(communityId).catch(() => null)) await lockdownRepository.update(communityId, doc as any); else await lockdownRepository.create(communityId, doc);
    return n;
  },

  async unlock(communityId: string, guild: any, reason = 'Unlock'): Promise<number> {
    const doc = await lockdownRepository.getById(communityId).catch(() => null);
    if (!doc) return 0;
    const everyone = guild.roles.everyone;
    let n = 0;
    for (const [id, was] of Object.entries(doc.saved || {})) {
      const ch: any = guild.channels.cache.get(id);
      if (!ch) continue;
      const v = was === 'allow' ? true : was === 'deny' ? false : null;
      if (await ch.permissionOverwrites.edit(everyone, { SendMessages: v }, { reason }).then(() => true).catch(() => false)) n++;
    }
    await lockdownRepository.delete(communityId).catch(() => undefined);
    return n;
  },

  /** Run every few minutes: ends timed lockdowns and timed bans. */
  async sweep() {
    const now = Date.now();
    for (const l of await lockdownRepository.list({ limit: 500 } as any).catch(() => [] as LockDoc[])) {
      if (!l.until || Date.parse(l.until) > now) continue;
      const guild = await guildFor(l.communityId).catch(() => null);
      if (guild) await this.unlock(l.communityId, guild, 'Lockdown time ended').catch((e: any) => logger.warn(`[AutoMod] unlock: ${e?.message}`));
    }
    for (const b of await tempBanRepository.list({ limit: 1000 } as any).catch(() => [] as TempBan[])) {
      if (Date.parse(b.unbanAt) > now) continue;
      const guild = await guildFor(b.communityId).catch(() => null);
      if (guild) await guild.members.unban(b.userId, 'Timed ban ended').catch(() => undefined);
      await tempBanRepository.delete(b.id).catch(() => undefined);
    }
  },
};
