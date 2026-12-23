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

export interface WelcomeCardOptions { name: string; avatarUrl?: string; title?: string; subtitle?: string; bgColor?: string; accentColor?: string; textColor?: string; backgroundUrl?: string; backgroundData?: string }
export interface WelcomeCardSettings { enabled?: boolean; title?: string; subtitle?: string; bgColor?: string; accentColor?: string; textColor?: string; backgroundUrl?: string; backgroundData?: string }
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
  // A saved copy of the picture wins, so a link that later expires (Discord links do) cannot break the card.
  const back = o.backgroundData ? Buffer.from(o.backgroundData, 'base64') : safeUrl(o.backgroundUrl);
  if (back) {
    try {
      const img = await loadImage(back as any);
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


/** Downloads the background picture once and keeps a small copy (1000x360 JPEG, base64) so it never expires. Null when the link cannot be loaded. */
export async function packBackground(url?: string): Promise<string | null> {
  const u = safeUrl(url);
  if (!u) return null;
  try {
    const host = new URL(u).hostname;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/i.test(host) || !host.includes('.')) return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 12_000_000) return null;
    const img = await loadImage(buf);
    const W = 1000, H = 360;
    const c = createCanvas(W, H); const x: any = c.getContext('2d');
    const k = Math.max(W / img.width, H / img.height);
    x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    for (const q of [82, 65, 45]) { const out = c.toBuffer('image/jpeg', q); if (out.length < 350_000) return out.toString('base64'); }
    return null;
  } catch { return null; }
}

/** Re-draws the welcome pictures the bot already posted in the welcome channel (last 100 messages) with the current card settings. */
export async function refreshSentCards(communityId: string, channelId: string, card: any, memberNameOf: (m: any) => string): Promise<{ checked: number; updated: number }> {
  const { guildFor } = await import('./toolkit/toolkitConfig.js');
  const { AttachmentBuilder } = await import('discord.js');
  const guild: any = await guildFor(communityId);
  const ch: any = guild?.channels?.cache?.get(channelId) || await guild?.channels?.fetch(channelId).catch(() => null);
  if (!ch?.messages?.fetch) return { checked: 0, updated: 0 };
  const msgs: any = await ch.messages.fetch({ limit: 100 });
  const me = guild.client.user.id;
  let checked = 0, updated = 0;
  // Each picture shows the member's own number (their place in the join order), not today's member count.
  const all: any = await guild.members.fetch().catch(() => null);
  const order: string[] = all ? Array.from(all.values()).sort((a: any, b: any) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0)).map((x: any) => x.id) : [];
  const extra = all ? Math.max(0, (guild.memberCount || 0) - all.size) : 0;
  const numberOf = (id: string) => { const i = order.indexOf(id); return i >= 0 ? i + 1 + extra : guild.memberCount; };
  for (const m of msgs.values()) {
    if (m.author?.id !== me || !m.attachments?.some((a: any) => a.name === 'welcome.png')) continue;
    checked++;
    const uid = m.mentions?.users?.first()?.id; if (!uid) continue;
    const member = await guild.members.fetch(uid).catch(() => null); if (!member) continue;
    try {
      const name = memberNameOf(member);
      const v = { memberName: name, memberCount: numberOf(uid), communityName: guild.name };
      const data = await renderWelcomeCard({ name, avatarUrl: member.displayAvatarURL?.({ extension: 'png', size: 256 }), title: fillCard(card.title || DEFAULT_CARD.title, v), subtitle: fillCard(card.subtitle ?? DEFAULT_CARD.subtitle, v), bgColor: card.bgColor, accentColor: card.accentColor, textColor: card.textColor, backgroundUrl: card.backgroundUrl, backgroundData: card.backgroundData });
      await m.edit({ files: [new AttachmentBuilder(data, { name: 'welcome.png' })], attachments: [] });
      updated++;
    } catch { /* skip this one */ }
  }
  return { checked, updated };
}
