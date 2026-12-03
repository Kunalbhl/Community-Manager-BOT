/**
 * Welcome picture: the new member's avatar in a ring, "<name> just joined the server" and "Member #N".
 * Drawn with @napi-rs/canvas (prebuilt, no system libraries). Fonts are bundled so it also works on a bare server.
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { INTER_BOLD_B64, INTER_REGULAR_B64 } from '../assets/interFonts.js';

let fontsReady = false;
function fonts() {
  if (fontsReady) return;
  fontsReady = true;
  try { GlobalFonts.register(Buffer.from(INTER_BOLD_B64, 'base64'), 'CMBold'); GlobalFonts.register(Buffer.from(INTER_REGULAR_B64, 'base64'), 'CMRegular'); } catch { /* falls back to system fonts */ }
}

export interface WelcomeCardOptions { name: string; avatarUrl?: string; title?: string; subtitle?: string; bgColor?: string; accentColor?: string; textColor?: string; backgroundUrl?: string }
export interface WelcomeCardSettings { enabled?: boolean; title?: string; subtitle?: string; bgColor?: string; accentColor?: string; textColor?: string; backgroundUrl?: string }
export const DEFAULT_CARD = { title: '{{memberName}} just joined the server', subtitle: 'Member #{{memberCount}}', bgColor: '#0b0d12', accentColor: '#ffffff', textColor: '#ffffff' };

const hex = (v: string | undefined, d: string) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? (v as string) : d);
const fit = (ctx: any, text: string, max: number) => { let t = text; while (t.length > 3 && ctx.measureText(t).width > max) t = t.slice(0, -2); return t === text ? t : `${t}…`; };
const safeUrl = (u?: string) => (u && /^https:\/\/[^\s]+$/i.test(u) ? u : undefined);

export async function renderWelcomeCard(o: WelcomeCardOptions): Promise<Buffer> {
  fonts();
  const W = 1000, H = 360;
  const canvas = createCanvas(W, H);
  const ctx: any = canvas.getContext('2d');
  const bg = hex(o.bgColor, DEFAULT_CARD.bgColor), accent = hex(o.accentColor, DEFAULT_CARD.accentColor), text = hex(o.textColor, DEFAULT_CARD.textColor);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const back = safeUrl(o.backgroundUrl);
  if (back) {
    try {
      const img = await loadImage(back);
      const k = Math.max(W / img.width, H / img.height);
      ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, H); // keeps the text readable on any picture
    } catch { /* plain colour */ }
  }
  // avatar with a ring
  const cx = W / 2, cy = 120, r = 82;
  ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  let drawn = false;
  const av = safeUrl(o.avatarUrl);
  if (av) { try { const img = await loadImage(av); ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2); drawn = true; } catch { /* initial instead */ } }
  if (!drawn) {
    ctx.fillStyle = '#5865f2'; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 84px CMBold, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((o.name || '?').trim().charAt(0).toUpperCase(), cx, cy + 4);
  }
  ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = text;
  ctx.font = '700 40px CMBold, sans-serif';
  ctx.fillText(fit(ctx, o.title || '', W - 80), cx, 262);
  ctx.globalAlpha = 0.75; ctx.font = '400 28px CMRegular, sans-serif';
  ctx.fillText(fit(ctx, o.subtitle || '', W - 80), cx, 310);
  ctx.globalAlpha = 1;
  return canvas.toBuffer('image/png');
}

/** Fills {{memberName}} / {{memberCount}} / {{communityName}} in the card texts. */
export const fillCard = (t: string, v: { memberName?: string; memberCount?: number | string; communityName?: string }) =>
  t.replace(/\{\{memberName\}\}/g, v.memberName || '').replace(/\{\{memberCount\}\}/g, v.memberCount != null ? String(v.memberCount) : '').replace(/\{\{communityName\}\}/g, v.communityName || '');
