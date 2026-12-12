/**
 * Scam and phishing shield. Looks at every link in a message and flags:
 *  - domains on a public, daily-refreshed list of known Discord/Steam/crypto scam sites,
 *  - look-alikes of Discord and Steam (discorcl.com, dlscord-gift.xyz, steamcommunlty.com),
 *  - "free nitro / gift / airdrop" style names on cheap throw-away endings,
 *  - punycode (xn--) look-alike addresses.
 * Official Discord and Steam addresses are always safe. Only the link text is inspected.
 */
import { logger } from '../../logging/logger.js';

const LIST_URL = 'https://raw.githubusercontent.com/nikolaischunk/discord-phishing-links/main/domain-list.json';
const REFRESH_MS = 24 * 3600_000;
let blocked = new Set<string>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

const OFFICIAL = ['discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.media', 'discordstatus.com', 'discord.new', 'discord.gift', 'dis.gd', 'discord.dev', 'steampowered.com', 'steamcommunity.com', 'steamstatic.com', 'steam.com', 'valvesoftware.com', 'steamchina.com', 'store.steampowered.com'];
const BRANDS = ['discord', 'discordapp', 'steamcommunity', 'steampowered', 'nitro'];
const SPAM_TLDS = new Set(['xyz', 'click', 'top', 'ru', 'gq', 'tk', 'ml', 'cf', 'ga', 'live', 'club', 'icu', 'site', 'online', 'shop', 'buzz', 'cyou', 'rest', 'monster', 'lol', 'link', 'fun', 'cc', 'pw']);
const BAIT_A = /(nitro|gift|airdrop|giveaway|free|steam|discord|csgo|skins?|promo|reward)/;
const BAIT_B = /(nitro|gift|free|promo|claim|drop|giveaway|reward|bonus|trade|verify|boost)/;
const URL_RE = /\bhttps?:\/\/[^\s<>)]+|\bwww\.[^\s<>)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:xyz|click|top|ru|gq|tk|ml|cf|ga|live|club|icu|site|online|shop|buzz|cyou|rest|monster|link|fun|pw)(?:\/[^\s<>)]*)?/gi;

const hostOf = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const base = (h: string) => { const p = h.split('.'); return p.length <= 2 ? h : (/^(co|com|org|net|gov|ac)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? p.slice(-3) : p.slice(-2)).join('.'); };
const isOfficial = (h: string) => OFFICIAL.some((o) => h === o || h.endsWith(`.${o}`));

function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

async function refresh() {
  if (loading) return loading;
  loading = (async () => {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15_000);
      const r = await fetch(LIST_URL, { signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j: any = await r.json();
      const list: string[] = Array.isArray(j?.domains) ? j.domains : [];
      if (list.length > 100) { blocked = new Set(list.map((d) => String(d).toLowerCase())); logger.info(`[ScamShield] loaded ${blocked.size} scam domains`); }
    } catch (e: any) { logger.warn(`[ScamShield] list refresh failed: ${e?.message}`); }
    loadedAt = Date.now(); loading = null;
  })();
  return loading;
}

export const scamShield = {
  /** Returns the reason when the text holds a scam link, otherwise null. */
  async inspect(text: string, extraAllowed: string[] = []): Promise<{ host: string; why: string } | null> {
    if (!text) return null;
    if (Date.now() - loadedAt > REFRESH_MS) await refresh();
    for (const raw of text.match(URL_RE) || []) {
      const host = hostOf(raw);
      if (!host || isOfficial(host) || extraAllowed.some((d) => host === d || host.endsWith(`.${d}`))) continue;
      const b = base(host);
      if (blocked.has(host) || blocked.has(b)) return { host, why: 'on the list of known scam sites' };
      if (host.includes('xn--')) return { host, why: 'uses look-alike (punycode) characters' };
      const parts = b.split('.'); const name = parts[0]; const tld = parts[parts.length - 1];
      for (const brand of BRANDS) {
        const near = name.includes(brand) || (name.length >= 5 && lev(name.replace(/-/g, ''), brand) <= 2);
        if (near && (SPAM_TLDS.has(tld) || name !== brand || tld !== 'com')) return { host, why: `pretends to be ${brand === 'nitro' ? 'Discord Nitro' : brand.startsWith('steam') ? 'Steam' : 'Discord'}` };
      }
      if (BAIT_A.test(name) && BAIT_B.test(name) && (SPAM_TLDS.has(tld) || name.includes('-'))) return { host, why: 'looks like a fake free gift or Nitro page' };
    }
    return null;
  },
};
