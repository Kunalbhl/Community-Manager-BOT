import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { SlashCommandDefinition, CommandContext } from './types.js';

const LANG_CHOICES = [['English', 'en'], ['Hindi', 'hi'], ['Spanish', 'es'], ['French', 'fr'], ['German', 'de'], ['Portuguese', 'pt'], ['Arabic', 'ar'], ['Russian', 'ru'], ['Indonesian', 'id'], ['Turkish', 'tr'], ['Japanese', 'ja'], ['Korean', 'ko'], ['Chinese', 'zh'], ['Italian', 'it'], ['Dutch', 'nl'], ['Polish', 'pl'], ['Vietnamese', 'vi'], ['Filipino', 'fil'], ['Bengali', 'bn'], ['Urdu', 'ur']];

/** /language: choose the language the bot uses when it messages you privately. */
export const languageCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder().setName('language').setDescription('Choose the language for the bot’s private messages to you')
    .addStringOption((o) => o.setName('choose').setDescription('Your language').setRequired(true).addChoices(...LANG_CHOICES.map(([name, value]) => ({ name, value })))),
  category: 'RECRUITMENT_REFERRALS', minimumRole: 'APPLICANT', status: 'ACTIVE',
  async execute(interaction: ChatInputCommandInteraction, context: CommandContext) {
    const k = await import('../../../services/toolkit/languageKit.service.js');
    const cfg = await k.getLang(context.communityId);
    if (!cfg.enabled) { await interaction.reply({ content: 'Languages are not switched on in this server.', ephemeral: true }); return; }
    const lang = interaction.options.getString('choose', true);
    if (!cfg.offered.includes(lang)) { await interaction.reply({ content: `This server offers: ${cfg.offered.map((x) => k.LANGS[x]).join(', ')}.`, ephemeral: true }); return; }
    await k.setMemberLang(context.communityId, interaction.user.id, lang);
    await interaction.reply({ content: `Done. The bot will message you in **${k.LANGS[lang]}** from now on.`, ephemeral: true });
  },
} as any;

/** /translate: translate any text into your own language (only you see it). */
export const translateCommand: SlashCommandDefinition = {
  data: new SlashCommandBuilder().setName('translate').setDescription('Translate some text into your language (only you see the reply)')
    .addStringOption((o) => o.setName('text').setDescription('What to translate').setRequired(true).setMaxLength(1500))
    .addStringOption((o) => o.setName('into').setDescription('Language (default: your chosen language)').addChoices(...LANG_CHOICES.map(([name, value]) => ({ name, value })))),
  category: 'RECRUITMENT_REFERRALS', minimumRole: 'APPLICANT', status: 'ACTIVE',
  async execute(interaction: ChatInputCommandInteraction, context: CommandContext) {
    const k = await import('../../../services/toolkit/languageKit.service.js');
    const cfg = await k.getLang(context.communityId);
    if (!cfg.enabled) { await interaction.reply({ content: 'Languages are not switched on in this server.', ephemeral: true }); return; }
    const lang = interaction.options.getString('into') || (await k.memberLang(context.communityId, interaction.user.id)) || cfg.defaultLang;
    await interaction.deferReply({ ephemeral: true });
    try { await interaction.editReply({ content: `**${k.LANGS[lang]}:**\n${await k.translate(interaction.options.getString('text', true), lang)}`.slice(0, 1990), allowedMentions: { parse: [] } }); }
    catch (e: any) { await interaction.editReply({ content: e?.message || 'Could not translate right now.' }); }
  },
} as any;
