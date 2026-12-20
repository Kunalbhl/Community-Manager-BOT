import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { config } from '../../config/env.js';
import { logger } from '../../logging/logger.js';
import { platformSettingsRepository } from '../../repositories/index.js';

/**
 * The AI key can be saved from the dashboard (Platform Owner only), so nobody needs server access.
 * It is stored encrypted in the database. A key set on the server (environment) is the fallback.
 */
const DOC_ID = 'setting_ai_key';
let saved: { key?: string; updatedAt?: string; loadedAt: number } = { loadedAt: 0 };
const envKey = (config.AI_API_KEY || config.GEMINI_API_KEY || '') as string;

function secret(): Buffer {
  return crypto.scryptSync(String(config.SESSION_SECRET || 'community-manager'), 'cm-ai-key-v1', 32);
}
function enc(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), body.toString('base64')].join('.');
}
function dec(blob: string): string | undefined {
  try {
    const [iv, tag, body] = blob.split('.').map((p) => Buffer.from(p, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', secret(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  } catch { return undefined; }
}

function apply(key: string | undefined) {
  const k = key || envKey || undefined;
  (config as any).AI_API_KEY = k;
  (config as any).GEMINI_API_KEY = k;
}

/** Reload the saved key (at most every 30 seconds). Safe to call often. */
export async function refreshAiKey(force = false): Promise<void> {
  if (!force && Date.now() - saved.loadedAt < 30_000) return;
  try {
    const doc: any = await platformSettingsRepository.getById(DOC_ID);
    const key = doc?.value?.enc ? dec(doc.value.enc) : undefined;
    saved = { key, updatedAt: doc?.value?.updatedAt, loadedAt: Date.now() };
    apply(key);
  } catch (err) {
    saved.loadedAt = Date.now();
    logger.warn(`[AiKey] could not load saved key: ${(err as Error).message}`);
  }
}

export function currentAiKey(): string | undefined {
  return saved.key || envKey || undefined;
}

export async function aiKeyInfo() {
  await refreshAiKey(true);
  const k = currentAiKey();
  return {
    configured: Boolean(k),
    source: saved.key ? 'dashboard' : envKey ? 'server' : 'none',
    last4: k ? k.slice(-4) : null,
    updatedAt: saved.updatedAt || null,
  };
}

/** Tries the key with one tiny request. Returns a plain-language problem, or null if it works. */
export async function testAiKey(key: string): Promise<string | null> {
  try {
    if (process.env.AI_BASE_URL) {
      const base = String(process.env.AI_BASE_URL).replace(/\/$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: process.env.AI_MODEL || 'llama-3.1-8b-instant', max_tokens: 5, messages: [{ role: 'user', content: 'Reply with ok.' }] }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      return null;
    }
    const client = new GoogleGenAI({ apiKey: key });
    await client.models.generateContent({ model: 'gemini-3.6-flash', contents: 'Reply with the word ok.', config: { maxOutputTokens: 5 } });
    return null;
  } catch (err: any) {
    const raw = String(err?.message || err);
    if (/API key not valid|API_KEY_INVALID|401|403|PERMISSION_DENIED|invalid/i.test(raw)) return 'That key was not accepted. Check that you copied all of it.';
    if (/RESOURCE_EXHAUSTED|quota|429|402|billing|credits/i.test(raw)) return 'That key has no free quota or credit left. Use a key from a free project (no billing).';
    return 'Could not reach the AI service to test the key. Please try again in a minute.';
  }
}

export async function saveAiKey(key: string): Promise<void> {
  const now = new Date().toISOString();
  const data: any = { id: DOC_ID, key: 'AI_KEY', value: { enc: enc(key), updatedAt: now }, updatedAt: now };
  if (await platformSettingsRepository.getById(DOC_ID)) await platformSettingsRepository.update(DOC_ID, data);
  else await platformSettingsRepository.create(data);
  saved = { key, updatedAt: now, loadedAt: Date.now() };
  apply(key);
}

export async function clearAiKey(): Promise<void> {
  const doc = await platformSettingsRepository.getById(DOC_ID);
  if (doc) await platformSettingsRepository.update(DOC_ID, { value: { updatedAt: new Date().toISOString() } } as any);
  saved = { loadedAt: Date.now() };
  apply(undefined);
}
