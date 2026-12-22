/**
 * Temporary roles: give a role for a set time (members picked one by one, or everyone who holds another role).
 * The bot removes it when the time is up. Grants are small rows; ended ones are deleted after 30 days.
 */
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';
import { guildFor } from './toolkitConfig.js';
import { activity, mentionNames } from '../activityLog.service.js';

export interface TempRoleDoc { id: string; communityId: string; userId: string; roleId: string; expiresAt: string; grantedBy: string; reason?: string; status: 'ACTIVE' | 'ENDED'; createdAt: string; endedAt?: string; endedHow?: string }
export const tempRolesRepository = new FirestoreRepository<TempRoleDoc>('temporaryRoles');

export const toMs = (amount: number, unit: string) => Math.max(1, amount) * (unit === 'minutes' ? 60_000 : unit === 'hours' ? 3_600_000 : 86_400_000);
const MAX_MS = 365 * 86_400_000;

export const tempRoles = {
  async list(communityId: string, activeOnly = true) {
    const rows = await tempRolesRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }, ...(activeOnly ? [{ field: 'status', operator: '==', value: 'ACTIVE' }] : [])] } as any);
    return rows.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  },

  /** Gives `roleId` to each member until `now + duration`. Giving it again extends the end time. */
  async grant(p: { communityId: string; userIds: string[]; roleId: string; ms: number; by: string; reason?: string; dm?: boolean }) {
    const guild: any = await guildFor(p.communityId);
    if (!guild) throw new Error('The bot is not connected to this server right now.');
    const role = guild.roles.cache.get(p.roleId);
    if (!role) throw new Error('That role no longer exists.');
    if (role.managed || role.id === guild.id) throw new Error('That role can’t be given by the bot.');
    const me = guild.members.me;
    if (me && role.position >= me.roles.highest.position) throw new Error(`The bot’s role must be above “${role.name}” to give it. Move the bot’s role up in Server settings → Roles.`);
    const ms = Math.min(p.ms, MAX_MS);
    const expiresAt = new Date(Date.now() + ms).toISOString();
    const done: string[] = [], failed: string[] = [];
    for (const userId of Array.from(new Set(p.userIds)).slice(0, 500)) {
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member || !(await member.roles.add(role.id, `Temporary role by ${p.by}${p.reason ? `: ${p.reason}` : ''}`).then(() => true).catch(() => false))) { failed.push(userId); continue; }
      const id = `${p.communityId}_${userId}_${role.id}`;
      const row: TempRoleDoc = { id, communityId: p.communityId, userId, roleId: role.id, expiresAt, grantedBy: p.by, reason: p.reason?.slice(0, 200), status: 'ACTIVE', createdAt: new Date().toISOString() };
      if (await tempRolesRepository.getById(id).catch(() => null)) await tempRolesRepository.update(id, { ...row, endedAt: undefined, endedHow: undefined } as any); else await tempRolesRepository.create(id, row);
      done.push(userId);
      if (p.dm !== false) await member.send(`🎭 You received the **${role.name}** role in **${guild.name}** until <t:${Math.floor(Date.parse(expiresAt) / 1000)}:f>.${p.reason ? `\nReason: ${p.reason}` : ''}`).catch(() => undefined);
    }
    activity.record({ communityId: p.communityId, source: 'DASHBOARD', actorId: p.by, area: 'Roles', summary: `Gave temporary role ${role.name} to ${done.length} member(s) until ${expiresAt.slice(0, 16).replace('T', ' ')} UTC${p.reason ? ` (${p.reason})` : ''}` });
    return { given: done.length, failed: failed.length, expiresAt };
  },

  async end(communityId: string, id: string, how = 'ended by staff') {
    const row = await tempRolesRepository.getById(id).catch(() => null);
    if (!row || row.communityId !== communityId || row.status !== 'ACTIVE') return false;
    const guild: any = await guildFor(communityId).catch(() => null);
    const member = guild ? await guild.members.fetch(row.userId).catch(() => null) : null;
    if (member) await member.roles.remove(row.roleId, `Temporary role ${how}`).catch(() => undefined);
    await tempRolesRepository.update(id, { status: 'ENDED', endedAt: new Date().toISOString(), endedHow: how } as any);
    return true;
  },

  async extend(communityId: string, id: string, ms: number) {
    const row = await tempRolesRepository.getById(id).catch(() => null);
    if (!row || row.communityId !== communityId || row.status !== 'ACTIVE') throw new Error('That grant is no longer active.');
    const next = new Date(Math.min(Date.parse(row.expiresAt) + ms, Date.now() + MAX_MS)).toISOString();
    await tempRolesRepository.update(id, { expiresAt: next } as any);
    return next;
  },

  /** Background: end what ran out, delete old history. */
  async sweep() {
    const now = Date.now();
    // Only "nothing active" is remembered, so a role that becomes due later is never missed: the time check happens here, not in the query.
    const due = (await tempRolesRepository.listForSweep({ where: [{ field: 'status', operator: '==', value: 'ACTIVE' }], limit: 500 } as any).catch(() => [] as TempRoleDoc[])).filter((r) => Date.parse(r.expiresAt) <= now);
    for (const r of due) {
      await this.end(r.communityId, r.id, 'time ran out').catch((e: any) => logger.warn(`[TempRoles] end failed: ${e?.message}`));
      const g: any = await guildFor(r.communityId).catch(() => null);
      activity.record({ communityId: r.communityId, source: 'BOT', actorId: 'BOT', area: 'Roles', summary: `Temporary role ended: ${mentionNames(g, `<@&${r.roleId}>`)} for ${mentionNames(g, `<@${r.userId}>`)} (time ran out)` });
    }
    if (Math.floor(now / 60_000) % 360 === 0) {
      const old = await tempRolesRepository.list({ where: [{ field: 'status', operator: '==', value: 'ENDED' }, { field: 'endedAt', operator: '<', value: new Date(now - 30 * 86_400_000).toISOString() }], limit: 300 } as any).catch(() => [] as TempRoleDoc[]);
      for (const r of old) await tempRolesRepository.delete(r.id).catch(() => undefined);
    }
  },
};
