/**
 * Multi-language: members choose their language with /language, and the bot's private messages to them
 * (welcome, buddy, check-in, ticket notices) are translated for them. /translate translates any text for the member.
 * Translation uses the server's AI provider and is cached. Config at toolkit key `languages`.
 */
import { getToolkit, saveToolkit } from './toolkitConfig.js';
import { FirestoreRepository } from '../../repositories/firestore.repository.js';
import { logger } from '../../logging/logger.js';

export const LANGS: Record<string, string> = { en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', ar: 'Arabic', ru: 'Russian', id: 'Indonesian', tr: 'Turkish', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', it: 'Italian', nl: 'Dutch', pl: 'Polish', vi: 'Vietnamese', fil: 'Filipino', bn: 'Bengali', ur: 'Urdu' };
export interface LangConfig { enabled: boolean; defaultLang: string; offered: string[] }
export const memberLangs = new FirestoreRepository<{ id: string; communityId: string; userId: string; lang: string; updatedAt: string }>('memberLanguages');
const cache = new Map<string, string>();

export async function getLang(communityId: string): Promise<LangConfig> {
  const l: any = ((await getToolkit(communityId)) as any).languages || {};
  const offered = (Array.isArray(l.offered) ? l.offered : ['en', 'hi', 'es', 'fr', 'de', 'pt']).filter((k: string) => LANGS[k]);
  return { enabled: Boolean(l.enabled), defaultLang: LANGS[l.defaultLang] ? l.defaultLang : 'en', offered: offered.length ? offered : ['en'] };
}
export async function saveLang(communityId: string, l: LangConfig) { await saveToolkit(communityId, { languages: l } as any); }
export async function memberLang(communityId: string, userId: string): Promise<string | null> {
  const d = await memberLangs.getById(`${communityId}_${userId}`).catch(() => null); return d?.lang || null;
}
export async function setMemberLang(communityId: string, userId: string, lang: string) {
  await memberLangs.upsert({ id: `${communityId}_${userId}`, communityId, userId, lang, updatedAt: new Date().toISOString() } as any);
}

export async function translate(text: string, lang: string): Promise<string> {
  const name = LANGS[lang]; if (!name || !text.trim()) return text;
  const key = `${lang}:${text}`; const hit = cache.get(key); if (hit) return hit;
  const { AIEngine } = await import('../ai/aiEngine.js'); const p = AIEngine.getActiveProvider();
  if (!p || !p.isConfigured()) throw new Error('Translation needs the AI key to be set up for this bot.');
  const r = await p.generateText(text.slice(0, 1800), { systemInstruction: `Translate the user's message into ${name}. Keep emojis, line breaks, @mentions, links and **bold** exactly. Reply with only the translation.`, temperature: 0.1, maxTokens: 1200 });
  const out = r.text.trim(); if (cache.size > 500) cache.clear(); cache.set(key, out); return out;
}

/** The text for this member: translated when they chose another language, with the original kept below it. Never throws. */
export async function localize(communityId: string, userId: string, text: string): Promise<string> {
  try {
    const cfg = await getLang(communityId); if (!cfg.enabled) return text;
    const lang = await memberLang(communityId, userId); if (!lang || lang === cfg.defaultLang) return text;
    const tr = await translate(text, lang); return tr && tr !== text ? `${tr}\n\n*${text}*`.slice(0, 1990) : text;
  } catch (e: any) { logger.warn(`[Language] ${e?.message}`); return text; }
}
export async function stats(communityId: string) {
  const all = await memberLangs.list({ where: [{ field: 'communityId', operator: '==', value: communityId }], limit: 5000 } as any).catch(() => [] as any[]);
  const c: Record<string, number> = {}; for (const m of all) c[m.lang] = (c[m.lang] || 0) + 1;
  return Object.entries(c).map(([k, n]) => ({ lang: k, name: LANGS[k] || k, members: n })).sort((a, b) => b.members - a.members);
}
