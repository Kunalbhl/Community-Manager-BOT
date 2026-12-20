/**
 * Level-up picture: avatar, "Level-up!" and the old and new level ("6 • 7"), drawn with @napi-rs/canvas
 * (same bundled fonts as the welcome picture, so it works on a bare server and costs nothing).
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

function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export async function renderLevelCard(o: { name: string; avatarUrl?: string; from: number; to: number }): Promise<Buffer> {
  fonts();
  const W = 640, H = 200;
  const canvas = createCanvas(W, H);
  const ctx: any = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 0, 0, W, H, 28); ctx.fillStyle = '#1f2127'; ctx.fill();
  roundRect(ctx, 0, 0, W, H, 28); ctx.strokeStyle = '#2f323a'; ctx.lineWidth = 3; ctx.stroke();
  // avatar
  const cx = 105, cy = H / 2, r = 70;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  let drawn = false;
  const av = safeUrl(o.avatarUrl);
  if (av) { try { const img = await loadImage(av); ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); drawn = true; } catch { /* initial */ } }
  if (!drawn) {
    ctx.fillStyle = '#5865f2'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = '#fff'; ctx.font = '700 70px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((o.name || '?').trim().charAt(0).toUpperCase(), cx, cy + 3);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r + 2, 0, Math.PI * 2); ctx.strokeStyle = '#3b3f48'; ctx.lineWidth = 4; ctx.stroke();
  // text, centred in the space right of the avatar
  const tx = 175 + (W - 175 - 24) / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#ffffff';
  ctx.font = '700 64px CMBold, sans-serif';
  ctx.fillText('Level-up!', tx, 98);
  ctx.font = '700 46px CMBold, sans-serif';
  ctx.fillStyle = '#c9ccd3';
  ctx.fillText(`${o.from}  •  ${o.to}`, tx, 158);
  return canvas.toBuffer('image/png');
}
