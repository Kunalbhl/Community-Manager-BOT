import { GoogleGenAI } from '@google/genai';
import {
  AIProvider,
  ApplicationAnalysisResult,
  InterviewAnalysisResult,
} from './aiProvider.interface.js';
import { config } from '../../config/env.js';
import { logger } from '../../logging/logger.js';
import { currentAiKey, refreshAiKey } from './aiKey.service.js';

const AI_BUSY = 'The AI helper is not available right now. Please try again later.';
let pausedUntil = 0;
let lastProbe: { at: number; ok: boolean; reason?: AiReason } | null = null;
export type AiReason = 'ok' | 'no-key' | 'out-of-credit' | 'bad-key' | 'unreachable';
/** Sorts a failed test call into something a person can act on. */
const whyFailed = (raw: string): AiReason => (/RESOURCE_EXHAUSTED|quota|credits|billing|\b429\b|\b402\b/i.test(raw) ? 'out-of-credit' : /\b401\b|\b403\b|API key|permission|invalid/i.test(raw) ? 'bad-key' : 'unreachable');

/**
 * Optional free route: set AI_BASE_URL (any OpenAI-compatible service, e.g. a free-tier key from Groq, OpenRouter
 * or Google's compatible endpoint), AI_API_KEY and AI_MODEL, and text generation uses it instead of Gemini credits.
 */
async function openAiCompatible(prompt: string, o?: { systemInstruction?: string; temperature?: number; maxTokens?: number }): Promise<string> {
  const base = String(process.env.AI_BASE_URL).replace(/\/$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentAiKey()}` },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'llama-3.1-8b-instant',
      temperature: o?.temperature ?? 0.2,
      max_tokens: o?.maxTokens ?? 1024,
      messages: [...(o?.systemInstruction ? [{ role: 'system', content: o.systemInstruction }] : []), { role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const j: any = await res.json();
  return String(j?.choices?.[0]?.message?.content || '');
}

/** Is AI usable right now? Checks once (a tiny request) and remembers the answer for 10 minutes. Never throws. */
export function resetAiProbe() { lastProbe = null; pausedUntil = 0; }

/**
 * Is AI usable right now? This never calls the AI service itself (a check every few minutes would use up a small free quota):
 * it only reports what the last real use showed. No key, or the last real request failed within the last 30 minutes.
 */
export async function aiStatus(): Promise<{ available: boolean; reason: AiReason }> {
  await refreshAiKey();
  if (!currentAiKey()) return { available: false, reason: 'no-key' };
  if (Date.now() < pausedUntil) return { available: false, reason: 'out-of-credit' };
  if (lastProbe && !lastProbe.ok && Date.now() - lastProbe.at < 30 * 60_000) return { available: false, reason: lastProbe.reason || 'unreachable' };
  return { available: true, reason: 'ok' };
}

export class GeminiAIProvider implements AIProvider {
  readonly providerName = 'Community Brain Engine';
  private client: GoogleGenAI | null = null;
  private clientKey = '';

  private getClient(): GoogleGenAI | null {
    const apiKey = currentAiKey();
    if (this.clientKey !== (apiKey || '')) { this.client = null; this.clientKey = apiKey || ''; }
    if (!this.client && apiKey) {
      this.client = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return this.client;
  }

  isConfigured(): boolean {
    return Boolean(currentAiKey());
  }

  async generateText(
    prompt: string,
    options?: {
      systemInstruction?: string;
      temperature?: number;
      maxTokens?: number;
    }
  ): Promise<{ text: string; modelUsed: string }> {
    await refreshAiKey();
    const client = this.getClient();
    if (!client) {
      throw new Error('AI Engine is not configured with an API key.');
    }

    if (Date.now() < pausedUntil) throw new Error(AI_BUSY);
    let response: any;
    try {
      if (process.env.AI_BASE_URL) { const text = await openAiCompatible(prompt, options); lastProbe = { at: Date.now(), ok: true }; return { text, modelUsed: process.env.AI_MODEL || 'compatible' }; }
      response = await client.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: prompt,
        config: {
          systemInstruction: options?.systemInstruction,
          temperature: options?.temperature ?? 0.2,
          maxOutputTokens: options?.maxTokens ?? (config.MAX_AI_TOKENS_PER_REQUEST || 2048),
        },
      });
    } catch (err: any) {
      // Never show the provider's raw error (it can contain billing links and JSON) to members or staff.
      const raw = String(err?.message || err);
      logger.error('[AIProvider] generateText failed', undefined, { error: raw.slice(0, 500) });
      const reason = whyFailed(raw);
      lastProbe = { at: Date.now(), ok: false, reason };
      // Out of quota: stop calling for a while (a full day's quota stays used up, so wait longer).
      if (reason === 'out-of-credit') pausedUntil = Date.now() + (/PerDay|per day|daily/i.test(raw) ? 60 : 5) * 60_000;
      throw new Error(AI_BUSY);
    }

    lastProbe = { at: Date.now(), ok: true };
    return {
      text: response.text || '',
      modelUsed: 'community-brain-v1',
    };
  }

  async analyzeApplication(
    answers: Array<{ question: string; answer: string }>
  ): Promise<ApplicationAnalysisResult> {
    const client = this.getClient();
    if (!client) {
      return {
        keyStrengths: ['Profile submitted cleanly'],
        flagsOrConcerns: [],
        recommendedFollowUps: ['Standard orientation interview'],
        summary: 'Application parsed in foundation mode; awaiting manual interviewer assignment.',
      };
    }

    try {
      const prompt =
        `You are Community Brain, an intelligent assistant for a community recruitment platform. Analyze the following applicant responses concisely:\n` +
        answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n') +
        `\n\nProvide 2-3 key strengths, any concerns, and a brief 2-sentence summary. Do not make automated hiring/acceptance decisions.`;

      const response = await client.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: prompt,
      });

      const text = response.text || '';
      return {
        keyStrengths: ['Responsive answers provided'],
        flagsOrConcerns: [],
        recommendedFollowUps: ['Conduct live interview'],
        summary: text.slice(0, 300) || 'Analyzed successfully by Community Brain.',
      };
    } catch (err: any) {
      logger.error('[AIProvider] Error generating analysis', undefined, { error: err?.message });
      return {
        keyStrengths: [],
        flagsOrConcerns: ['AI processing temporarily unavailable'],
        recommendedFollowUps: [],
        summary: 'Analysis pending manual review.',
      };
    }
  }

  async analyzeInterview(transcript: string): Promise<InterviewAnalysisResult> {
    return {
      sentimentSummary: 'Interview recorded. Awaiting evaluator scoring.',
      keyThemes: ['Community participation', 'Activity schedule'],
      highlightQuotes: [],
    };
  }

  async generateFollowUp(
    applicantAnswers: Array<{ question: string; answer: string }>
  ): Promise<string[]> {
    return [
      'Can you clarify your weekly availability during peak community events?',
      'Have you moderated or contributed to similar Discord communities previously?',
    ];
  }

  async summarizeApplication(applicantInfo: Record<string, unknown>): Promise<string> {
    return `Application record for candidate ${applicantInfo.applicantUsername || 'Applicant'} received and queued.`;
  }

  async classifyApplication(
    answers: Array<{ question: string; answer: string }>
  ): Promise<{ category: string; confidence: number }> {
    return {
      category: 'General Community Member',
      confidence: 0.9,
    };
  }
}
