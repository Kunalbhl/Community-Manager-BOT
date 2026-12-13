import { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';
import { config } from '../../../config/env.js';

/**
 * /phone: a small "what needs me" panel made for a phone screen, inside Discord.
 * Big numbers up top, big buttons below. The buttons open the exact dashboard page.
 */
export const phoneCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder().setName('phone').setDescription('Phone view: what needs you right now, with one-tap buttons'),
  category: 'PORTAL_SETUP',
  minimumRole: 'INTERVIEWER',
  status: 'ACTIVE',

  async execute(interaction, ctx: CommandContext) {
    await interaction.deferReply({ ephemeral: true });
    const communityId = ctx.communityId;
    const where = [{ field: 'communityId', operator: '==' as const, value: communityId }];
    const [{ applicationsRepository, interviewsRepository }, { ticketsRepository }, { strikesRepository }, { listModules }] = await Promise.all([
      import('../../../repositories/index.js'),
      import('../../../services/toolkit/tickets.service.js'),
      import('../../../services/toolkit/warningPolicy.service.js'),
      import('../../../services/modules.service.js'),
    ]);
    const [apps, interviews, tickets, strikes, mods] = await Promise.all([
      applicationsRepository.list({ where } as any).catch(() => []),
      interviewsRepository.list({ where } as any).catch(() => []),
      ticketsRepository.list({ where } as any).catch(() => []),
      strikesRepository.list({ where } as any).catch(() => []),
      listModules(communityId).catch(() => []),
    ]);
    const now = Date.now();
    const DAY = 86_400_000;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const waiting = (apps as any[]).filter((a) => ['SUBMITTED', 'UNDER_REVIEW', 'ESCALATED'].includes(a.status)).length;
    const openTickets = (tickets as any[]).filter((t) => t.status !== 'CLOSED').length;
    const warnings7d = (strikes as any[]).filter((s) => now - Date.parse(s.createdAt) < 7 * DAY).length;
    const interviewsToday = (interviews as any[]).filter((i) => i.status === 'SCHEDULED' && Date.parse(i.scheduledAt || '') >= today.getTime() && Date.parse(i.scheduledAt || '') < today.getTime() + DAY).length;
    const on = (mods as any[]).filter((m) => m.enabled).length;

    const base = (config.APP_URL || 'https://community-manager.chaloone.com').replace(/\/$/, '');
    const link = (s: string, t?: string) => `${base}/dashboard?c=${encodeURIComponent(communityId)}&s=${s}${t ? `&t=${t}` : ''}`;
    const embed = new EmbedBuilder()
      .setColor(0x6366f1)
      .setTitle(interaction.guild?.name || 'Your server')
      .setDescription(
        `📋 **${waiting}** application${waiting === 1 ? '' : 's'} waiting\n` +
        `🎫 **${openTickets}** open ticket${openTickets === 1 ? '' : 's'}\n` +
        `🎙️ **${interviewsToday}** interview${interviewsToday === 1 ? '' : 's'} today\n` +
        `⚠️ **${warnings7d}** warning${warnings7d === 1 ? '' : 's'} this week\n` +
        `🧩 **${on}** of ${(mods as any[]).length} features on`,
      )
      .setFooter({ text: 'Tap a button to open that page · Install as app puts it on your home screen' });
    const btn = (label: string, url: string) => new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url);
    await interaction.editReply({
      embeds: [embed],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(btn('Applications', link('recruitment')), btn('Tickets', link('server-tools', 'tickets')), btn('Moderation', link('moderation'))),
        new ActionRowBuilder<ButtonBuilder>().addComponents(btn('Features', link('settings')), btn('Home', `${base}/dashboard?c=${encodeURIComponent(communityId)}`)),
        new ActionRowBuilder<ButtonBuilder>().addComponents(btn('📲 Install as app', `${base}/install`)),
      ],
    });
  },
};
