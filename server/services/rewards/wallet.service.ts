/**
 * Reward wallet: countable rewards (e.g. "Modded Heist") that recruiters earn and later use.
 *
 * Every change is one line in a ledger, never an overwritten number:
 *   EARN      +n  an invite reward credited it (linked to the grant, recruiter code and recruit)
 *   REVERSAL  -n  that reward was taken back (the recruit left)
 *   ADJUST    ±n  staff correction with a reason
 *   CLAIM     -n  used; PENDING until staff approve when the item needs approval, then APPROVED or DENIED
 * Balance = earned - reversed + adjustments - used - pending, worked out from the ledger every time.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { guildFor } from '../toolkit/toolkitConfig.js';

export interface RewardItem {
  id: string;
  communityId: string;
  name: string;
  emoji: string;
  description: string;
  /** AUTO: using it takes effect at once. STAFF: a staff member confirms each use. */
  claimApproval: 'AUTO' | 'STAFF';
  /** Where use requests and the use log are posted. */
  logChannelId?: string;
  /** Pinged whenever someone uses it (and for approval requests). */
  pingRoleIds?: string[];
  /** Who may approve use requests (empty = the server's staff roles). */
  approverRoleIds?: string[];
  /** Where approval requests are posted (empty = the log channel). */
  requestChannelId?: string;
  /** With STAFF approval: a member using this many or fewer needs no approval (0 = every use is checked). */
  autoApproveUpTo?: number;
  /** Approvers may approve their own request (off by default). */
  allowSelfApprove?: boolean;
  /** Ping the approvers again after this many hours without an answer (0 = never). */
  remindAfterHours?: number;
  /** Cancel the request and release the held rewards after this many hours (0 = never). */
  expireAfterHours?: number;
  /** Most that can be used at once (0 = no limit). */
  maxPerClaim: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type TxKind = 'EARN' | 'REVERSAL' | 'ADJUST' | 'CLAIM';
export type TxStatus = 'APPROVED' | 'PENDING' | 'DENIED' | 'CANCELLED';
export interface WalletTx {
  id: string;
  communityId: string;
  itemId: string;
  memberId: string;
  memberName?: string;
  kind: TxKind;
  /** Positive for gains, negative for use and reversals. */
  amount: number;
  status: TxStatus;
  note?: string;
  /** Approval message in Discord and the one-time reminder mark. */
  approvalChannelId?: string;
  approvalMessageId?: string;
  remindedAt?: string;
  /** Where it came from. */
  grantId?: string;
  ruleName?: string;
  recruiterCode?: string;
  recruitId?: string;
  recruitName?: string;
  /** Event or session the use was for, e.g. "Heist night 14 Nov". */
  forEvent?: string;
  by: string;
  decidedBy?: string;
  decidedAt?: string;
  createdAt: string;
}

export const rewardItemsRepository = new FirestoreRepository<RewardItem>('rewardItems');
export const walletTxRepository = new FirestoreRepository<WalletTx>('rewardWalletTx');

const nowIso = () => new Date().toISOString();
const snow = (v: unknown) => typeof v === 'string' && /^\d{15,22}$/.test(v);

export interface Balance { itemId: string; memberId: string; memberName: string; earned: number; reversed: number; adjusted: number; used: number; pending: number; available: number; byCode: Record<string, number>; lastAt: string }

export function balancesFrom(txs: WalletTx[]): Balance[] {
  const m = new Map<string, Balance>();
  for (const t of txs) {
    const k = `${t.itemId}|${t.memberId}`;
    let b = m.get(k);
    if (!b) { b = { itemId: t.itemId, memberId: t.memberId, memberName: t.memberName || t.memberId, earned: 0, reversed: 0, adjusted: 0, used: 0, pending: 0, available: 0, byCode: {}, lastAt: '' }; m.set(k, b); }
    if (t.memberName) b.memberName = t.memberName;
    if (t.createdAt > b.lastAt) b.lastAt = t.createdAt;
    if (t.kind === 'EARN' && t.status === 'APPROVED') { b.earned += t.amount; const c = t.recruiterCode || 'No code'; b.byCode[c] = (b.byCode[c] || 0) + t.amount; }
    if (t.kind === 'REVERSAL' && t.status === 'APPROVED') { b.reversed += -t.amount; const c = t.recruiterCode || 'No code'; b.byCode[c] = (b.byCode[c] || 0) + t.amount; }
    if (t.kind === 'ADJUST' && t.status === 'APPROVED') b.adjusted += t.amount;
    if (t.kind === 'CLAIM' && t.status === 'APPROVED') b.used += -t.amount;
    if (t.kind === 'CLAIM' && t.status === 'PENDING') b.pending += -t.amount;
  }
  for (const b of m.values()) b.available = b.earned - b.reversed + b.adjusted - b.used - b.pending;
  return Array.from(m.values());
}

export const wallet = {
  async items(communityId: string, onlyActive = false) {
    const all = await rewardItemsRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }] });
    return all.filter((i) => !onlyActive || i.active).sort((a, b) => a.name.localeCompare(b.name));
  },
  async item(communityId: string, id: string) {
    const i = await rewardItemsRepository.getById(id).catch(() => null);
    if (!i || i.communityId !== communityId) throw new Error('That reward item no longer exists.');
    return i;
  },
  /** Finds an item by name for Discord commands ("heist" → "Modded Heist"). */
  async findItem(communityId: string, q: string) {
    const items = await this.items(communityId, true);
    const n = q.trim().toLowerCase();
    return items.find((i) => i.id === q) || items.find((i) => i.name.toLowerCase() === n) || items.find((i) => i.name.toLowerCase().includes(n)) || (items.length === 1 ? items[0] : null);
  },
  async saveItem(communityId: string, b: any, id?: string) {
    const name = String(b?.name || '').trim().slice(0, 60);
    if (!name) throw new Error('Give the reward item a name, e.g. Modded Heist.');
    const data = {
      name, emoji: String(b?.emoji || '🎟️').trim().slice(0, 16), description: String(b?.description || '').trim().slice(0, 300),
      claimApproval: b?.claimApproval === 'STAFF' ? 'STAFF' : 'AUTO', logChannelId: snow(b?.logChannelId) ? b.logChannelId : '',
      requestChannelId: snow(b?.requestChannelId) ? b.requestChannelId : '',
      autoApproveUpTo: Math.max(0, Math.min(1000, Math.round(Number(b?.autoApproveUpTo) || 0))),
      allowSelfApprove: Boolean(b?.allowSelfApprove),
      remindAfterHours: Math.max(0, Math.min(720, Math.round(Number(b?.remindAfterHours) || 0))),
      expireAfterHours: Math.max(0, Math.min(720, Math.round(Number(b?.expireAfterHours) || 0))),
      maxPerClaim: Math.max(0, Math.min(1000, Math.round(Number(b?.maxPerClaim) || 0))), active: b?.active !== false, updatedAt: nowIso(),
      pingRoleIds: (Array.isArray(b?.pingRoleIds) ? b.pingRoleIds : []).filter(snow).slice(0, 10),
      approverRoleIds: (Array.isArray(b?.approverRoleIds) ? b.approverRoleIds : []).filter(snow).slice(0, 10),
    } as const;
    if (id) { await this.item(communityId, id); return rewardItemsRepository.update(id, data as any); }
    return rewardItemsRepository.create({ ...data, communityId, createdAt: nowIso() } as any);
  },

  async tx(id: string) {
    return walletTxRepository.getById(id);
  },
  async txs(communityId: string, filter?: { memberId?: string; itemId?: string }) {
    const where: any[] = [{ field: 'communityId', operator: '==', value: communityId }];
    if (filter?.memberId) where.push({ field: 'memberId', operator: '==', value: filter.memberId });
    const all = await walletTxRepository.list({ where });
    return all.filter((t) => !filter?.itemId || t.itemId === filter.itemId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async balance(communityId: string, memberId: string, itemId: string): Promise<Balance> {
    const b = balancesFrom(await this.txs(communityId, { memberId, itemId }))[0];
    return b || { itemId, memberId, memberName: memberId, earned: 0, reversed: 0, adjusted: 0, used: 0, pending: 0, available: 0, byCode: {}, lastAt: '' };
  },

  /** Credit from an invite reward. The id is fixed per grant, so it can never be added twice. */
  async earn(p: { communityId: string; itemId: string; amount: number; grantId: string; memberId: string; memberName?: string; ruleName: string; recruiterCode?: string; recruitId?: string; recruitName?: string }) {
    const id = `earn_${p.grantId}`.slice(0, 180);
    if (await walletTxRepository.getById(id).catch(() => null)) return null;
    const tx = await walletTxRepository.create({ id, communityId: p.communityId, itemId: p.itemId, memberId: p.memberId, memberName: p.memberName, kind: 'EARN', amount: Math.abs(p.amount), status: 'APPROVED', grantId: p.grantId, ruleName: p.ruleName, recruiterCode: p.recruiterCode, recruitId: p.recruitId, recruitName: p.recruitName, by: 'system', createdAt: nowIso() } as any);
    await this.log(p.communityId, tx, `➕ <@${p.memberId}> earned **${tx.amount}** for ${p.recruitId ? `recruiting <@${p.recruitId}>` : p.ruleName}${p.recruiterCode ? ` (code ${p.recruiterCode})` : ''}.`);
    return tx;
  },
  /** Takes back what a grant gave (once). */
  async reverse(communityId: string, grantId: string, why: string) {
    const earn: any = await walletTxRepository.getById(`earn_${grantId}`.slice(0, 180)).catch(() => null);
    if (!earn) return null;
    const id = `rev_${grantId}`.slice(0, 180);
    if (await walletTxRepository.getById(id).catch(() => null)) return null;
    const tx = await walletTxRepository.create({ ...earn, id, kind: 'REVERSAL', amount: -earn.amount, note: why, by: 'system', createdAt: nowIso() } as any);
    await this.log(communityId, tx, `➖ **${earn.amount}** taken back from <@${earn.memberId}>: ${why}`);
    return tx;
  },
  async adjust(communityId: string, p: { itemId: string; memberId: string; memberName?: string; amount: number; note: string; by: string; silent?: boolean }) {
    await this.item(communityId, p.itemId);
    const amount = Math.round(Number(p.amount));
    if (!snow(p.memberId)) throw new Error('Pick the member.');
    if (!amount) throw new Error('Enter a number to add (or a minus number to remove).');
    if (!p.note?.trim()) throw new Error('Add a short reason.');
    const tx = await walletTxRepository.create({ communityId, itemId: p.itemId, memberId: p.memberId, memberName: p.memberName, kind: 'ADJUST', amount, status: 'APPROVED', note: p.note.trim().slice(0, 300), by: p.by, createdAt: nowIso() } as any);
    if (!p.silent) await this.log(communityId, tx, `✏️ ${/^\d{15,25}$/.test(p.by) ? `<@${p.by}>` : p.by} ${amount > 0 ? 'added' : 'removed'} **${Math.abs(amount)}** ${amount > 0 ? 'to' : 'from'} <@${p.memberId}>: ${tx.note}`);
    return tx;
  },

  /**
   * Uses rewards. `byStaff` means a staff member recorded it (always approved at once).
   * Otherwise the member asked, and the item's approval setting decides.
   */
  async claim(communityId: string, p: { itemId: string; memberId: string; memberName?: string; amount: number; forEvent?: string; by: string; byStaff: boolean }) {
    const item = await this.item(communityId, p.itemId);
    if (!item.active) throw new Error(`${item.name} can’t be used right now.`);
    const amount = Math.round(Number(p.amount));
    if (!(amount >= 1)) throw new Error('Use at least 1.');
    if (item.maxPerClaim && amount > item.maxPerClaim && !p.byStaff) throw new Error(`You can use at most ${item.maxPerClaim} at a time.`);
    const bal = await this.balance(communityId, p.memberId, p.itemId);
    if (amount > bal.available) throw new Error(`Not enough ${item.emoji} ${item.name}: ${bal.available} available${bal.pending ? ` (${bal.pending} waiting for approval)` : ''}.`);
    const pending = !p.byStaff && item.claimApproval === 'STAFF' && !(item.autoApproveUpTo && amount <= item.autoApproveUpTo);
    const tx = await walletTxRepository.create({ communityId, itemId: item.id, memberId: p.memberId, memberName: p.memberName, kind: 'CLAIM', amount: -amount, status: pending ? 'PENDING' : 'APPROVED', forEvent: (p.forEvent || '').slice(0, 120), by: p.by, decidedBy: pending ? undefined : p.by, decidedAt: pending ? undefined : nowIso(), createdAt: nowIso() } as any);
    const left = bal.available - amount;
    if (pending) { await this.postApproval(communityId, item, tx, left); void import('../recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.refreshRecruiter(communityId, p.memberId)).catch(() => undefined); }
    else await this.log(communityId, tx, `🎯 <@${p.memberId}> used **${amount}× ${item.emoji} ${item.name}**${tx.forEvent ? ` for *${tx.forEvent}*` : ''}${p.byStaff ? ` (recorded by ${p.by})` : ''}. **${left}** left.`, item.pingRoleIds);
    return { tx, item, left, pending };
  },
  async decide(communityId: string, txId: string, approve: boolean, by: string, byId?: string, reason?: string) {
    const tx = await walletTxRepository.getById(txId).catch(() => null);
    if (!tx || tx.communityId !== communityId || tx.kind !== 'CLAIM') throw new Error('Request not found.');
    if (tx.status !== 'PENDING') throw new Error(`Already ${tx.status === 'APPROVED' ? 'approved' : 'handled'}${tx.decidedBy ? ` by ${tx.decidedBy}` : ''}.`);
    const why = (reason || '').trim().slice(0, 200);
    if (!approve && why.length < 3) throw new Error('Add a short reason for declining, so the member and other approvers can see why.');
    void import('../activityLog.service.js').then(({ activity }) => activity.record({ communityId, source: 'BOT', actorId: byId || by, area: 'Rewards', summary: `${approve ? 'Approved' : 'Declined'} reward use: ${-tx.amount}× for ${tx.memberId}${approve ? '' : ` (${why})`}`, targetId: tx.memberId })).catch(() => undefined);
    const out = await walletTxRepository.update(tx.id, { status: approve ? 'APPROVED' : 'DENIED', decidedBy: by, decidedAt: nowIso(), ...(why ? { note: why } : {}) } as any);
    void import('../recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.refreshRecruiter(communityId, tx.memberId)).catch(() => undefined);
    const item = await this.item(communityId, tx.itemId).catch(() => null);
    const bal = await this.balance(communityId, tx.memberId, tx.itemId);
    const guild: any = await guildFor(communityId);
    const member: any = guild ? await guild.members.fetch(tx.memberId).catch(() => null) : null;
    await member?.send({ content: approve ? `✅ Your use of **${-tx.amount}× ${item?.emoji} ${item?.name}** in [**${guild.name || 'the server'}**](https://discord.com/channels/${guild.id || ''}) was approved by ${byId ? `<@${byId}>` : by}.\n**Balance:** ${bal.available - tx.amount} → **${bal.available}** (used ${-tx.amount}) · used so far: ${bal.used}.` : `❌ Your request to use **${-tx.amount}× ${item?.emoji} ${item?.name}** in [**${guild.name || 'the server'}**](https://discord.com/channels/${guild.id || ''}) was declined by ${byId ? `<@${byId}>` : by}${why ? `: *${why}*` : ''}. Nothing was taken; you still have **${bal.available}**.` }).catch(() => undefined);
    if (!approve && item) await this.log(communityId, out as any, `❌ ${byId ? `<@${byId}>` : by} declined <@${tx.memberId}>'s use of **${-tx.amount}× ${item.emoji} ${item.name}**${tx.forEvent ? ` for *${tx.forEvent}*` : ''}. **Reason:** ${why}. Nothing was taken; they still have **${bal.available}**.`, item.pingRoleIds);
    if (approve && item) await this.log(communityId, out as any, `🎯 <@${tx.memberId}> used **${-tx.amount}× ${item.emoji} ${item.name}**${tx.forEvent ? ` for *${tx.forEvent}*` : ''} (approved by ${byId ? `<@${byId}>` : by}). **${bal.available}** left.`, item.pingRoleIds);
    // The approval request turns into the result (same message), wherever it was decided.
    if ((tx as any).approvalMessageId) {
      const m = await guild?.channels.cache.get((tx as any).approvalChannelId)?.messages.fetch((tx as any).approvalMessageId).catch(() => null);
      await m?.edit({ content: `${item?.emoji || ''} A **${item?.name || 'reward'}** use request was ${approve ? '✅ approved' : '❌ declined'} by ${byId ? `<@${byId}>` : by}.`, embeds: [], components: [], allowedMentions: { parse: [] } }).catch(() => undefined);
    }
    await this.dropReminder(guild, tx);
    return { tx: out, available: bal.available };
  },
  async cancel(communityId: string, txId: string, memberId: string, how: 'member' | 'expired' = 'member') {
    const tx: any = await walletTxRepository.getById(txId).catch(() => null);
    if (!tx || tx.communityId !== communityId || (how === 'member' && tx.memberId !== memberId) || tx.status !== 'PENDING') throw new Error('Nothing to cancel.');
    const out = await walletTxRepository.update(tx.id, { status: 'CANCELLED', decidedBy: how === 'expired' ? 'auto (no answer in time)' : 'member', decidedAt: nowIso() } as any);
    void import('../recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.refreshRecruiter(communityId, tx.memberId)).catch(() => undefined);
    const guild: any = await guildFor(communityId);
    if (tx.approvalMessageId) {
      const m = await guild?.channels.cache.get(tx.approvalChannelId)?.messages.fetch(tx.approvalMessageId).catch(() => null);
      await m?.edit({ content: how === 'expired' ? '⌛ A reward use request closed: nobody answered in time.' : '↩️ A reward use request was cancelled by the member.', embeds: [], components: [], allowedMentions: { parse: [] } }).catch(() => undefined);
    }
    await this.dropReminder(guild, tx);
    if (how === 'expired') {
      const item = await this.item(communityId, tx.itemId).catch(() => null);
      const member: any = guild ? await guild.members.fetch(tx.memberId).catch(() => null) : null;
      await member?.send({ content: `⌛ Nobody answered your request to use **${-tx.amount}× ${item?.emoji || ''} ${item?.name || 'reward'}** in time, so it was closed and your rewards were released. You can ask again.` }).catch(() => undefined);
    }
    return out;
  },

  /** The "waiting" reminder (with its button) is removed once the request is answered or closed. */
  async dropReminder(guild: any, tx: any) {
    if (!tx?.reminderMessageId) return;
    const ch = guild?.channels.cache.get(tx.approvalChannelId);
    const m = await ch?.messages.fetch(tx.reminderMessageId).catch(() => null);
    await m?.delete().catch(() => undefined);
  },

  /** Every few minutes: remind approvers once, and close requests nobody answered in time. */
  async sweepPending() {
    const pending: any[] = await walletTxRepository.listForSweep({ where: [{ field: 'kind', operator: '==', value: 'CLAIM' }, { field: 'status', operator: '==', value: 'PENDING' }] }).catch(() => []);
    const items = new Map<string, RewardItem | null>();
    for (const tx of pending) {
      let item = items.get(tx.itemId);
      if (item === undefined) { item = await rewardItemsRepository.getById(tx.itemId).catch(() => null); items.set(tx.itemId, item); }
      if (!item) continue;
      const hours = (Date.now() - Date.parse(tx.createdAt)) / 3_600_000;
      try {
        if (item.expireAfterHours && hours >= item.expireAfterHours) { await this.cancel(tx.communityId, tx.id, tx.memberId, 'expired'); continue; }
        if (item.remindAfterHours && hours >= item.remindAfterHours && !tx.remindedAt) {
          await walletTxRepository.update(tx.id, { remindedAt: nowIso() } as any); // mark first: never remind twice
          const guild: any = await guildFor(tx.communityId);
          const ch: any = tx.approvalChannelId ? guild?.channels.cache.get(tx.approvalChannelId) : null;
          const { staffRoleIds } = await import('./inviteRewards.service.js');
          const approvers = (item.approverRoleIds?.length ? item.approverRoleIds : await staffRoleIds(tx.communityId).catch(() => [] as string[])).filter((id) => guild?.roles.cache.has(id));
          // The reminder carries its own button, so it works wherever it lands in the channel (no "see above").
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`cm:rw:rv:${tx.id}`).setLabel('Reward Use Request').setEmoji('🔎').setStyle(ButtonStyle.Primary));
          const rem = await ch?.send?.({ content: `⏰ ${approvers.map((r) => `<@&${r}>`).join(' ')} ${item.emoji || ''} a **${item.name}** use request has been waiting ${Math.floor(hours)}h. Approvers: press **Reward Use Request** to see the details (only you will see them).`.trim(), components: [row], allowedMentions: { roles: approvers, users: [] } }).catch(() => null);
          if (rem) await walletTxRepository.update(tx.id, { reminderMessageId: rem.id } as any).catch(() => undefined);
        }
      } catch { /* try again next pass */ }
    }
  },

  async channel(communityId: string, item: RewardItem, forRequest = false) {
    const guild: any = await guildFor(communityId);
    let chId = (forRequest && item.requestChannelId) || item.logChannelId;
    if (!chId) { const { getToolkit } = await import('../toolkit/toolkitConfig.js'); const t: any = await getToolkit(communityId).catch(() => null); chId = t?.recruitment?.logChannelId; }
    return chId ? guild?.channels.cache.get(chId) : null;
  },
  async log(communityId: string, tx: WalletTx, text: string, pingRoleIds: string[] = []) {
    void import('../recruitment/recruiterBoards.service.js').then(({ recruiterBoards }) => recruiterBoards.refreshRecruiter(communityId, tx.memberId)).catch(() => undefined);
    const item = await this.item(communityId, tx.itemId).catch(() => null);
    if (!item) return;
    const ch: any = await this.channel(communityId, item);
    const pings = (pingRoleIds || []).filter((id) => ch?.guild?.roles.cache.has(id));
    await ch?.send?.({ content: `${pings.length ? `${pings.map((r) => `<@&${r}>`).join(' ')} ` : ''}${item.emoji} **${item.name}** · ${text}`.slice(0, 1900), allowedMentions: { roles: pings, users: [] } }).catch(() => undefined);
  },
  async postApproval(communityId: string, item: RewardItem, tx: WalletTx, _leftAfter: number) {
    const ch: any = await this.channel(communityId, item, true);
    if (!ch?.send) return;
    // The channel only shows that something is waiting. The details (who, balance, history) are shown
    // privately to each approver who presses "Reward Use Request", so no channel permissions need to change.
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`cm:rw:rv:${tx.id}`).setLabel('Reward Use Request').setEmoji('🔎').setStyle(ButtonStyle.Primary),
    );
    const { staffRoleIds } = await import('./inviteRewards.service.js');
    const approvers = item.approverRoleIds?.length ? item.approverRoleIds : await staffRoleIds(communityId).catch(() => [] as string[]);
    const pings = [...new Set([...(item.pingRoleIds || []), ...approvers])].filter((id) => ch.guild?.roles.cache.has(id));
    const msg = await ch.send({ content: `${pings.length ? `${pings.map((r) => `<@&${r}>`).join(' ')} ` : ''}${item.emoji} A **${item.name}** use request is waiting. Approvers: press **Reward Use Request** to see the details (only you will see them).${item.expireAfterHours ? ` Closes by itself after ${item.expireAfterHours}h.` : ''}`, components: [row], allowedMentions: { roles: pings } }).catch(() => null);
    if (msg) await walletTxRepository.update(tx.id, { approvalChannelId: ch.id, approvalMessageId: msg.id } as any).catch(() => undefined);
  },

  /** What an approver sees privately (ephemeral): who asked, what, balance, history, and the buttons. */
  async reviewCard(communityId: string, txId: string) {
    const tx: any = await walletTxRepository.getById(txId).catch(() => null);
    if (!tx || tx.communityId !== communityId || tx.kind !== 'CLAIM') throw new Error('Request not found.');
    const item = await this.item(communityId, tx.itemId);
    const [bal, history] = await Promise.all([this.balance(communityId, tx.memberId, tx.itemId), this.txs(communityId, { memberId: tx.memberId, itemId: tx.itemId })]);
    const guild: any = await guildFor(communityId);
    const member: any = guild ? await guild.members.fetch(tx.memberId).catch(() => null) : null;
    const amount = -tx.amount;
    const uses = history.filter((t) => t.kind === 'CLAIM' && t.id !== tx.id);
    const codes = Object.entries(bal.byCode).filter(([, n]) => Number(n) > 0).map(([c, n]) => `${c} (${n})`).join(', ');
    const recent = uses.slice(0, 5).map((t) => `${t.status === 'APPROVED' ? '✅' : t.status === 'DENIED' ? '❌' : t.status === 'PENDING' ? '⏳' : '↩️'} ${-t.amount}×${t.forEvent ? ` · ${t.forEvent}` : ''} · <t:${Math.floor(Date.parse(t.createdAt) / 1000)}:d>`).join('\n') || 'No earlier uses.';
    const embed = new EmbedBuilder().setColor(tx.status === 'PENDING' ? 0xf59e0b : 0x64748b).setTitle(`${item.emoji} Use request: ${amount}× ${item.name}`)
      .setDescription(`<@${tx.memberId}>${member?.displayName ? ` (${member.displayName})` : ''} wants to use **${amount}**${tx.forEvent ? ` for *${tx.forEvent}*` : ''}.\nAsked <t:${Math.floor(Date.parse(tx.createdAt) / 1000)}:R>.`)
      .addFields(
        { name: 'Balance', value: `Available now: **${bal.available + bal.pending}**\nAfter this: **${bal.available + bal.pending - amount}**\nWaiting (incl. this): ${bal.pending}`, inline: true },
        { name: 'History', value: `Earned: ${bal.earned - bal.reversed}${bal.adjusted ? `\nAdjusted: ${bal.adjusted > 0 ? '+' : ''}${bal.adjusted}` : ''}\nUsed so far: ${bal.used}\nUses: ${uses.filter((t) => t.status === 'APPROVED').length} approved, ${uses.filter((t) => t.status === 'DENIED').length} declined`, inline: true },
        ...(member?.joinedTimestamp ? [{ name: 'In the server since', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>`, inline: true }] : []),
        ...(codes ? [{ name: 'Earned from recruiter codes', value: codes.slice(0, 300), inline: false }] : []),
        { name: 'Recent uses', value: recent.slice(0, 900), inline: false },
      );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`cm:rw:ok:${tx.id}`).setLabel('Approve').setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`cm:rw:no:${tx.id}`).setLabel('Decline').setEmoji('✖️').setStyle(ButtonStyle.Danger),
    );
    return { embeds: [embed], components: tx.status === 'PENDING' ? [row] : [], content: tx.status === 'PENDING' ? undefined : `Already ${tx.status.toLowerCase()}${tx.decidedBy ? ` by ${tx.decidedBy}` : ''}.` };
  },

  /** The message with "Use" buttons that staff post before an event. */
  panel(item: RewardItem, forEvent: string) {
    const embed = new EmbedBuilder().setColor(0x6366f1).setTitle(`${item.emoji} Use your ${item.name}`)
      .setDescription(`${forEvent ? `For **${forEvent}**.\n` : ''}Press **Use 1** to spend one, **Use more** to pick how many, or **My balance** to check what you have. ${item.claimApproval === 'STAFF' ? 'Staff confirm each use.' : 'It is taken from your balance at once.'}${item.description ? `\n\n${item.description}` : ''}`);
    const ev = encodeURIComponent(forEvent).slice(0, 60);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`cm:rw:use1:${item.id}|${ev}`.slice(0, 100)).setLabel('Use 1').setEmoji('🎯').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`cm:rw:usen:${item.id}|${ev}`.slice(0, 100)).setLabel('Use more').setEmoji('➕').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`cm:rw:bal:${item.id}`).setLabel('My balance').setEmoji('💰').setStyle(ButtonStyle.Secondary),
    );
    return { embeds: [embed], components: [row] };
  },

  /** Plain-text balance for Discord replies. */
  async describeBalances(communityId: string, memberId: string, rich = false) {
    const [items, txs] = await Promise.all([this.items(communityId), this.txs(communityId, { memberId })]);
    const bals = balancesFrom(txs);
    const lines = items.filter((i) => i.active || bals.some((b) => b.itemId === i.id)).map((i) => {
      const b = bals.find((x) => x.itemId === i.id);
      if (!b) return `${i.emoji} **${i.name}:** 0`;
      if (rich) { // reads like a sum: NAME: 1 available = (earned 0 + adjusted +1) − used 0
        const E = '\u001b', G = `${E}[2;32m`, B = `${E}[2;34m`, R = `${E}[2;31m`, Y = `${E}[2;33m`, W = `${E}[1;37m`, N = `${E}[0m`, D = `${E}[2;37m`;
        // short enough to stay on ONE line inside Discord's code box (no emoji, no brackets, no extra words)
        const adj = b.adjusted || 0;
        return `\`\`\`ansi\n${W}${i.name}: ${b.available}${N} ${D}=${N} ${G}earned ${b.earned - b.reversed}${N} ${D}${adj < 0 ? '−' : '+'}${N} ${B}adjusted ${Math.abs(adj) === adj ? '+' : ''}${adj < 0 ? Math.abs(adj) : adj}${N} ${D}−${N} ${R}used ${b.used}${N}${b.pending ? ` ${D}−${N} ${Y}${b.pending} waiting${N}` : ''}\n\`\`\``;
      }
      return `${i.emoji} **${i.name}: ${b.available} available** · earned ${b.earned - b.reversed}${b.adjusted ? ` · adjusted ${b.adjusted > 0 ? '+' : ''}${b.adjusted}` : ''} · used ${b.used}${b.pending ? ` · ${b.pending} waiting` : ''}`;
    });
    return lines;
  },
};
