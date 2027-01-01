import { nameOf, pictureName } from '../displayName.service.js';
/**
 * Weekly / monthly XP highlights: a picture with the top members and their exact XP and level gains,
 * posted automatically (and on demand with /leaderboard). Drawn with @napi-rs/canvas, so it costs nothing.
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { INTER_BOLD_B64, INTER_REGULAR_B64 } from '../../assets/interFonts.js';
import { logger } from '../../logging/logger.js';
import { getFeatures, saveFeatures, featuresRepository, serverTimezone } from './featuresConfig.js';
import { levels } from './levels.service.js';

let fontsReady = false;
function fonts() {
  if (fontsReady) return;
  fontsReady = true;
  try { GlobalFonts.register(Buffer.from(INTER_BOLD_B64, 'base64'), 'CMBold'); GlobalFonts.register(Buffer.from(INTER_REGULAR_B64, 'base64'), 'CMRegular'); } catch { /* system fonts */ }
}

export interface HighlightRow { rank: number; name: string; avatarUrl?: string; gained: number; levelGained: number; levelNow?: number }
const fit = (ctx: any, text: string, max: number) => { let t = text; while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : `${t}…`; };
const safeUrl = (u?: string) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : undefined);
import { roundRect } from './levelCard.service.js';

export async function renderHighlights(title: string, rows: HighlightRow[], subtitle = '', allTime = false): Promise<Buffer> {
  fonts();
  // Compact list: one line per member (avatar, #rank, @name, LVL, XP), same idea as popular XP bots, in our dark style.
  const W = 760, ROW = 54, GAP = 7, TOP = 92, H = TOP + rows.length * (ROW + GAP) + 14;
  const S = 2; // drawn at double size so it stays sharp on phones and big screens
  const canvas = createCanvas(W * S, H * S);
  const ctx: any = canvas.getContext('2d'); ctx.scale(S, S);
  roundRect(ctx, 0, 0, W, H, 22);
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1d1f2b'); bg.addColorStop(1, '#14151d');
  ctx.fillStyle = bg; ctx.fill();
  ctx.save(); roundRect(ctx, 0, 0, W, H, 22); ctx.clip();
  const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 380); glow.addColorStop(0, 'rgba(124,140,255,0.22)'); glow.addColorStop(1, 'rgba(124,140,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H); ctx.restore();
  roundRect(ctx, 1.5, 1.5, W - 3, H - 3, 21); ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 3; ctx.stroke();

  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.font = '700 38px CMBold, sans-serif'; ctx.fillText(title, 28, 58);
  if (subtitle) { ctx.textAlign = 'right'; ctx.fillStyle = '#8c90a0'; ctx.font = '400 17px CMRegular, sans-serif'; ctx.fillText(subtitle, W - 28, 56); }

  const rankColor = ['#ffd24a', '#c5cad6', '#e08a3c'];
  const avatars = await Promise.all(rows.map(async (r) => { const u = safeUrl(r.avatarUrl); if (!u) return null; try { return await loadImage(u); } catch { return null; } }));
  rows.forEach((r, i) => {
    const y = TOP + i * (ROW + GAP), x = 18, w = W - 36, mid = y + ROW / 2;
    roundRect(ctx, x, y, w, ROW, 10); ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fill();
    // square avatar, full row height
    ctx.save(); roundRect(ctx, x, y, ROW, ROW, 10); ctx.clip();
    const img = avatars[i];
    if (img) ctx.drawImage(img, x, y, ROW, ROW); else { ctx.fillStyle = '#5865f2'; ctx.fillRect(x, y, ROW, ROW); ctx.fillStyle = '#fff'; ctx.font = '700 24px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText((r.name || '?').charAt(0).toUpperCase(), x + ROW / 2, mid + 1); }
    ctx.restore();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let cx = x + ROW + 16;
    ctx.font = '700 22px CMBold, sans-serif'; ctx.fillStyle = rankColor[i] || '#d7d9e0';
    const rk = `#${r.rank}`; ctx.fillText(rk, cx, mid + 1); cx += 58;
    const dot = (px: number) => { ctx.fillStyle = '#6e7385'; ctx.font = '700 20px CMBold, sans-serif'; ctx.fillText('•', px, mid + 1); return px + ctx.measureText('•').width + 12; };
    cx = dot(cx);
    // stats on the right, name takes the space that is left
    const stats = `${allTime ? `LVL: ${r.levelNow ?? 0}` : `LVL: +${r.levelGained}`}   XP: ${allTime ? '' : '+'}${r.gained.toLocaleString('en-US')}`;
    ctx.font = '700 20px CMBold, sans-serif'; const sw = ctx.measureText(stats).width;
    ctx.fillStyle = '#ffffff'; ctx.fillText(fit(ctx, `@${r.name}`, Math.max(120, x + w - 20 - sw - 30 - cx)), cx, mid + 1);
    ctx.textAlign = 'right'; ctx.fillStyle = '#b9bdf5'; ctx.fillText(stats, x + w - 18, mid + 1);
  });
  return canvas.toBuffer('image/png');
}

const dk = (d: Date) => d.toISOString().slice(0, 10);
const zoned = (tz: string) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23', day: 'numeric', weekday: 'short' }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value || '';
  return { hour: Number(g('hour')), day: Number(g('day')), weekday: g('weekday') };
};

const backfilled = new Set<string>();
const inFlight = new Set<string>();
export const lastStat = new Map<string, any>();
export const jobs = new Map<string, any>();
export const xpHighlights = {
  lastStat,
  /** The picture for a period. week = the last 7 days, month = the last 30 days (both end yesterday). */
  async build(communityId: string, guild: any, period: 'week' | 'month') {
    const days = period === 'week' ? 7 : 30;
    const to = dk(new Date()), from = dk(new Date(Date.now() - (days - 1) * 86_400_000)); // includes today
    // Always ranked by XP GAINED in the period, across every member of the server. Daily XP is only recorded from the day this
    // feature went live, so in the first days the picture says "counting since <date>" instead of pretending to cover the whole period.
    const gk = `${communityId}_${period}_${dk(new Date())}`;
    if (!backfilled.has(gk)) { backfilled.add(gk); lastStat.set(communityId, await this.backfill(communityId, guild, days).catch((e: any) => { logger.warn(`[XP highlights] backfill failed: ${e?.message}`); return { error: String(e?.message || e) }; })); }
    const since = await levels.trackingSince(communityId);
    const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const partial = !!since && since > from;
    // Only XP that has a date counts. XP from before daily tracking (or typed in by staff) is never shown as "gained this period",
    // otherwise the first picture shows each member's whole lifetime XP and a later one shows something else.
    const board = await levels.xpBoard(communityId, from, to, 10, false);
    if (!board.length) return null;
    const rows: HighlightRow[] = [];
    for (const b of board) {
      const m: any = await guild.members.fetch(b.userId).catch(() => null);
      rows.push({ rank: b.rank, name: pictureName(m ? nameOf(communityId, m) : b.username, m?.user?.globalName, m?.user?.username, b.username), avatarUrl: m?.displayAvatarURL?.({ extension: 'png', size: 256 }), gained: b.gained, levelGained: b.levelGained });
    }
    const png = await renderHighlights(period === 'week' ? 'Weekly XP Highlights' : 'Monthly XP Highlights', rows, `${fmt(from)} – ${fmt(to)}`);
    lastStat.set(communityId, { ...(lastStat.get(communityId) || {}), rows: rows.length, partial });
    return { png, rows, allTime: false };
  },

  /**
   * Daily XP was only stored from the day the feature went live. For the days before that, rebuild an estimate from the messages
   * people actually sent: the same rules as live XP (cooldown, no-XP channels), at the average XP per message.
   */
  async backfill(communityId: string, guild: any, days = 7) {
    const cfg = (await getFeatures(communityId)).levels;
    const since = (await levels.trackingSince(communityId)) || dk(new Date());
    const fromMs = Date.now() - (days - 1) * 86_400_000;
    const fromDay = dk(new Date(fromMs));
    const stat: any = { since, fromDay, channelsSeen: 0, channelsRead: 0, channelsNoAccess: 0, messages: 0, users: 0, changed: 0 };
    if (since <= fromDay) return stat;
    const startMs = Date.parse(fromDay + 'T00:00:00Z');
    const me = guild.members.me;
    const times = new Map<string, number[]>(); const names = new Map<string, string>();
    const deadline = Date.now() + 90_000;
    for (const ch of Array.from(guild.channels.cache.values()) as any[]) {
      if (![0, 5].includes(ch.type) || cfg.noXpChannelIds.includes(ch.id) || cfg.noXpChannelIds.includes(ch.parentId)) continue;
      stat.channelsSeen++;
      const perm = ch.permissionsFor?.(me);
      if (!perm?.has?.('ViewChannel') || !perm?.has?.('ReadMessageHistory')) { stat.channelsNoAccess++; continue; }
      stat.channelsRead++;
      let before: string | undefined;
      for (let page = 0; page < 40 && Date.now() < deadline; page++) {
        const batch: any = await ch.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
        if (!batch || !batch.size) break;
        let oldest = Infinity;
        for (const m of batch.values() as any) {
          oldest = Math.min(oldest, m.createdTimestamp); before = m.id; stat.messages++;
          if (m.createdTimestamp < startMs || m.author?.bot || m.webhookId) continue;
          if (cfg.noXpRoleIds.some((r: string) => m.member?.roles?.cache?.has(r))) continue;
          (times.get(m.author.id) || times.set(m.author.id, []).get(m.author.id)!).push(m.createdTimestamp);
          names.set(m.author.id, m.author.username);
        }
        if (oldest < startMs) break;
      }
    }
    const per = Math.round((Number(cfg.minXp) + Math.max(Number(cfg.maxXp), Number(cfg.minXp))) / 2);
    const out = new Map<string, Record<string, number>>();
    for (const [uid, ts] of times) {
      ts.sort((a, b) => a - b);
      let last = 0; const d: Record<string, number> = {};
      for (const t of ts) {
        if (t - last < cfg.cooldownSeconds * 1000) continue;
        last = t;
        const k = dk(new Date(t));
        if (k >= since) continue; // days that are already counted live
        d[k] = (d[k] || 0) + per;
      }
      if (Object.keys(d).length) out.set(uid, d);
    }
    stat.users = out.size;
    stat.changed = await levels.applyBackfill(communityId, out, (id) => names.get(id) || id);
    return stat;
  },

  /** Replaces the newest highlight picture the bot posted in the channel (or posts a new one if none is found). */
  async refreshLatest(communityId: string, guild: any, channel: any, period: 'week' | 'month') {
    backfilled.delete(`${communityId}_${period}_${dk(new Date())}`);
    const out = await this.build(communityId, guild, period);
    if (!out) return 'empty' as const;
    const { AttachmentBuilder } = await import('discord.js');
    const file = new AttachmentBuilder(out.png, { name: `xp-${period}-${Date.now().toString(36)}.png` });
    const me = guild.client?.user?.id;
    const recent: any = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    const old = recent && Array.from(recent.values() as any[]).find((m: any) => m.author?.id === me && m.attachments?.some?.((a: any) => /^xp-(week|month)(-[a-z0-9]+)?\.png$/.test(a.name || '')));
    await channel.send({ files: [file], allowedMentions: { parse: [] } });
    if (old) { await old.delete().catch(() => {}); return 'edited' as const; }
    return 'posted' as const;
  },

  async post(communityId: string, guild: any, channel: any, period: 'week' | 'month') {
    const out = await this.build(communityId, guild, period);
    if (!out) return false;
    const { AttachmentBuilder } = await import('discord.js');
    await channel.send({ files: [new AttachmentBuilder(out.png, { name: `xp-${period}.png` })], allowedMentions: { parse: [] } });
    return true;
  },

  /** Runs every minute: posts on Monday (weekly) and on the 1st (monthly) at the chosen hour. Each picture is posted once per day. */
  async tick(communityId: string, guild: any) {
    const f0 = await getFeatures(communityId);
    const h0: any = (f0.levels as any).highlights;
    if (!f0.levels.enabled || !h0?.channelId || (!h0.weekly && !h0.monthly)) return;
    const z = zoned(await serverTimezone(communityId));
    if (z.hour !== (Number.isFinite(h0.hour) ? h0.hour : 9)) return;
    const today = dk(new Date());
    const ch = guild.channels.cache.get(h0.channelId);
    if (!ch?.send) return;
    // Decide from the saved copy, not the 30-second memory copy.
    const f: any = await getFeatures(communityId, true);
    const h: any = f.levels?.highlights;
    const todo: ('week' | 'month')[] = [];
    if (h?.weekly && z.weekday === 'Mon' && h.lastWeekly !== today) todo.push('week');
    if (h?.monthly && z.day === 1 && h.lastMonthly !== today) todo.push('month');
    const mine = todo.filter((p) => { const k = `${communityId}|${p}|${today}`; if (inFlight.has(k)) return false; inFlight.add(k); return true; });
    if (!mine.length) return;
    try {
      // Claim: write a token, read it back. If another copy of the bot claimed at the same moment, only one token survives.
      const token = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
      const stamp: any = { ...h, claim: token };
      for (const p of mine) stamp[p === 'week' ? 'lastWeekly' : 'lastMonthly'] = today;
      await saveFeatures(communityId, { levels: { ...f.levels, highlights: stamp } } as any);
      await new Promise((r) => setTimeout(r, 1500));
      const back: any = (await getFeatures(communityId, true)).levels?.highlights;
      if (back?.claim !== token) return; // someone else is posting it
      for (const p of mine) {
        // Last guard: if the bot already put this picture in the channel today, never post another.
        if (await this.alreadyPosted(guild, ch, p)) continue;
        await this.post(communityId, guild, ch, p).catch((e: any) => logger.warn(`[XpHighlights] ${e?.message}`));
      }
    } finally {
      setTimeout(() => { for (const p of mine) inFlight.delete(`${communityId}|${p}|${today}`); }, 3 * 3600_000);
    }
  },

  /** True if this bot already posted that period's picture in the last 20 hours (survives restarts and a lost "posted" mark). */
  async alreadyPosted(guild: any, channel: any, period: 'week' | 'month') {
    try {
      const me = guild.client?.user?.id;
      const recent: any = await channel.messages.fetch({ limit: 100 });
      const since = Date.now() - 20 * 3600_000;
      const re = new RegExp(`^xp-${period}(-[a-z0-9]+)?\\.png$`);
      return Array.from(recent.values() as any[]).some((m: any) => m.author?.id === me && m.createdTimestamp > since && m.attachments?.some?.((a: any) => re.test(a.name || '')));
    } catch { return false; }
  },
};
