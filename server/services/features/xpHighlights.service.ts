import { nameOf, pictureName } from '../displayName.service.js';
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

export interface HighlightRow { rank: number; name: string; avatarUrl?: string; gained: number; levelGained: number; levelNow?: number }
const fit = (ctx: any, text: string, max: number) => { let t = text; while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : `${t}…`; };
const safeUrl = (u?: string) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : undefined);
import { roundRect } from './levelCard.service.js';

export async function renderHighlights(title: string, rows: HighlightRow[], subtitle = '', allTime = false): Promise<Buffer> {
  fonts();
  const W = 820, ROW = 64, GAP = 10, TOP = 118, H = TOP + rows.length * (ROW + GAP) + 24;
  const canvas = createCanvas(W, H);
  const ctx: any = canvas.getContext('2d');
  roundRect(ctx, 0, 0, W, H, 28);
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1d1f2b'); bg.addColorStop(1, '#14151d');
  ctx.fillStyle = bg; ctx.fill();
  ctx.save(); roundRect(ctx, 0, 0, W, H, 28); ctx.clip();
  const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 420); glow.addColorStop(0, 'rgba(124,140,255,0.25)'); glow.addColorStop(1, 'rgba(124,140,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H); ctx.restore();
  roundRect(ctx, 1.5, 1.5, W - 3, H - 3, 27); ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 3; ctx.stroke();

  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.font = '700 40px CMBold, sans-serif'; ctx.fillText(`🏆 ${title}`.replace('🏆 ', ''), 36, 62);
  ctx.fillStyle = '#9aa3ff'; ctx.font = '700 18px CMBold, sans-serif'; ctx.fillText(allTime ? 'TOP MEMBERS BY TOTAL XP' : 'TOP MEMBERS BY XP EARNED', 36, 92);
  if (subtitle) { ctx.textAlign = 'right'; ctx.fillStyle = '#8c90a0'; ctx.font = '400 18px CMRegular, sans-serif'; ctx.fillText(subtitle, W - 36, 92); }

  const medal: [string, string][] = [['#ffd86b', '#f4a62a'], ['#e3e7ee', '#a4adbd'], ['#e6a56b', '#b8672b']];
  const maxGain = Math.max(1, ...rows.map((r) => r.gained));
  const avatars = await Promise.all(rows.map(async (r) => { const u = safeUrl(r.avatarUrl); if (!u) return null; try { return await loadImage(u); } catch { return null; } }));
  rows.forEach((r, i) => {
    const y = TOP + i * (ROW + GAP), x = 24, w = W - 48, mid = y + ROW / 2;
    roundRect(ctx, x, y, w, ROW, 16); ctx.fillStyle = i < 3 ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.04)'; ctx.fill();
    // XP bar behind the row, relative to the leader
    ctx.save(); roundRect(ctx, x, y, w, ROW, 16); ctx.clip();
    const bar = ctx.createLinearGradient(x, 0, x + w, 0); bar.addColorStop(0, 'rgba(124,140,255,0.22)'); bar.addColorStop(1, 'rgba(192,132,252,0.05)');
    ctx.fillStyle = bar; ctx.fillRect(x, y, w * (r.gained / maxGain), ROW); ctx.restore();
    // rank badge
    const bxr = x + 34;
    ctx.beginPath(); ctx.arc(bxr, mid, 21, 0, Math.PI * 2);
    if (i < 3) { const g = ctx.createLinearGradient(bxr - 21, mid - 21, bxr + 21, mid + 21); g.addColorStop(0, medal[i][0]); g.addColorStop(1, medal[i][1]); ctx.fillStyle = g; } else ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.fillStyle = i < 3 ? '#1b1c24' : '#d7d9e0'; ctx.font = '700 22px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(r.rank), bxr, mid + 1);
    // avatar
    const ax = x + 82, ar = 22;
    ctx.save(); ctx.beginPath(); ctx.arc(ax + ar, mid, ar, 0, Math.PI * 2); ctx.clip();
    const img = avatars[i];
    if (img) ctx.drawImage(img, ax, mid - ar, ar * 2, ar * 2); else { ctx.fillStyle = '#5865f2'; ctx.fillRect(ax, mid - ar, ar * 2, ar * 2); ctx.fillStyle = '#fff'; ctx.font = '700 22px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.fillText((r.name || '?').charAt(0).toUpperCase(), ax + ar, mid + 1); }
    ctx.restore();
    // name
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = '700 22px CMBold, sans-serif';
    ctx.fillText(fit(ctx, r.name, 300), ax + ar * 2 + 16, mid + 1);
    // level chip and XP
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff'; ctx.font = '700 24px CMBold, sans-serif';
    const xpText = allTime ? `${r.gained.toLocaleString('en-US')} XP` : `+${r.gained.toLocaleString('en-US')} XP`;
    ctx.fillText(xpText, x + w - 20, mid + 1);
    const xw = ctx.measureText(xpText).width;
    const chip = allTime ? `LVL ${r.levelNow ?? 0}` : `LVL +${r.levelGained}`;
    ctx.font = '700 16px CMBold, sans-serif'; const cw = ctx.measureText(chip).width + 22;
    const cxr = x + w - 20 - xw - 18;
    roundRect(ctx, cxr - cw, mid - 14, cw, 28, 14); ctx.fillStyle = !allTime && r.levelGained > 0 ? 'rgba(124,230,160,0.2)' : 'rgba(255,255,255,0.08)'; ctx.fill();
    ctx.fillStyle = !allTime && r.levelGained > 0 ? '#8df0b0' : '#a0a5b8'; ctx.textAlign = 'center'; ctx.fillText(chip, cxr - cw / 2, mid + 1);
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
    // Always ranked by XP GAINED in the period, across every member of the server. Daily XP is only recorded from the day this
    // feature went live, so in the first days the picture says "counting since <date>" instead of pretending to cover the whole period.
    const since = await levels.trackingSince(communityId);
    const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const board = await levels.xpBoard(communityId, from, to, 10);
    if (!board.length) return null;
    const rows: HighlightRow[] = [];
    for (const b of board) {
      const m: any = await guild.members.fetch(b.userId).catch(() => null);
      rows.push({ rank: b.rank, name: pictureName(m ? nameOf(communityId, m) : b.username, m?.user?.globalName, m?.user?.username, b.username), avatarUrl: m?.displayAvatarURL?.({ extension: 'png', size: 128 }), gained: b.gained, levelGained: b.levelGained });
    }
    const partial = !!since && since > from;
    const png = await renderHighlights(period === 'week' ? 'Weekly XP Highlights' : 'Monthly XP Highlights', rows, partial ? `Counting since ${fmt(since!)}` : `${fmt(from)} – ${fmt(to)}`);
    return { png, rows, allTime: false };
  },

  /** Replaces the newest highlight picture the bot posted in the channel (or posts a new one if none is found). */
  async refreshLatest(communityId: string, guild: any, channel: any, period: 'week' | 'month') {
    const out = await this.build(communityId, guild, period);
    if (!out) return 'empty' as const;
    const { AttachmentBuilder } = await import('discord.js');
    const file = new AttachmentBuilder(out.png, { name: `xp-${period}.png` });
    const me = guild.client?.user?.id;
    const recent: any = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    const old = recent && Array.from(recent.values() as any[]).find((m: any) => m.author?.id === me && m.attachments?.some?.((a: any) => /^xp-(week|month)\.png$/.test(a.name || '')));
    if (old) { await old.edit({ files: [file], attachments: [], allowedMentions: { parse: [] } }); return 'edited' as const; }
    await channel.send({ files: [file], allowedMentions: { parse: [] } });
    return 'posted' as const;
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
