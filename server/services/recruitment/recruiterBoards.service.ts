import { nameOf } from '../displayName.service.js';
/**
 * Living Discord messages that are edited instead of re-posted:
 *  - Code channel: one message per recruiter code (created, renamed, status, uses ...).
 *  - Reward board: one message per recruiter with invites, rewards, roles and wallet balance.
 * The first time a message is sent; after that the same message is edited.
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';
import { getToolkit, guildFor, isSnowflake } from '../toolkit/toolkitConfig.js';

const postsRepository = new FirestoreRepository<any>('discordLivingPosts');
const postId = (communityId: string, kind: string, key: string) => `${kind}_${communityId}_${key}`.replace(/[^\w-]/g, '_').slice(0, 140);
const ts = (iso?: string) => (iso ? `<t:${Math.floor(Date.parse(iso) / 1000)}:R>` : '—');

/** When given: nothing is touched while the content is the same; when it changed the card is posted again at the bottom (old one removed) with a short note, so people notice. */
interface ChangeOpts { sig: string; snap: any; note: (prev: any) => string; verify?: boolean; fmt?: number; force?: boolean; revealedUntil?: number }

/** SR168 -> SR••• : enough to recognise it, not enough to use it. */
export const maskCode = (c: string) => `${String(c || '').charAt(0)}${'•'.repeat(7)}`; // first letter only; the length is not given away

/** Extra room after a field so neighbouring columns do not touch (em-spaces, then an invisible mark so Discord keeps them). */
const GAP = '\u2003\u2003\u2003\u200b';
const locks = new Map<string, Promise<any>>();
/** Runs updates of the same message one after another, so two events never post two messages. */
function upsert(communityId: string, kind: string, key: string, channelId: string, payload: any, opts?: ChangeOpts) {
  const id = postId(communityId, kind, key);
  const run = (locks.get(id) || Promise.resolve()).catch(() => undefined).then(() => upsertNow(communityId, kind, key, channelId, payload, opts));
  locks.set(id, run);
  void run.finally(() => { if (locks.get(id) === run) locks.delete(id); });
  return run;
}

/** Send once, then keep editing the same message. Moves to the new channel if the setting changed. */
async function upsertNow(communityId: string, kind: string, key: string, channelId: string, payload: any, opts?: ChangeOpts) {
  const guild = await guildFor(communityId);
  const ch: any = guild?.channels.cache.get(channelId);
  if (!ch?.send) return null;
  const id = postId(communityId, kind, key);
  const prev: any = await postsRepository.getById(id).catch(() => null);
  let repost = false;
  let sendPayload = payload;
  // Nothing changed and no need to check the message still exists: no Discord call at all.
  const expired = !!prev?.revealedUntil && Date.now() > prev.revealedUntil; // a shown code is hidden again even if the bot restarted meanwhile
  const v2 = Boolean(payload?.flags); // new card layout (eye button beside the code): old embed messages cannot be edited into it, so they are replaced
  const v2Old = v2 && !!prev?.messageId && (prev.fmt || 0) < 4;
  if (!v2Old && (opts?.force || (expired && opts))) {
    if (prev?.messageId && prev.channelId === channelId) {
      const m0 = await ch.messages.fetch(prev.messageId).catch(() => null);
      if (m0 && await m0.edit(payload).then(() => true).catch(() => false)) {
        await postsRepository.update(id, { revealedUntil: opts.force ? (opts.revealedUntil || 0) : 0, ...(opts.fmt ? { fmt: opts.fmt } : {}) }).catch(() => undefined);
        return m0;
      }
    }
    if (opts.force) return null;
  }
  const fmtSame = !opts?.fmt || prev?.fmt === opts.fmt;
  if (opts && opts.verify === false && prev?.messageId && prev.channelId === channelId && prev.sig === opts.sig && fmtSame) return { id: prev.messageId };
  if (prev?.messageId && prev.channelId === channelId) {
    const msg = await ch.messages.fetch(prev.messageId).catch(() => null);
    if (msg && v2Old && opts) { repost = true; } // quiet swap to the new layout, no "Updated" note
    else if (msg) {
      if (!opts) { if (await msg.edit(payload).then(() => true).catch(() => false)) return msg; }
      else if (prev.sig === opts.sig) { // same numbers: leave it alone, unless only the look changed (then refresh in place, quietly)
        if (!fmtSame && await msg.edit(payload).then(() => true).catch(() => false)) await postsRepository.update(id, { fmt: opts.fmt, updatedAt: new Date().toISOString() }).catch(() => undefined);
        return msg;
      }
      else if (!prev.sig) { // saved before change tracking existed: refresh in place once and start tracking
        if (await msg.edit(payload).then(() => true).catch(() => false)) {
          await postsRepository.update(id, { sig: opts.sig, snap: opts.snap, updatedAt: new Date().toISOString() }).catch(() => undefined);
          return msg;
        }
      } else { repost = true; const note = `🔔 **Updated** · ${opts.note(prev.snap)}`; sendPayload = v2 ? { ...payload, components: [{ type: 10, content: note }, ...payload.components], allowedMentions: { parse: [] } } : { ...payload, content: payload.content ? `${note}\n${payload.content}` : note, allowedMentions: { parse: [] } }; }
    }
  }
  const sent = await ch.send(sendPayload).catch((e: any) => { logger.warn(`[LivingPosts] ${kind} send failed: ${e?.message}`); return null; });
  if (!sent) return null;
  if (repost && prev?.messageId) { const old = await ch.messages.fetch(prev.messageId).catch(() => null); await old?.delete().catch(() => undefined); }
  const doc: any = { communityId, kind, key, channelId, messageId: sent.id, updatedAt: new Date().toISOString(), ...(opts ? { sig: opts.sig, snap: opts.snap, ...(opts.fmt ? { fmt: opts.fmt } : {}) } : {}) };
  if (prev) await postsRepository.update(id, doc).catch(() => undefined);
  else await postsRepository.create(id, doc).catch(() => undefined);
  return sent;
}

async function codes(communityId: string) {
  const { recruiterCodesRepository } = await import('../../repositories/index.js');
  return ((await (recruiterCodesRepository as any).listForTenant(communityId).catch(() => [])) as any[]);
}

export const recruiterBoards = {
  /* ----------------------------- Code channel ----------------------------- */
  async syncCode(communityId: string, codeId: string, deleted?: { code: string; owner?: string }) {
    try {
      const cfg: any = (await getToolkit(communityId)).recruitment;
      const { recruiterCodesRepository } = await import('../../repositories/index.js');
      const c: any = deleted ? null : await (recruiterCodesRepository as any).getById(codeId).catch(() => null);
      if (cfg.codeChannelId && isSnowflake(cfg.codeChannelId)) {
        const owner = c?.recruiterDiscordId || c?.recruiterUserId || deleted?.owner;
        const active = c && c.status !== 'INACTIVE' && c.isActive !== false;
        const guild0 = owner ? await guildFor(communityId) : null;
        const member0: any = guild0 && owner ? (guild0.members.cache.get(owner) || await guild0.members.fetch(owner).catch(() => null)) : null;
        const embed: any = deleted || !c
          ? { title: `🗑️ ${deleted?.code || 'Recruiter code'} · deleted`, color: 0x94a3b8, description: `${owner ? `Was owned by <@${owner}>. ` : ''}This code no longer works.`, timestamp: new Date().toISOString() }
          : {
              color: active ? 0x7fe0b0 : 0xffc46b,
              thumbnail: member0?.user?.displayAvatarURL ? { url: member0.user.displayAvatarURL({ size: 128 }) } : undefined,
              description: `## ***🎟️ ${c.code}***\n\u200b\n${owner ? `<@${owner}>` : 'No owner'}\n\u200b`,
              fields: [
                { name: `📍 Status${GAP}`, value: `${active ? '🟢 Active' : '🟠 Inactive'}${GAP}\n\u200b`, inline: true },
                { name: `📊 Used${GAP}`, value: `${c.totalUses || 0}${c.usesRemaining ? ` · ${c.usesRemaining} left` : ''}${GAP}\n\u200b`, inline: true },
                { name: `⏳ Expires${GAP}`, value: `${c.expiresAt ? `<t:${Math.floor(Date.parse(c.expiresAt) / 1000)}:D>` : 'Never'}${GAP}\n\u200b`, inline: true },
                { name: `🗓️ Created${GAP}`, value: `${ts(c.createdAt)}${GAP}\n\u200b`, inline: true },
                { name: `🔄 Updated${GAP}`, value: `${ts(c.updatedAt || c.createdAt)}${GAP}\n\u200b`, inline: true },
                ...(c.notes ? [{ name: '📝 Notes', value: String(c.notes).slice(0, 300) }] : []),
              ],
              footer: { text: c.source === 'AUTO_ON_APPROVAL' ? 'Given automatically on approval' : 'Updated automatically' },
            };
        const snap = { code: c?.code, owner: owner || '', active: !!active, exp: c?.expiresAt || '', notes: c?.notes || '', del: !!(deleted || !c) };
        const note = (p: any) => {
          const bits: string[] = [];
          if (snap.del) bits.push('🗑️ code deleted');
          else {
            if (p?.active !== undefined && p.active !== snap.active) bits.push(snap.active ? '🟢 now active' : '🟠 now inactive');
            if (p?.owner !== undefined && p.owner !== snap.owner) bits.push('👤 owner changed');
            if (p?.exp !== undefined && p.exp !== snap.exp) bits.push('⏳ expiry changed');
            if (p?.notes !== undefined && p.notes !== snap.notes) bits.push('📝 notes changed');
          }
          return bits.join(' · ') || 'details changed';
        };
        // Only an admin's choices (status, owner, expiry, notes) post a fresh "Updated" message; the use count just refreshes the same message quietly.
        const m: any = await upsert(communityId, 'code', codeId, cfg.codeChannelId, { embeds: [embed], allowedMentions: { parse: [] } }, { sig: JSON.stringify(snap), snap, note, fmt: 3 });
        if (m?.edit && !deleted && c) await m.edit({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => undefined);
      }
      // The member's own code also goes on their closed-application message.
      if (c) await this.stampClosedApplication(communityId, c.recruiterDiscordId || c.recruiterUserId, c.code);
    } catch (e: any) { logger.warn(`[LivingPosts] code ${codeId}: ${e?.message}`); }
  },

  /** Adds or updates the "Recruiter code" field on the applications-log message of this member. */
  async stampClosedApplication(communityId: string, memberId: string, code: string) {
    if (!isSnowflake(memberId)) return;
    const { reviewRoomsRepository } = await import('../toolkit/reviewRooms.service.js');
    const rooms = (await reviewRoomsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => [] as any[]))
      .filter((r: any) => r.applicantId === memberId && r.archiveMessageId && r.archiveChannelId);
    const guild = await guildFor(communityId);
    for (const r of rooms as any[]) {
      const ch: any = guild?.channels.cache.get(r.archiveChannelId);
      const msg = await ch?.messages.fetch(r.archiveMessageId).catch(() => null);
      if (!msg?.embeds?.[0]) continue;
      const e = msg.embeds[0].toJSON();
      const fields = (e.fields || []).filter((f: any) => f.name !== '🎟️ Their recruiter code');
      fields.push({ name: '🎟️ Their recruiter code', value: `**${code}**`, inline: true });
      await msg.edit({ embeds: [{ ...e, fields }], allowedMentions: { parse: [] } }).catch(() => undefined);
    }
  },

  /* ----------------------------- Reward board ----------------------------- */
  async syncRecruiter(communityId: string, memberId: string, fallbackChannelId?: string, latest?: string, shared?: { records: any[]; credits: any[]; grants: any[]; codes: any[] }, verify = true, reveal?: 'show' | 'hide') {
    try {
      const cfg: any = (await getToolkit(communityId)).recruitment;
      const channelId = isSnowflake(cfg.recordChannelId) ? cfg.recordChannelId : isSnowflake(cfg.rewardBoardChannelId) ? cfg.rewardBoardChannelId : fallbackChannelId;
      if (!channelId || !isSnowflake(memberId)) return false;
      const { inviteRewards } = await import('../rewards/inviteRewards.service.js');
      const { wallet } = await import('../rewards/wallet.service.js');
      const [records, credits, grants, myCodes, balances] = await Promise.all([
        shared ? shared.records : inviteRewards.records(communityId), shared ? shared.credits : inviteRewards.credits(communityId), shared ? shared.grants : inviteRewards.grants(communityId),
        (shared ? Promise.resolve(shared.codes) : codes(communityId)).then((l) => l.filter((c) => (c.recruiterDiscordId || c.recruiterUserId) === memberId)),
        wallet.describeBalances(communityId, memberId, true).catch(() => [] as string[]),
      ]);
      const t = inviteRewards.tally(records, credits).get(memberId);
      const mine = grants.filter((g) => g.recruiterId === memberId).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const guild = await guildFor(communityId);
      // force: a cached copy can be a few seconds old (roles just given), which showed "None yet" until the next activity.
      const member: any = guild ? (shared ? (guild.members.cache.get(memberId) || await guild.members.fetch(memberId).catch(() => null)) : await guild.members.fetch({ user: memberId, force: true }).catch(() => guild.members.cache.get(memberId) || null)) : null;
      const roles = [...new Set(mine.filter((g) => g.status === 'GRANTED').flatMap((g: any) => g.roleIdsGiven || []))].filter((id) => !member || member.roles.cache.has(id));
      const status = (s: string) => ({ GRANTED: '✅', PENDING: '⏳', FAILED: '⚠️', REVOKED: '↩️', EXPIRED: '⌛', REJECTED: '✖️' } as any)[s] || '•';
      const nm = String((member ? nameOf(communityId, member) : '') || t?.name || 'Recruiter').replace(/([\\*_~`|>#])/g, '\\$1');
      const inv = `${(t?.joined || 0) + (t?.opening || 0)} in the server${t?.left ? ` · ${t.left} left` : ''}${(t?.bonus || 0) - (t?.opening || 0) ? ` · ${(t.bonus - (t.opening || 0)) > 0 ? '+' : ''}${t.bonus - (t.opening || 0)} bonus` : ''}`;
      const avatar = member?.user?.displayAvatarURL ? member.user.displayAvatarURL({ size: 128 }) : null;
      const head = { type: 10, content: `## ***🏆 ${nm}***\n<@${memberId}>${myCodes.length ? `\n${reveal === 'show' ? '-# 🔓 Visible for a few seconds' : '-# 👇 Click the button below to see your Recruiter Code'}` : ''}` };
      
      // Two columns with spaces (Discord has none). Widths are estimated from Discord's font so the right column starts at the same place on both lines; roles stay real, coloured, clickable mentions.
      const cw = (t: string, bold = false) => [...t].reduce((n, ch) => n + (/[il.,:·'|! ]/.test(ch) ? 0.3 : /[mwMW]/.test(ch) ? 0.85 : /\d/.test(ch) ? 0.58 : /[A-Z]/.test(ch) ? 0.66 : /[^\u0000-\u024f]/.test(ch) ? 1.2 : 0.53) * (bold ? 1.06 : 1), 0);
      const rolesTxt = roles.length ? roles.map((id) => `<@&${id}>`).join(' ') : 'None yet';
      const H = 1.25; // the heading line is drawn 1.25x bigger than the line below it
      const h1w = (cw('👥 ') + cw('Invites', true)) * H, v1w = cw(inv);
      const colW = Math.max(17, h1w + 2, v1w + 2); // the right column starts about half way across, whatever the content
      const padTo = (w: number, have: number, unit: number) => '\u2002'.repeat(Math.max(1, Math.round((w - have) / (0.5 * unit))));
      // Side by side only when the roles are short enough to fit on a phone; otherwise stacked, so long role names wrap neatly under their heading.
      const roleW = roles.length ? roles.reduce((n, id) => n + cw(guild?.roles.cache.get(id)?.name || 'role', false) * 1.1 + 1.6, 0) : cw('None yet');
      const cols = colW + roleW <= 25
        ? `### 👥 **Invites**${padTo(colW, h1w, H)}🏷️ **Reward roles**\n${inv}${padTo(colW, v1w, 1)}${rolesTxt}`
        : `### 👥 **Invites**\n${inv}\n### 🏷️ **Reward roles**\n${rolesTxt}`;
      const sep = { type: 14, divider: true, spacing: 2 };
      const embed: any = {
        flags: 1 << 15, // Discord "components v2": lets the eye button sit on the same line as the code
        components: [{
          type: 17, accent_color: 0x7c8cff,
          components: [
            avatar ? { type: 9, components: [head], accessory: { type: 11, media: { url: avatar } } } : head,
            ...(myCodes.length ? [
              { type: 1, components: [{ type: 2, style: 2, custom_id: `cm:rb:show:${memberId}`, label: `Recruiter code: ${myCodes.map((c) => (reveal === 'show' ? c.code : maskCode(c.code))).join(', ')}`.slice(0, 80), emoji: { name: '🎟️' } }] },
            ] : []),
            sep,
            { type: 10, content: cols },
            sep,
            { type: 10, content: `**💰 Wallet & Balance**\n${(balances.length ? balances.join('\n') : 'No wallet items').slice(0, 990)}` },
            sep,
            { type: 10, content: `**🎁 Latest rewards**\n${(mine.slice(0, 6).map((g) => `${status(g.status)} ${g.emoji || ''} **${g.ruleName}** · ${ts(g.createdAt)}`).join('\n\u200b\n') || 'None yet').slice(0, 1000)}` },
            sep,
            { type: 10, content: `-# Updated automatically · <t:${Math.floor(Date.now() / 1000)}:f>` },
          ],
        }],
      };
      const snap = { inv: (t?.joined || 0) + (t?.opening || 0), left: t?.left || 0, bonus: t?.bonus || 0, roles: [...roles].sort(), grants: mine.map((g: any) => `${g.id || g.ruleName}:${g.status}`).sort(), bal: balances.join('|').replace(/\u001b\[[\d;]*m/g, '').replace(/[^\d|]+/g, ' '), codes: myCodes.map((c) => c.code).sort() };
      const sig = JSON.stringify(snap);
      const note = (p: any) => {
        const bits: string[] = [];
        if (p?.inv !== undefined && p.inv !== snap.inv) bits.push(`👥 invites ${p.inv} → ${snap.inv}`);
        if (p?.left !== undefined && p.left !== snap.left) bits.push(`${snap.left} left`);
        if ((p?.roles || []).join() !== snap.roles.join()) bits.push(snap.roles.length > (p?.roles || []).length ? '🏷️ new reward role' : '🏷️ reward roles changed');
        if ((p?.grants || []).join() !== snap.grants.join()) bits.push('🎁 rewards changed');
        if (p?.bal !== undefined && p.bal !== snap.bal) bits.push('💰 wallet changed');
        if ((p?.codes || []).join() !== snap.codes.join()) bits.push('🎟️ recruiter code changed');
        return bits.join(' · ') || 'details changed';
      };
      const msg = await upsert(communityId, 'board', memberId, channelId, { ...embed, ...(latest ? { components: [{ type: 10, content: latest.slice(0, 1900) }, ...embed.components] } : {}), allowedMentions: { users: [memberId] } }, { sig, snap, note, verify, fmt: 15, ...(reveal ? { force: true, revealedUntil: reveal === 'show' ? Date.now() + 25_000 : 0 } : {}) });
      return Boolean(msg);
    } catch (e: any) { logger.warn(`[LivingPosts] board ${memberId}: ${e?.message}`); return false; }
  },

  /** "Show code" button on a card: the owner or an approved role sees the real code on the card itself for a few seconds. */
  async showCode(interaction: any) {
    const memberId = String(interaction.customId).split(':')[3];
    const communityId = await (await import('../toolkit/toolkitConfig.js')).communityForGuild(interaction.guildId);
    const cfg: any = (await getToolkit(communityId)).recruitment;
    let allowed = interaction.user.id === memberId || Boolean(interaction.member?.permissions?.has?.('Administrator'));
    if (!allowed) {
      const roles: string[] = Array.isArray(cfg.codeViewRoleIds) ? cfg.codeViewRoleIds.filter(isSnowflake) : [];
      allowed = roles.some((r) => interaction.member?.roles?.cache?.has(r));
    }
    if (!allowed) {
      const rl: string[] = Array.isArray(cfg.codeViewRoleIds) ? cfg.codeViewRoleIds.filter(isSnowflake) : [];
const adminRoles = [...(interaction.guild?.roles?.cache?.values?.() || [])].filter((r: any) => !r.managed && r.id !== interaction.guildId && r.permissions?.has?.('Administrator')).sort((x: any, y: any) => y.position - x.position).map((r: any) => r.name);
      const chosen = rl.slice(0, 8).map((r) => interaction.guild?.roles?.cache?.get(r)?.name).filter(Boolean);
      const names = [...new Set([...adminRoles, ...chosen])].slice(0, 12).map((n) => `🛡️ ${n}`);
      const body = `# 🔒 You can't view this code\n## 🎟️ A recruiter code is private\n### ✅ Who can see it\n👤 The owner of the code${names.length ? `\n${names.join('\n')}` : ''}`;
      // Pop-up window right where they clicked (its button is handled below, so it closes cleanly); a private note if Discord refuses it.
      const shown = await interaction.showModal({ custom_id: 'cm:rb:no', title: '🔒 Recruiter code is private', components: [{ type: 10, content: body }] } as any).then(() => true).catch(() => false);
      if (!shown) await interaction.reply({ content: body, ephemeral: true, allowedMentions: { parse: [] } }).catch(() => undefined);
      return;
    }
    await interaction.deferUpdate();
    await this.syncRecruiter(communityId, memberId, interaction.channelId, undefined, undefined, true, 'show');
    setTimeout(() => { this.syncRecruiter(communityId, memberId, interaction.channelId, undefined, undefined, true, 'hide').catch(() => undefined); }, 20_000);
  },

  /** The recruiter left the server: their board message is removed (the wallet history stays; a new one is posted if they return). */
  async removeRecruiter(communityId: string, memberId: string) {
    try {
      const id = postId(communityId, 'board', memberId);
      const prev: any = await postsRepository.getById(id).catch(() => null);
      if (!prev) return false;
      const guild = await guildFor(communityId);
      const msg = await guild?.channels.cache.get(prev.channelId)?.messages?.fetch(prev.messageId).catch(() => null);
      await msg?.delete().catch(() => undefined);
      await postsRepository.delete(id).catch(() => undefined);
      return true;
    } catch (e: any) { logger.warn(`[LivingPosts] board remove ${memberId}: ${e?.message}`); return false; }
  },

  /** Board channel for a member: the setting, else the announcement channel of their last reward rule. */
  async refreshRecruiter(communityId: string, memberId: string) {
    const cfg: any = (await getToolkit(communityId)).recruitment;
    if (isSnowflake(cfg.recordChannelId) || isSnowflake(cfg.rewardBoardChannelId)) return this.syncRecruiter(communityId, memberId);
    const prev: any = await postsRepository.getById(postId(communityId, 'board', memberId)).catch(() => null);
    if (prev?.channelId) return this.syncRecruiter(communityId, memberId, prev.channelId);
    return false;
  },

  /** Finds older closed-application messages (posted before ids were saved) and links them. */
  async backfillClosed(communityId: string) {
    const { reviewRoomsRepository } = await import('../toolkit/reviewRooms.service.js');
    const rooms: any[] = (await reviewRoomsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => [])).filter((r: any) => r.status === 'CLOSED' && !r.archiveMessageId);
    if (!rooms.length) return 0;
    const cfg: any = (await getToolkit(communityId)).recruitment;
    const guild = await guildFor(communityId);
    let found = 0;
    for (const chId of [cfg.reviewChannelId, cfg.logChannelId].filter(isSnowflake)) {
      const ch: any = guild?.channels.cache.get(chId);
      if (!ch?.messages) continue;
      let before: string | undefined;
      for (let i = 0; i < 5; i++) {
        const batch: any = await ch.messages.fetch({ limit: 100, before }).catch(() => null);
        if (!batch?.size) break;
        for (const m of batch.values()) {
          const e = m.embeds?.[0];
          if (m.author?.id !== guild.client.user.id || !String(e?.title || '').includes('Closed application')) continue;
          const room = rooms.find((r) => !r.archiveMessageId && String(e.description || '').startsWith(`<@${r.applicantId}>`));
          if (room) { room.archiveMessageId = m.id; await reviewRoomsRepository.update(room.id, { archiveChannelId: ch.id, archiveMessageId: m.id } as any).catch(() => undefined); found++; }
        }
        before = batch.last()?.id;
        if (batch.size < 100) break;
      }
    }
    return found;
  },

  /**
   * Keeps every living message current without waiting for activity: reward boards and code messages that already exist
   * are refreshed (invites, roles, wallet, uses). Runs from the background job, at most once every few hours per server.
   */
  async refreshAll(communityId: string, minHours = 5) {
    // Every recruiter with a code gets their own card (once), even if nothing has happened for them yet.
    await this.createMissingBoards(communityId).catch(() => undefined);
    const stampId = `sweep_${communityId}`.replace(/[^\w-]/g, '_');
    const stamp: any = await postsRepository.getById(stampId).catch(() => null);
    if (stamp?.updatedAt && Date.now() - Date.parse(stamp.updatedAt) < minHours * 3_600_000) return 0;
    const doc = { communityId, kind: 'sweep', key: 'all', updatedAt: new Date().toISOString() };
    if (stamp) await postsRepository.update(stampId, doc).catch(() => undefined); else await postsRepository.create(stampId, doc).catch(() => undefined);
    const posts: any[] = await postsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => []);
    let n = 0;
    for (const p of posts) {
      if (p.kind !== 'board' && p.kind !== 'code') continue;
      if (p.kind === 'board') await this.refreshRecruiter(communityId, String(p.key)).catch(() => undefined);
      else await this.syncCode(communityId, String(p.key)).catch(() => undefined);
      n++;
      await new Promise((r) => setTimeout(r, 700)); // gentle on Discord
    }
    return n;
  },

  /**
   * Keeps cards true without waiting for someone to notice: reads the data once, compares every card with what it should say,
   * and only the cards whose numbers, roles, rewards, wallet or code changed are posted again (with an Updated note).
   */
  async reconcile(communityId: string) {
    const cfg: any = (await getToolkit(communityId)).recruitment;
    const all: any[] = await postsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => []);
    // Code-list messages still in the old look are brought to the new look (quietly, in place), a batch at a time.
    let batch = 0;
    for (const p of all) {
      if (p.kind !== 'code' || !p.messageId || (p.fmt || 0) >= 3) continue;
      await this.syncCode(communityId, String(p.key)).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 700));
      if (++batch >= 40) break;
    }
    const posts: any[] = all.filter((p: any) => p.kind === 'board' && p.messageId);
    if (!posts.length) return 0;
    const { inviteRewards } = await import('../rewards/inviteRewards.service.js');
    const [records, credits, grants, cl] = await Promise.all([inviteRewards.records(communityId), inviteRewards.credits(communityId), inviteRewards.grants(communityId), codes(communityId)]);
    const shared = { records, credits, grants, codes: cl };
    let n = 0;
    for (const p of posts) {
      const ok = await this.syncRecruiter(communityId, String(p.key), p.channelId, undefined, shared, false).catch(() => false);
      if (ok) n++;
    }
    void cfg;
    return n;
  },

  /** One card per recruiter: posts the cards that are missing (members who left are skipped). Existing cards are never duplicated. */
  async createMissingBoards(communityId: string) {
    const cfg: any = (await getToolkit(communityId)).recruitment;
    const posts: any[] = await postsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] }).catch(() => []);
    const boards = posts.filter((p) => p.kind === 'board' && p.messageId);
    // Channel: the setting, else the channel the existing cards already live in (the most common one).
    let channelId: string | undefined = isSnowflake(cfg.recordChannelId) ? cfg.recordChannelId : isSnowflake(cfg.rewardBoardChannelId) ? cfg.rewardBoardChannelId : undefined;
    if (!channelId) { const count = new Map<string, number>(); for (const p of boards) count.set(p.channelId, (count.get(p.channelId) || 0) + 1); channelId = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]; }
    const guild: any = await guildFor(communityId);
    const out = { owners: 0, hadCard: boards.length, notInServer: 0, posted: 0, channel: channelId || null };
    if (!guild || !channelId) return out;
    const all: any = await guild.members.fetch().catch(() => null);
    const has = new Set(boards.map((p) => String(p.key)));
    const owners = [...new Set((await codes(communityId)).filter((c) => c.status !== 'INACTIVE' && c.isActive !== false).map((c) => String(c.recruiterDiscordId || c.recruiterUserId || '')).filter(isSnowflake))];
    out.owners = owners.length;
    for (const id of owners) {
      if (has.has(id)) continue;
      if (all && !all.has(id)) { out.notInServer++; continue; }
      if (await this.syncRecruiter(communityId, id, channelId)) out.posted++;
      await new Promise((r) => setTimeout(r, 900));
    }
    return out;
  },

  /** Re-post or refresh every code (after the channel was picked), and fill codes into closed applications. */
  async syncAllCodes(communityId: string) {
    await this.backfillClosed(communityId).catch(() => undefined);
    const list = await codes(communityId);
    for (const c of list) await this.syncCode(communityId, c.id);
    return list.length;
  },
};
