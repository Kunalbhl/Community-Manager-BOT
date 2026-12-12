/**
 * Phone and desktop push for staff (Web Push). Staff install the dashboard as an app, allow notifications once,
 * and get a push for new applications, tickets and modmail, and security alerts, even when Discord is closed.
 * The VAPID keys are created once and kept in the database, so the website and the bot share them without setup.
 */
import webpush from 'web-push';
import { createHash } from 'crypto';
import { FirestoreRepository } from '../repositories/firestore.repository.js';
import { communityMemberAccessRepository } from '../repositories/index.js';
import { logger } from '../logging/logger.js';

export type PushKind = 'application' | 'ticket' | 'alert';
export const PUSH_KINDS: PushKind[] = ['application', 'ticket', 'alert'];
const ROLES: Record<PushKind, string[]> = {
  application: ['OWNER', 'CONTROLLER', 'RECRUITER', 'INTERVIEWER'],
  ticket: ['OWNER', 'CONTROLLER'],
  alert: ['OWNER', 'CONTROLLER'],
};

interface Sub { id: string; discordUserId: string; endpoint: string; p256dh: string; auth: string; kinds: PushKind[]; device?: string; createdAt: string }
interface Vapid { id: string; publicKey: string; privateKey: string }
const subs = new FirestoreRepository<Sub>('pushSubscriptions');
const vapidRepo = new FirestoreRepository<Vapid>('pushConfig');

let ready: Promise<string> | null = null;
function init(): Promise<string> {
  if (!ready) ready = (async () => {
    let v = await vapidRepo.getById('vapid').catch(() => null);
    if (!v) {
      const k = webpush.generateVAPIDKeys();
      v = await vapidRepo.create('vapid', { id: 'vapid', publicKey: k.publicKey, privateKey: k.privateKey } as any).catch(async () => (await vapidRepo.getById('vapid'))!);
    }
    webpush.setVapidDetails('mailto:support@chaloone.com', v!.publicKey, v!.privateKey);
    return v!.publicKey;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
const idOf = (endpoint: string) => createHash('sha1').update(endpoint).digest('hex');

async function deliver(list: Sub[], payload: { title: string; body: string; url?: string; tag?: string }): Promise<number> {
  await init();
  let ok = 0;
  await Promise.all(list.map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'high' }); ok++; }
    catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await subs.delete(s.id).catch(() => undefined);
      else logger.warn(`[Push] send failed: ${e?.statusCode || e?.message}`);
    }
  }));
  return ok;
}

export const pushService = {
  publicKey: () => init(),

  async subscribe(discordUserId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, device?: string, kinds?: PushKind[]) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Invalid subscription.');
    const id = idOf(sub.endpoint);
    const doc: Sub = { id, discordUserId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, kinds: (kinds || PUSH_KINDS).filter((k) => PUSH_KINDS.includes(k)), device: String(device || '').slice(0, 80), createdAt: new Date().toISOString() };
    const had = await subs.getById(id).catch(() => null);
    if (had) await subs.update(id, doc as any); else await subs.create(id, doc as any);
    return { id, kinds: doc.kinds };
  },

  async mine(discordUserId: string) {
    return (await subs.list({ where: [{ field: 'discordUserId', operator: '==', value: discordUserId }] })).map(({ id, kinds, device, createdAt }) => ({ id, kinds, device, createdAt }));
  },
  async setKinds(discordUserId: string, id: string, kinds: PushKind[]) {
    const s = await subs.getById(id).catch(() => null);
    if (!s || s.discordUserId !== discordUserId) throw new Error('Not found.');
    await subs.update(id, { kinds: kinds.filter((k) => PUSH_KINDS.includes(k)) } as any);
  },
  async remove(discordUserId: string, id: string) {
    const s = await subs.getById(id).catch(() => null);
    if (s && s.discordUserId === discordUserId) await subs.delete(id);
  },
  async testMe(discordUserId: string) {
    const mine = await subs.list({ where: [{ field: 'discordUserId', operator: '==', value: discordUserId }] });
    return deliver(mine, { title: 'Community Manager', body: 'Phone alerts work. You will get a push like this for new applications.', url: '/dashboard', tag: 'test' });
  },

  /** Tells every staff member of the community who chose this kind of alert. Never throws. */
  async toStaff(communityId: string, kind: PushKind, title: string, body: string, url = '/dashboard') {
    try {
      const people = (await communityMemberAccessRepository.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 500 } as any))
        .filter((m: any) => ROLES[kind].includes(String(m.role)));
      const ids = [...new Set(people.map((m: any) => m.discordUserId))];
      if (!ids.length) return 0;
      const all: Sub[] = [];
      for (let i = 0; i < ids.length; i += 10) {
        all.push(...await subs.list({ where: [{ field: 'discordUserId', operator: 'in', value: ids.slice(i, i + 10) }] } as any));
      }
      return await deliver(all.filter((s) => (s.kinds || PUSH_KINDS).includes(kind)), { title: title.slice(0, 80), body: body.replace(/<[@#&!]+\d+>/g, '').replace(/\*\*/g, '').slice(0, 180), url, tag: `${kind}-${communityId}` });
    } catch (e: any) { logger.warn(`[Push] toStaff: ${e?.message}`); return 0; }
  },
};
