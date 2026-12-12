/**
 * Modmail, part of Tickets. A member sends the bot a direct message; the bot opens a private ticket channel for the
 * staff and passes the messages both ways. Staff reply by writing in the ticket channel (start a message with // to
 * leave a staff-only note that is not sent). Closing the ticket ends the conversation.
 */
import { communitiesRepository } from '../../repositories/index.js';
import { getToolkit } from './toolkitConfig.js';
import { ticketService, ticketsRepository } from './tickets.service.js';
import { logger } from '../../logging/logger.js';

const choosing = new Map<string, { at: number; options: { communityId: string; guildId: string; name: string }[]; text: string }>();
const channelCache = new Map<string, { at: number; ticketId: string | null; openerId?: string }>();

const text = (m: any) => [m.content || '', ...[...(m.attachments?.values?.() || [])].map((a: any) => a.url)].filter(Boolean).join('\n').slice(0, 1900);

async function guildsFor(client: any, userId: string) {
  const out: { communityId: string; guildId: string; name: string }[] = [];
  for (const g of client.guilds.cache.values()) {
    if (!(await g.members.fetch(userId).catch(() => null))) continue;
    const c = (await communitiesRepository.list({ where: [{ field: 'guildId', operator: '==', value: g.id }], limit: 1 }))[0];
    if (!c) continue;
    const cfg = await getToolkit(c.id);
    if (cfg.tickets.enabled && (cfg.tickets as any).modmail) out.push({ communityId: c.id, guildId: g.id, name: g.name });
  }
  return out;
}

async function openTicketFor(userId: string) {
  const all = await ticketsRepository.list({ where: [{ field: 'openerId', operator: '==', value: userId }] });
  return all.find((t: any) => t.type === 'modmail' && t.status !== 'CLOSED') || null;
}

async function relay(client: any, ticket: any, message: any) {
  const guild = client.guilds.cache.get(ticket.guildId);
  const ch: any = guild?.channels?.cache?.get(ticket.channelId);
  if (!ch) return;
  await ch.send({ embeds: [{ author: { name: message.author.username, icon_url: message.author.displayAvatarURL?.() }, description: text(message) || '(no text)', color: 0x5b8def, timestamp: new Date().toISOString() }], allowedMentions: { parse: [] } });
  await message.react?.('📨').catch(() => undefined);
  import('../push.service.js').then((m) => m.pushService.toStaff(ticket.communityId, 'ticket', 'Modmail reply', `${message.author.username}: ${text(message)}`, '/dashboard?s=server-tools&t=tickets')).catch(() => undefined);
}

async function start(client: any, message: any, target: { communityId: string; guildId: string; name: string }, first: string) {
  const guild = client.guilds.cache.get(target.guildId);
  const member = await guild.members.fetch(message.author.id);
  const subject = first.replace(/\s+/g, ' ').slice(0, 80) || 'Direct message';
  const ticket = await ticketService.open({ communityId: target.communityId, guild, member, typeKey: 'modmail', subject, details: first.slice(0, 1000) || '(no text)' });
  await message.reply(`📬 Your message was sent to the **${target.name}** staff. Keep writing here and they will reply in this chat.`).catch(() => undefined);
  return ticket;
}

export const modmail = {
  /** A member wrote to the bot in a direct message. */
  async onDM(client: any, message: any) {
    if (message.author.bot || message.guild || (message.content || '').startsWith('/')) return;
    const mine = await openTicketFor(message.author.id);
    if (mine) return relay(client, mine, message);

    const pick = choosing.get(message.author.id);
    if (pick && Date.now() - pick.at < 10 * 60_000 && /^\d+$/.test((message.content || '').trim())) {
      const t = pick.options[Number(message.content.trim()) - 1];
      if (t) { choosing.delete(message.author.id); const ticket = await start(client, message, t, pick.text); return ticket; }
    }
    const options = await guildsFor(client, message.author.id);
    if (!options.length) return;
    if (options.length === 1) { await start(client, message, options[0], text(message)); return; }
    choosing.set(message.author.id, { at: Date.now(), options, text: text(message) });
    await message.reply(`Which server is this for? Reply with the number:\n${options.map((o, i) => `**${i + 1}.** ${o.name}`).join('\n')}`).catch(() => undefined);
  },

  /** Staff wrote in a server channel: if it is a modmail ticket, pass it to the member. */
  async onStaffMessage(client: any, message: any) {
    if (message.author.bot || !message.guild) return;
    let hit = channelCache.get(message.channel.id);
    if (!hit || Date.now() - hit.at > 60_000) {
      const t: any = (await ticketsRepository.list({ where: [{ field: 'channelId', operator: '==', value: message.channel.id }], limit: 1 } as any))[0];
      hit = { at: Date.now(), ticketId: t && t.type === 'modmail' && t.status !== 'CLOSED' ? t.id : null, openerId: t?.openerId };
      channelCache.set(message.channel.id, hit);
    }
    if (!hit.ticketId || message.author.id === hit.openerId) return;
    if ((message.content || '').trim().startsWith('//')) { await message.react('🔒').catch(() => undefined); return; }
    const user = await client.users.fetch(hit.openerId!).catch(() => null);
    const sent = await user?.send({ embeds: [{ author: { name: `${message.guild.name} staff`, icon_url: message.guild.iconURL?.() }, description: text(message) || '(no text)', color: 0x22c55e, footer: { text: 'Reply here to answer them.' } }] }).then(() => true).catch(() => false);
    await message.react(sent ? '📨' : '⚠️').catch(() => undefined);
    if (!sent) await message.reply('⚠️ I could not message them (their DMs may be closed).').catch(() => undefined);
  },
};
void logger;
