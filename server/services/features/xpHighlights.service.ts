/**
 * Weekly / monthly XP highlights: a picture with the top members and their exact XP and level gains,
 * posted automatically (and on demand with /leaderboard). Drawn with @napi-rs/canvas, so it costs nothing.
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { INTER_BOLD_B64, INTER_REGULAR_B64 } from '../../assets/interFonts.js';
import { logger } from '../../logging/logger.js';
import { getFeatures, featuresRepository } from './featuresConfig.js';
import { levels } from './levels.service.js';

let fontsReady = false;
function fonts() {
  if (fontsReady) return;
  fontsReady = true;
  try { GlobalFonts.register(Buffer.from(INTER_BOLD_B64, 'base64'), 'CMBold'); GlobalFonts.register(Buffer.from(INTER_REGULAR_B64, 'base64'), 'CMRegular'); } catch { /* system fonts */ }
}

export interface HighlightRow { rank: number; name: string; avatarUrl?: string; gained: number; levelGained: number }
const fit = (ctx: any, text: string, max: number) => { let t = text; while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : `${t}…`; };
const safeUrl = (u?: string) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : undefined);
function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export async function renderHighlights(title: string, rows: HighlightRow[]): Promise<Buffer> {
  fonts();
  const W = 760, ROW = 58, TOP = 84, H = TOP + rows.length * (ROW + 8) + 18;
  const canvas = createCanvas(W, H);
  const ctx: any = canvas.getContext('2d');
  roundRect(ctx, 0, 0, W, H, 22); ctx.fillStyle = '#2b2d31'; ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '700 38px CMBold, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, 28, 56);
  const medal = ['#f4c430', '#a7adb8', '#cd7f32'];
  const avatars = await Promise.all(rows.map(async (r) => { const u = safeUrl(r.avatarUrl); if (!u) return null; try { return await loadImage(u); } catch { return null; } }));
  rows.forEach((r, i) => {
    const y = TOP + i * (ROW + 8);
    roundRect(ctx, 20, y, W - 40, ROW, 10); ctx.fillStyle = '#1e1f22'; ctx.fill();
    // avatar square
    const img = avatars[i];
    ctx.save(); roundRect(ctx, 20, y, ROW, ROW, 10); ctx.clip();
    if (img) ctx.drawImage(img, 20, y, ROW, ROW); else { ctx.fillStyle = '#5865f2'; ctx.fillRect(20, y, ROW, ROW); ctx.fillStyle = '#fff'; ctx.font = '700 28px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText((r.name || '?').charAt(0).toUpperCase(), 20 + ROW / 2, y + ROW / 2); }
    ctx.restore();
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = medal[i] || '#ffffff'; ctx.font = '700 24px CMBold, sans-serif';
    ctx.fillText(`#${r.rank}`, 92, y + ROW / 2 + 1);
    ctx.fillStyle = '#e8e9ec'; ctx.font = '400 22px CMRegular, sans-serif';
    ctx.fillText(fit(ctx, `•  @${r.name}`, 330), 150, y + ROW / 2 + 1);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff'; ctx.font = '700 22px CMBold, sans-serif';
    ctx.fillText(`LVL: +${r.levelGained}   XP: +${r.gained.toLocaleString('en-US')}`, W - 36, y + ROW / 2 + 1);
  });
  return canvas.toBuffer('image/png');
}

const dk = (d: Date) => d.toISOString().slice(0, 10);
const zoned = (tz: string) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23', day: 'numeric', weekday: 'short' }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value || '';
  return { hour: Number(g('hour')), day: Number(g('day')), weekday: g('weekday') };
};

export const xpHighlights = {
  /** The picture for a period. week = the last 7 days, month = the last 30 days (both end yesterday). */
  async build(communityId: string, guild: any, period: 'week' | 'month') {
    const days = period === 'week' ? 7 : 30;
    const to = dk(new Date(Date.now() - 86_400_000)), from = dk(new Date(Date.now() - days * 86_400_000));
    const board = await levels.xpBoard(communityId, from, to, 10);
    if (!board.length) return null;
    const rows: HighlightRow[] = [];
    for (const b of board) {
      const m: any = await guild.members.fetch(b.userId).catch(() => null);
      rows.push({ rank: b.rank, name: m?.displayName || b.username || b.userId, avatarUrl: m?.displayAvatarURL?.({ extension: 'png', size: 128 }), gained: b.gained, levelGained: b.levelGained });
    }
    const png = await renderHighlights(period === 'week' ? 'Weekly XP Highlights' : 'Monthly XP Highlights', rows);
    return { png, rows };
  },

  async post(communityId: string, guild: any, channel: any, period: 'week' | 'month') {
    const out = await this.build(communityId, guild, period);
    if (!out) return false;
    const { AttachmentBuilder } = await import('discord.js');
    await channel.send({ files: [new AttachmentBuilder(out.png, { name: `xp-${period}.png` })], allowedMentions: { parse: [] } });
    return true;
  },

  /** Runs every minute: posts on Monday (weekly) and on the 1st (monthly) at the chosen hour. */
  async tick(communityId: string, guild: any) {
    const f = await getFeatures(communityId);
    const h: any = (f.levels as any).highlights;
    if (!f.levels.enabled || !h?.channelId || (!h.weekly && !h.monthly)) return;
    const z = zoned(h.timezone || 'Asia/Kolkata');
    if (z.hour !== (Number.isFinite(h.hour) ? h.hour : 9)) return;
    const today = dk(new Date());
    const ch = guild.channels.cache.get(h.channelId);
    if (!ch?.send) return;
    const todo: ('week' | 'month')[] = [];
    if (h.weekly && z.weekday === 'Mon' && h.lastWeekly !== today) todo.push('week');
    if (h.monthly && z.day === 1 && h.lastMonthly !== today) todo.push('month');
    if (!todo.length) return;
    const stamp: any = { ...h };
    for (const p of todo) { stamp[p === 'week' ? 'lastWeekly' : 'lastMonthly'] = today; }
    await featuresRepository.update(communityId, { levels: { ...f.levels, highlights: stamp } } as any).catch(() => undefined);
    for (const p of todo) await this.post(communityId, guild, ch, p).catch((e: any) => logger.warn(`[XpHighlights] ${e?.message}`));
  },
};
