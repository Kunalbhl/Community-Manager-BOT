/**
 * Suggestions and feedback: members send an idea or a note, it is posted once in a channel you choose,
 * members vote, and staff move it through New → Considering → Approved / Declined (with a reason) → Done.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';
import { getToolkit, guildFor } from './toolkitConfig.js';
import { activity } from '../activityLog.service.js';

export type SuggestionStatus = 'NEW' | 'CONSIDERING' | 'APPROVED' | 'DECLINED' | 'DONE';
export interface SuggestionDoc {
  id: string; communityId: string; number: number; kind: 'SUGGESTION' | 'FEEDBACK'; authorId: string; authorName: string; anonymous: boolean;
  text: string; status: SuggestionStatus; statusReason?: string; decidedBy?: string; channelId?: string; messageId?: string;
  votes: Record<string, 1 | -1>; createdAt: string; updatedAt: string;
}
export const suggestionsRepository = new FirestoreRepository<SuggestionDoc>('suggestions');

const STATUS: Record<SuggestionStatus, { label: string; color: number; emoji: string }> = {
  NEW: { label: 'New', color: 0x7c8cff, emoji: '🆕' }, CONSIDERING: { label: 'Being considered', color: 0xffc46b, emoji: '🤔' },
  APPROVED: { label: 'Approved', color: 0x7fe0b0, emoji: '✅' }, DECLINED: { label: 'Declined', color: 0xff5c8a, emoji: '❌' }, DONE: { label: 'Done', color: 0x3fb68b, emoji: '🎉' },
};
const last = new Map<string, number>();

export const suggestionView = (d: SuggestionDoc, voting: boolean) => {
  const st = STATUS[d.status];
  const up = Object.values(d.votes || {}).filter((v) => v === 1).length, down = Object.values(d.votes || {}).filter((v) => v === -1).length;
  const embed: any = {
    title: `${d.kind === 'FEEDBACK' ? '💬 Feedback' : '💡 Suggestion'} #${d.number}`, description: d.text.slice(0, 3900), color: st.color,
    fields: [{ name: 'From', value: d.anonymous ? 'Anonymous' : `<@${d.authorId}>`, inline: true }, { name: 'Status', value: `${st.emoji} ${st.label}`, inline: true }, ...(d.statusReason ? [{ name: d.status === 'DECLINED' ? 'Why it was declined' : 'Staff note', value: d.statusReason.slice(0, 1000) }] : [])],
    timestamp: d.createdAt,
  };
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (voting && d.kind === 'SUGGESTION' && d.status !== 'DONE' && d.status !== 'DECLINED') row.addComponents(
    new ButtonBuilder().setCustomId(`cm:sg:up:${d.id}`.slice(0, 100)).setLabel(String(up)).setEmoji('👍').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cm:sg:dn:${d.id}`.slice(0, 100)).setLabel(String(down)).setEmoji('👎').setStyle(ButtonStyle.Secondary));
  row.addComponents(new ButtonBuilder().setCustomId(`cm:sg:st:${d.id}`.slice(0, 100)).setLabel('Staff').setEmoji('🛠️').setStyle(ButtonStyle.Secondary));
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as never[] } };
};

export const suggestions = {
  async create(p: { communityId: string; guild: any; userId: string; userName: string; kind: 'SUGGESTION' | 'FEEDBACK'; text: string; anonymous: boolean }) {
    const cfg = (await getToolkit(p.communityId)).suggestions;
    if (!cfg.enabled || !cfg.channelId) throw new Error('Suggestions are not switched on in this server.');
    const text = p.text.trim().slice(0, 1500);
    if (text.length < 5) throw new Error('Please write a little more (at least 5 characters).');
    const k = `${p.communityId}_${p.userId}`;
    const wait = cfg.cooldownMinutes * 60_000 - (Date.now() - (last.get(k) || 0));
    if (wait > 0) throw new Error(`Please wait ${Math.ceil(wait / 60000)} more minute(s) before sending another.`);
    const channel: any = p.guild.channels.cache.get(cfg.channelId);
    if (!channel?.send) throw new Error('The suggestions channel was not found. Ask staff to check the setting.');
    const all = await suggestionsRepository.list({ where: [{ field: 'communityId', operator: '==', value: p.communityId }] }).catch(() => [] as SuggestionDoc[]);
    const number = all.reduce((n, x) => Math.max(n, x.number || 0), 0) + 1;
    const id = `${p.communityId}_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    const doc: SuggestionDoc = { id, communityId: p.communityId, number, kind: p.kind, authorId: p.userId, authorName: p.userName, anonymous: p.anonymous && cfg.allowAnonymous, text, status: 'NEW', votes: {}, createdAt: now, updatedAt: now };
    const msg = await channel.send(suggestionView(doc, cfg.voting));
    doc.channelId = channel.id; doc.messageId = msg.id;
    await suggestionsRepository.create(id, doc);
    last.set(k, Date.now());
    return doc;
  },

  async vote(communityId: string, id: string, userId: string, dir: 1 | -1) {
    const d = await suggestionsRepository.getById(id).catch(() => null);
    if (!d || d.communityId !== communityId) throw new Error('Suggestion not found.');
    if (d.authorId === userId) throw new Error('You can’t vote on your own suggestion.');
    const votes = { ...(d.votes || {}) };
    if (votes[userId] === dir) delete votes[userId]; else votes[userId] = dir; // pressing the same button again takes the vote back
    await suggestionsRepository.update(id, { votes, updatedAt: new Date().toISOString() } as any);
    return { ...d, votes } as SuggestionDoc;
  },

  async repost(d: SuggestionDoc) {
    const cfg = (await getToolkit(d.communityId)).suggestions;
    const guild: any = await guildFor(d.communityId).catch(() => null);
    const ch: any = guild?.channels.cache.get(d.channelId || '');
    const msg = ch ? await ch.messages.fetch(d.messageId).catch(() => null) : null;
    if (msg) await msg.edit(suggestionView(d, cfg.voting)).catch(() => undefined);
    return guild;
  },

  async setStatus(communityId: string, id: string, status: string, byName: string, byId: string, reason?: string) {
    if (!(status in STATUS)) throw new Error('Unknown status.');
    const d = await suggestionsRepository.getById(id).catch(() => null);
    if (!d || d.communityId !== communityId) throw new Error('Suggestion not found.');
    const why = (reason || '').trim().slice(0, 300);
    if (status === 'DECLINED' && why.length < 3) throw new Error('Add a short reason for declining, so the member can see why.');
    const next: SuggestionDoc = { ...d, status: status as SuggestionStatus, statusReason: why || undefined, decidedBy: byId, updatedAt: new Date().toISOString() };
    await suggestionsRepository.update(id, { status: next.status, statusReason: why || '', decidedBy: byId, updatedAt: next.updatedAt } as any);
    if ((status === 'APPROVED' || status === 'DONE') && byId !== d.authorId) void import('../features/levels.service.js').then(({ levels }) => levels.award(communityId, byId, levels.BONUS.helped, 'helping', `suggestion_${id}`));
    const guild = await this.repost(next);
    activity.record({ communityId, source: 'BOT', actorId: byId, area: 'Suggestions', summary: `${STATUS[next.status].label}: ${d.kind === 'FEEDBACK' ? 'feedback' : 'suggestion'} #${d.number}${why ? ` (${why})` : ''}`, targetId: id });
    const cfg = (await getToolkit(communityId)).suggestions;
    if (cfg.dmAuthor && status !== 'NEW' && guild) {
      const u = await guild.client.users.fetch(d.authorId).catch(() => null);
      await u?.send(`${STATUS[next.status].emoji} Your ${d.kind === 'FEEDBACK' ? 'feedback' : 'suggestion'} **#${d.number}** in **${guild.name}** is now **${STATUS[next.status].label}**${why ? `.\nStaff note: ${why}` : '.'}\n> ${d.text.slice(0, 200)}`).catch(() => undefined);
    }
    return next;
  },

  async list(communityId: string, o: { status?: string; kind?: string } = {}) {
    const where: any[] = [{ field: 'communityId', operator: '==', value: communityId }];
    if (o.status) where.push({ field: 'status', operator: '==', value: o.status });
    if (o.kind) where.push({ field: 'kind', operator: '==', value: o.kind });
    const rows = await suggestionsRepository.list({ where, orderBy: 'createdAt', orderDirection: 'desc', limit: 200 } as any).catch((e: any) => { logger.warn(`[Suggestions] list: ${e?.message}`); return [] as SuggestionDoc[]; });
    return rows.map((r) => ({ ...r, up: Object.values(r.votes || {}).filter((v) => v === 1).length, down: Object.values(r.votes || {}).filter((v) => v === -1).length, votes: undefined }));
  },
};
