/**
 * Embed & announcement kit: designed (embed) posts sent now or later, sticky messages that stay at the
 * bottom of a channel, and auto-publish (crosspost) for announcement channels.
 * Settings live at the toolkit key `embedKit`; scheduled posts in the `embedPosts` collection.
 */
import { EmbedBuilder, ChannelType } from 'discord.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { getToolkit, saveToolkit, guildFor, isSnowflake, peekSaved } from './toolkitConfig.js';
import { logger } from '../../logging/logger.js';

export interface EmbedDesign { title?: string; description?: string; color?: string; imageUrl?: string; thumbnailUrl?: string; footer?: string; author?: string; fields?: { name: string; value: string; inline?: boolean }[]; timestamp?: boolean; content?: string }
export interface Sticky { id: string; channelId: string; design: EmbedDesign; lastMessageId?: string; enabled: boolean }
export interface EmbedKitConfig { enabled: boolean; stickies: Sticky[]; autoPublish: { enabled: boolean; channelIds: string[] } }
export interface ScheduledPost { id: string; communityId: string; channelId: string; design: EmbedDesign; at: string; status: 'WAITING' | 'SENT' | 'FAILED'; publish?: boolean; error?: string; createdBy?: string }

export const embedPosts = new FirestoreRepository<ScheduledPost>('embedPosts');
const s = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const https = (v: unknown) => { const x = s(v, 500); return /^https:\/\/\S+$/i.test(x) ? x : undefined; };

export function cleanDesign(d: any): EmbedDesign {
  const fields = (Array.isArray(d?.fields) ? d.fields : []).slice(0, 10).map((f: any) => ({ name: s(f?.name, 256), value: s(f?.value, 1024), inline: Boolean(f?.inline) })).filter((f: any) => f.name && f.value);
  const out: EmbedDesign = {
    title: s(d?.title, 256) || undefined, description: s(d?.description, 4000) || undefined,
    color: /^#[0-9a-f]{6}$/i.test(String(d?.color || '')) ? String(d.color) : '#5865F2',
    imageUrl: https(d?.imageUrl), thumbnailUrl: https(d?.thumbnailUrl), footer: s(d?.footer, 200) || undefined, author: s(d?.author, 200) || undefined,
    fields, timestamp: Boolean(d?.timestamp), content: s(d?.content, 1900) || undefined,
  };
  if (!out.title && !out.description && !fields.length && !out.imageUrl && !out.content) throw new Error('Add a title, some text or an image first.');
  return out;
}

export function toPayload(d: EmbedDesign) {
  const hasEmbed = d.title || d.description || d.fields?.length || d.imageUrl;
  const e = new EmbedBuilder().setColor((d.color || '#5865F2') as any);
  if (d.title) e.setTitle(d.title); if (d.description) e.setDescription(d.description);
  if (d.imageUrl) e.setImage(d.imageUrl); if (d.thumbnailUrl) e.setThumbnail(d.thumbnailUrl);
  if (d.footer) e.setFooter({ text: d.footer }); if (d.author) e.setAuthor({ name: d.author });
  if (d.fields?.length) e.addFields(d.fields); if (d.timestamp) e.setTimestamp();
  // Pings in the text are allowed only as written by staff (they build the post on purpose).
  return { content: d.content, embeds: hasEmbed ? [e] : [], allowedMentions: { parse: ['roles', 'users', 'everyone'] as any } };
}

export async function getKit(communityId: string): Promise<EmbedKitConfig> {
  const k: any = ((await getToolkit(communityId)) as any).embedKit || {};
  return { enabled: Boolean(k.enabled), stickies: Array.isArray(k.stickies) ? k.stickies : [], autoPublish: { enabled: Boolean(k.autoPublish?.enabled), channelIds: Array.isArray(k.autoPublish?.channelIds) ? k.autoPublish.channelIds : [] } };
}
export async function saveKit(communityId: string, kit: EmbedKitConfig) { await saveToolkit(communityId, { embedKit: kit } as any); }

async function channelOf(communityId: string, channelId: string) {
  const guild: any = await guildFor(communityId); if (!guild) throw new Error('The bot is not connected to this server.');
  const ch: any = guild.channels.cache.get(channelId);
  if (!ch || !ch.send || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch.type)) throw new Error('Pick a text or announcement channel in this server.');
  return ch;
}

/** One message with several embeds (Discord allows 10 per message and 6000 characters in all). */
export function toPayloadMany(designs: EmbedDesign[]) {
  const list = designs.slice(0, 10).map((d) => toPayload(d));
  const total = designs.reduce((n, d) => n + (d.title || '').length + (d.description || '').length + (d.footer || '').length + (d.author || '').length + (d.fields || []).reduce((m, f) => m + f.name.length + f.value.length, 0), 0);
  if (total > 6000) throw new Error(`Discord allows 6000 characters in all embeds of one message; this has ${total}.`);
  return { content: designs[0]?.content, embeds: list.flatMap((p) => p.embeds), allowedMentions: list[0].allowedMentions };
}

export async function sendNow(communityId: string, channelId: string, design: EmbedDesign, publish = false, extra: EmbedDesign[] = [], editMessageId = '') {
  const ch = await channelOf(communityId, channelId);
  const payload = extra.length ? toPayloadMany([design, ...extra]) : toPayload(design);
  if (editMessageId) {
    const old = await ch.messages.fetch(editMessageId).catch(() => null);
    if (!old || old.author?.id !== ch.client.user.id) throw new Error('I can only edit my own message.');
    await old.edit(payload);
    return { messageId: old.id, published: false, edited: true };
  }
  const msg = await ch.send(payload);
  let published = false;
  if (publish && ch.type === ChannelType.GuildAnnouncement) published = await msg.crosspost().then(() => true).catch(() => false);
  return { messageId: msg.id, published };
}

export async function schedule(communityId: string, by: string, channelId: string, design: EmbedDesign, at: string, publish: boolean) {
  const when = Date.parse(at); if (!Number.isFinite(when) || when < Date.now() - 60_000) throw new Error('Pick a time in the future.');
  await channelOf(communityId, channelId);
  const id = `ep_${communityId}_${Date.now()}`;
  const post: ScheduledPost = { id, communityId, channelId, design, at: new Date(when).toISOString(), status: 'WAITING', publish, createdBy: by };
  await embedPosts.create(id, post as any); return post;
}
export async function listPosts(communityId: string) {
  return (await embedPosts.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
}
export async function cancelPost(communityId: string, id: string) {
  const p = await embedPosts.getById(id).catch(() => null); if (!p || p.communityId !== communityId) throw new Error('Not found.');
  await embedPosts.delete(id);
}

/** Sends due scheduled posts. Called from the one-minute scheduler. */
export async function sweep() {
  const due = (await embedPosts.listForSweep({ where: [{ field: 'status', operator: '==', value: 'WAITING' }], limit: 200 } as any)).filter((p) => Date.parse(p.at) <= Date.now());
  for (const p of due) {
    await embedPosts.update(p.id, { status: 'SENT' } as any).catch(() => undefined); // claim first so two bots never double-send
    try { await sendNow(p.communityId, p.channelId, p.design, Boolean(p.publish)); }
    catch (e: any) { await embedPosts.update(p.id, { status: 'FAILED', error: String(e?.message || e).slice(0, 200) } as any).catch(() => undefined); logger.warn(`[EmbedKit] ${p.id}: ${e?.message}`); }
  }
}

// ---------------------------------------------------------------- sticky messages
const pending = new Map<string, NodeJS.Timeout>();
export async function setSticky(communityId: string, sticky: { id?: string; channelId: string; design: EmbedDesign; enabled?: boolean }) {
  if (!isSnowflake(sticky.channelId)) throw new Error('Pick a channel.');
  await channelOf(communityId, sticky.channelId);
  const kit = await getKit(communityId);
  const cur = kit.stickies.find((x) => x.id === sticky.id) || kit.stickies.find((x) => x.channelId === sticky.channelId);
  const next: Sticky = { id: cur?.id || `st_${Date.now()}`, channelId: sticky.channelId, design: sticky.design, enabled: sticky.enabled !== false, lastMessageId: cur?.lastMessageId };
  if (!cur && kit.stickies.length >= 20) throw new Error('You can have up to 20 sticky messages.');
  kit.stickies = [...kit.stickies.filter((x) => x !== cur), next];
  await saveKit(communityId, kit);
  if (next.enabled) await repost(communityId, next.id);
  return next;
}
export async function removeSticky(communityId: string, id: string) {
  const kit = await getKit(communityId); const st = kit.stickies.find((x) => x.id === id); if (!st) return;
  try { const ch = await channelOf(communityId, st.channelId); if (st.lastMessageId) await ch.messages.delete(st.lastMessageId).catch(() => undefined); } catch { /* channel gone */ }
  kit.stickies = kit.stickies.filter((x) => x.id !== id); await saveKit(communityId, kit);
}
async function repost(communityId: string, id: string) {
  const kit = await getKit(communityId); const st = kit.stickies.find((x) => x.id === id); if (!st || !st.enabled) return;
  const ch = await channelOf(communityId, st.channelId);
  if (st.lastMessageId) await ch.messages.delete(st.lastMessageId).catch(() => undefined);
  const msg = await ch.send({ ...toPayload(st.design), allowedMentions: { parse: [] } });
  st.lastMessageId = msg.id; await saveKit(communityId, kit);
}

/** Every guild message (including bots and webhooks): keeps stickies at the bottom and auto-publishes announcements. */
export async function onMessage(communityId: string, message: any, myId?: string) {
  if (!(await peekSaved(communityId))?.embedKit?.enabled) return; // switched off: nothing else to do for this message
  const kit = await getKit(communityId);
  if (!kit.enabled) return;
  if (kit.autoPublish.enabled && message.channel?.type === ChannelType.GuildAnnouncement && !message.crosspostedMessage && (!kit.autoPublish.channelIds.length || kit.autoPublish.channelIds.includes(message.channelId)) && !message.flags?.has?.('Crossposted')) {
    await message.crosspost().catch((e: any) => logger.warn(`[EmbedKit] publish: ${e?.message}`));
  }
  const st = kit.stickies.find((x) => x.enabled && x.channelId === message.channelId);
  if (!st || message.author?.id === myId || message.id === st.lastMessageId) return;
  const key = `${communityId}:${st.id}`;
  if (pending.has(key)) return; // one repost per burst of messages
  pending.set(key, setTimeout(() => { pending.delete(key); repost(communityId, st.id).catch((e) => logger.warn(`[EmbedKit] sticky: ${e?.message}`)); }, 8000));
}
