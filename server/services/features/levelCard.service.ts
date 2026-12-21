/**
 * Level-up picture: avatar with a glowing ring, "LEVEL UP!", the old and new level and a progress bar to the next level.
 * Drawn with @napi-rs/canvas (bundled fonts, no system libraries, no cost).
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { INTER_BOLD_B64, INTER_REGULAR_B64 } from '../../assets/interFonts.js';

let fontsReady = false;
function fonts() {
  if (fontsReady) return;
  fontsReady = true;
  try { GlobalFonts.register(Buffer.from(INTER_BOLD_B64, 'base64'), 'CMBold'); GlobalFonts.register(Buffer.from(INTER_REGULAR_B64, 'base64'), 'CMRegular'); } catch { /* system fonts */ }
}

const safeUrl = (u?: string) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : undefined);
const fit = (ctx: any, text: string, max: number) => { let t = text; while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : `${t}…`; };

export function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export interface LevelCardOptions { name: string; avatarUrl?: string; from: number; to: number; xpInto?: number; xpNeeded?: number; totalXp?: number }

export async function renderLevelCard(o: LevelCardOptions): Promise<Buffer> {
  fonts();
  const W = 760, H = 240;
  const S = 2; // drawn at double size so it stays sharp on phones and big screens
  const canvas = createCanvas(W * S, H * S);
  const ctx: any = canvas.getContext('2d'); ctx.scale(S, S);
  // card with a soft diagonal gradient and a thin border
  roundRect(ctx, 0, 0, W, H, 30);
  const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#1b1d29'); bg.addColorStop(1, '#14151d');
  ctx.fillStyle = bg; ctx.fill();
  ctx.save(); roundRect(ctx, 0, 0, W, H, 30); ctx.clip();
  const glow = ctx.createRadialGradient(120, 120, 10, 120, 120, 260); glow.addColorStop(0, 'rgba(124,140,255,0.28)'); glow.addColorStop(1, 'rgba(124,140,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  roundRect(ctx, 1.5, 1.5, W - 3, H - 3, 29); ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 3; ctx.stroke();

  // avatar with a gradient ring
  const cx = 122, cy = H / 2, r = 78;
  const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r); ring.addColorStop(0, '#7c8cff'); ring.addColorStop(1, '#c084fc');
  ctx.beginPath(); ctx.arc(cx, cy, r + 8, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, r + 3, 0, Math.PI * 2); ctx.fillStyle = '#14151d'; ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  let drawn = false;
  const av = safeUrl(o.avatarUrl);
  if (av) { try { const img = await loadImage(av); ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); drawn = true; } catch { /* initial */ } }
  if (!drawn) { ctx.fillStyle = '#5865f2'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2); ctx.fillStyle = '#fff'; ctx.font = '700 76px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText((o.name || '?').trim().charAt(0).toUpperCase(), cx, cy + 3); }
  ctx.restore();
  // level badge on the avatar
  const bx = cx + r - 12, by = cy + r - 12;
  ctx.beginPath(); ctx.arc(bx, by, 28, 0, Math.PI * 2); ctx.fillStyle = ring; ctx.fill();
  ctx.beginPath(); ctx.arc(bx, by, 24, 0, Math.PI * 2); ctx.fillStyle = '#14151d'; ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${String(o.to).length > 2 ? 20 : 26}px CMBold, sans-serif`; ctx.fillText(String(o.to), bx, by + 1);

  // text block
  const left = 238, right = W - 40;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#9aa3ff'; ctx.font = '700 20px CMBold, sans-serif';
  ctx.fillText('L E V E L   U P', left, 64);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 40px CMBold, sans-serif';
  ctx.fillText(fit(ctx, o.name || 'Member', right - left), left, 112);
  // old → new level
  ctx.font = '700 34px CMBold, sans-serif'; ctx.fillStyle = '#8c90a0';
  ctx.fillText(`Level ${o.from}`, left, 160);
  const w1 = ctx.measureText(`Level ${o.from}`).width;
  ctx.fillStyle = '#7c8cff'; ctx.fillText('→', left + w1 + 16, 160);
  ctx.fillStyle = '#ffffff'; ctx.fillText(`Level ${o.to}`, left + w1 + 56, 160);

  // progress to the next level
  if (o.xpNeeded && o.xpNeeded > 0) {
    const pct = Math.max(0, Math.min(1, (o.xpInto || 0) / o.xpNeeded));
    const px = left, py = 184, pw = right - left, ph = 16;
    roundRect(ctx, px, py, pw, ph, 8); ctx.fillStyle = 'rgba(255,255,255,0.09)'; ctx.fill();
    if (pct > 0) { const g = ctx.createLinearGradient(px, 0, px + pw, 0); g.addColorStop(0, '#7c8cff'); g.addColorStop(1, '#c084fc'); roundRect(ctx, px, py, Math.max(ph, pw * pct), ph, 8); ctx.fillStyle = g; ctx.fill(); }
    ctx.fillStyle = '#9aa0b4'; ctx.font = '400 17px CMRegular, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(`${(o.xpInto || 0).toLocaleString('en-US')} / ${o.xpNeeded.toLocaleString('en-US')} XP to level ${o.to + 1}`, right, py + 42);
  }
  return canvas.toBuffer('image/png');
}
