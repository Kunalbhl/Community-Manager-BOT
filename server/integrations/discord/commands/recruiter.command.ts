import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';
import { recruiterCodesRepository } from '../../../repositories/index.js';

export const recruiterCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder()
    .setName('recruiter')
    .setDescription('View your recruiter profile, recruits count, and stats'),
  category: 'RECRUITMENT_REFERRALS',
  minimumRole: 'RECRUITER',
  requiredPermission: 'recruiters.view',
  status: 'ACTIVE',

  async execute(interaction: ChatInputCommandInteraction, context: CommandContext): Promise<void> {
    const { communityId, discordUserId } = context;

    const codes = ((await recruiterCodesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] })) as any[]).filter((c) => [c.recruiterDiscordId, c.recruiterUserId].includes(discordUserId));
    if (codes.length === 0) {
      await interaction.reply({
        content: `You do not have a recruiter code yet. Use \`/recruiter-code\` to get your code and get started!`,
        ephemeral: true,
      });
      return;
    }
    const { inviteRewards } = await import('../../../services/rewards/inviteRewards.service.js');
    const t = inviteRewards.tally(await inviteRewards.records(communityId), await inviteRewards.credits(communityId)).get(discordUserId);
    const activeCodes = codes.filter((c) => c.isActive !== false && c.status !== 'INACTIVE').map((c) => `\`${c.code}\``).join(', ') || 'None';
    const rec: any = { username: interaction.user.username, discordId: discordUserId, successfulRecruits: (t?.joined || 0) + (t?.opening || 0), totalReferrals: (t?.joined || 0) + (t?.left || 0) + (t?.opening || 0), isActive: true };

    await interaction.reply({
      content: `📊 **Recruiter Profile — ${rec.username}**\n\n` +
        `• **Discord ID:** \`${rec.discordId}\`\n` +
        `• **Confirmed Successful Recruits:** **${rec.successfulRecruits || 0}**\n` +
        `• **Total Referrals Tracked:** ${rec.totalReferrals || 0}\n` +
        `• **Active Codes:** ${activeCodes}\n` +
        `• **Status:** ${rec.isActive ? '🟢 Active' : '🔴 Inactive'}\n\n` +
        `*Use \`/myrewards\` to see your rewards and progress.*`,
      ephemeral: true,
    });
  },
};
