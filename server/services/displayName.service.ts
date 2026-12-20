/**
 * One place that decides how a person is named: by their server nickname (default) or by their Discord account name.
 * The choice is a community setting (Settings -> General -> "Show people by"). Names the bot writes itself
 * (pictures, boards, logs, staff names) use this. A @mention is drawn by each person's own Discord app, so the bot cannot change it.
 */
import { communityConfigurationRepository } from '../repositories/index.js';
import { discordService } from '../integrations/discord/discord.service.js';

export type NameStyle = 'NICKNAME' | 'DISCORD';
const styles = new Map<string, { at: number; style: NameStyle }>();

/** Cheap and synchronous: returns the last known style and refreshes it in the background. */
export function nameStyleSync(communityId?: string): NameStyle {
  if (!communityId) return 'NICKNAME';
  const hit = styles.get(communityId);
  if (!hit || Date.now() - hit.at > 60_000) {
    styles.set(communityId, { at: Date.now(), style: hit?.style || 'NICKNAME' });
    Promise.resolve(communityConfigurationRepository.getById(communityId)).then((c: any) => {
      styles.set(communityId, { at: Date.now(), style: c?.generalExtra?.nameStyle === 'DISCORD' ? 'DISCORD' : 'NICKNAME' });
    }).catch(() => undefined);
  }
  return styles.get(communityId)!.style;
}

export function forgetNameStyle(communityId: string) { styles.delete(communityId); }

/** The name for a guild member (or a bare user): nickname -> account name, or account name only. */
export function nameOf(communityId: string | undefined, member: any, user?: any): string {
  const u = user || member?.user;
  const style = nameStyleSync(communityId);
  const account = u?.globalName || u?.username;
  if (style === 'DISCORD') return account || member?.displayName || 'Member';
  return member?.displayName || member?.nickname || account || 'Member';
}

/** Looks a person up in the bot's cached servers (no network). Falls back to their id. */
export function nameForId(communityId: string | undefined, userId: string): string {
  const client: any = (discordService as any).client;
  for (const g of Array.from((client?.guilds?.cache?.values?.() || []) as any[])) {
    const m = g.members?.cache?.get(userId);
    if (m) return nameOf(communityId, m);
  }
  const u = client?.users?.cache?.get(userId);
  return u ? nameOf(communityId, null, u) : userId;
}
