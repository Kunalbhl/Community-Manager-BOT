import { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';
import { config } from '../../../config/env.js';

// Where each choice opens on the dashboard (same ?s= and &t= links the website already understands).
const PAGES: Record<string, { label: string; query: string }> = {
  home: { label: 'Home', query: '' },
  setup: { label: 'Setup guide', query: 's=setup-guide' },
  recruitment: { label: 'Recruitment', query: 's=recruitment' },
  members: { label: 'Members & onboarding', query: 's=members' },
  engagement: { label: 'Engagement', query: 's=engagement' },
  moderation: { label: 'Moderation', query: 's=moderation' },
  insights: { label: 'Insights & AI', query: 's=insights-ai' },
  settings: { label: 'Settings', query: 's=settings' },
};

export const dashboardCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder()
    .setName('dashboard')
    .setDescription('Open the dashboard for this server, straight from Discord (works great on your phone)')
    .addStringOption((o) => {
      o.setName('page').setDescription('Where to open it (default: Home)').setRequired(false);
      for (const [value, p] of Object.entries(PAGES)) o.addChoices({ name: p.label, value });
      return o;
    }),
  category: 'PORTAL_SETUP',
  minimumRole: 'INTERVIEWER',
  status: 'ACTIVE',

  async execute(interaction, ctx: CommandContext) {
    const base = (config.APP_URL || 'https://community-manager.chaloone.com').replace(/\/$/, '');
    const key = interaction.options.getString('page') || 'home';
    const page = PAGES[key] || PAGES.home;
    const parts = [`c=${encodeURIComponent(ctx.communityId)}`];
    if (page.query) parts.push(page.query);
    const url = `${base}/dashboard?${parts.join('&')}`;

    const open = new ButtonBuilder().setLabel(`Open ${page.label}`).setStyle(ButtonStyle.Link).setURL(url);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(open);
    // Quick shortcuts to the two things staff open most from a phone.
    if (key === 'home') {
      row.addComponents(
        new ButtonBuilder().setLabel('Recruitment').setStyle(ButtonStyle.Link).setURL(`${base}/dashboard?c=${encodeURIComponent(ctx.communityId)}&s=recruitment`),
        new ButtonBuilder().setLabel('Moderation').setStyle(ButtonStyle.Link).setURL(`${base}/dashboard?c=${encodeURIComponent(ctx.communityId)}&s=moderation`),
      );
    }

    await interaction.reply({
      content: `**Dashboard — ${page.label}**\nTap the button to open it. On a phone it opens inside Discord. Sign in with Discord if it asks.`,
      components: [row],
      ephemeral: true,
    });
  },
};
