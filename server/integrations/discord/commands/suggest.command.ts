/** /suggest and /feedback: send an idea or a note to staff. */
import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';
import { suggestions } from '../../../services/toolkit/suggestions.service.js';

const make = (name: string, kind: 'SUGGESTION' | 'FEEDBACK', desc: string, label: string): SlashCommandDefinition => ({
  data: new SlashCommandBuilder().setName(name).setDescription(desc).setDMPermission(false)
    .addStringOption((o) => o.setName('text').setDescription(label).setRequired(true).setMinLength(5).setMaxLength(1500))
    .addBooleanOption((o) => o.setName('anonymous').setDescription('Hide my name (staff can still see who sent it in the dashboard)')),
  category: 'COMMUNITY_MEMBER', minimumRole: 'APPLICANT', status: 'ACTIVE',
  async execute(i: ChatInputCommandInteraction, c: CommandContext) {
    try {
      await i.deferReply({ ephemeral: true }); // posting can take over 3 seconds
      const d = await suggestions.create({ communityId: c.communityId, guild: i.guild, userId: i.user.id, userName: (i.member as any)?.displayName || i.user.username, kind, text: i.options.getString('text', true), anonymous: !!i.options.getBoolean('anonymous') });
      await i.editReply({ content: `✅ Thank you! Your ${kind === 'FEEDBACK' ? 'feedback' : 'suggestion'} was posted as **#${d.number}** in <#${d.channelId}>.${kind === 'SUGGESTION' ? ' Members can vote on it.' : ''}`});
    } catch (e: any) { await (i.deferred || i.replied ? i.editReply({ content: `⚠️ ${e.message}` }) : i.reply({ content: `⚠️ ${e.message}`, ephemeral: true })).catch(() => undefined); }
  },
});
export const suggestCommand = make('suggest', 'SUGGESTION', 'Share an idea for the server', 'Your idea');
export const feedbackCommand = make('feedback', 'FEEDBACK', 'Send feedback to the staff', 'Your feedback');
