import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ApiError as GeminiApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { busy, failed, geminiModelOrder, keyRejected, markGeminiModel } from './draft.js';
import { clip } from './tidy.js';

/**
 * Names for an outfit (ឈុត) from the pieces in it: three ideas with a one-line mood each, in English or Khmer.
 * Text only (no photos), so it is quick and cheap. The owner picks one or types their own.
 */
export type LookNameInput = {
  pieces: { name: string; color: string; slot: string; category?: string }[];
  language: 'en' | 'km';
  /** Outfit names the store already uses, so ideas don't repeat them. */
  taken: string[];
  /** The owner's own idea, to build on. */
  current?: string;
  /** Saved outfits from this store: the model copies their voice, length and how they relate pieces to the mood. */
  examples?: { name: string; mood: string; pieces: string[] }[];
};

const schema = z.object({
  suggestions: z
    .array(
      z.object({
        name: z.string().describe('2-4 words: the moment, place or occasion the outfit is for'),
        mood: z.string().describe('One short line, 5-12 words, about how the pieces work together'),
      }),
    )
    .describe('Exactly 3 different ideas'),
});
export type RawLookNames = z.infer<typeof schema>;
export type LookNamer = (input: LookNameInput) => Promise<RawLookNames>;
export type LookName = { name: string; mood: string };

const SYSTEM = `You name outfits for KRAMA, a calm, premium clothing store. An outfit is a set of pieces worn together; it is shown on the home page under "Try the look".
Give 3 different ideas. Each has:
- name: 2-4 words naming the moment, place or occasion the outfit is for. Plain and evocative. Examples: "Studio Day", "Gallery Opening", "Weekend Market", "City Commute", "Rainy Season", "Late Dinner".
- mood: one short line, 5-12 words, on how the pieces work together. Mention a real piece or material from the list. Examples: "Linen on linen for the hottest mornings.", "Soft merino, sharp trouser, quiet boot."
Rules
- Make the 3 ideas feel different (time of day, place, weather, occasion).
- Fit the pieces: don't suggest a beach for a wool coat or a wedding for a hoodie.
- Never reuse a name the store already uses.
- The mood may mention ONLY pieces from the list given. Never invent a jacket, coat, shoe or fabric that is not listed. If a material is unknown, describe the cut or colour instead.
- Match the voice and length of the store's saved outfits.
- No hype, emoji, brand names, prices or filler words (perfect, ultimate, elevate, effortless, timeless, must-have, vibe).`;

const KHMER = `Write the name and mood in natural, modern Khmer, the way a Cambodian shop writes, not a word-for-word translation. Use Khmer words for pieces and materials.
Khmer examples: name "ថ្ងៃធ្វើការក្នុងស្ទូឌីយោ", "ផ្សារចុងសប្តាហ៍", "រដូវវស្សា", "អាហារពេលយប់"; mood "ក្រណាត់លីនិនទាំងឈុត សម្រាប់ព្រឹកដែលក្តៅបំផុត។"`;

export const lookNamePrompt = ({ pieces, language, taken, current, examples }: LookNameInput) =>
  (examples?.length ? `Saved outfits from this store (copy this voice):\n${examples.map((e) => `  - "${e.name}": "${e.mood}" (${e.pieces.join(', ')})`).join('\n')}\n` : '') +
  `Pieces in the outfit:\n${pieces.map((p) => `- ${p.slot}: ${p.name}${p.color ? ` (${p.color})` : ''}${p.category ? ` [${p.category}]` : ''}`).join('\n')}\n` +
  (taken.length ? `Outfit names the store already uses: ${taken.join(', ')}\n` : '') +
  (current ? `The owner's own idea (build on it): ${current}\n` : '') +
  (language === 'km' ? `${KHMER}\n` : 'Write in English.\n') +
  'Give 3 ideas.';

const QUOTES = /^["'“”‘’]+|["'“”‘’]+$/g;

/** Short, unique, not already used, at most three. */
export function tidyLookNames(raw: RawLookNames, taken: string[]): LookName[] {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  const out: LookName[] = [];
  for (const s of raw.suggestions) {
    const name = clip(s.name.trim().replace(QUOTES, '').replace(/[.។]+$/, ''), 60);
    const mood = clip(s.mood.trim().replace(QUOTES, ''), 160);
    if (name.length < 2 || used.has(name.toLowerCase())) continue;
    used.add(name.toLowerCase());
    out.push({ name, mood });
    if (out.length === 3) break;
  }
  return out;
}

const refused = () => new HttpError(422, 'The AI could not name this outfit. Type a name yourself.', 'AI_REFUSED');

/* ---------- Claude ---------- */

let client: Anthropic | null = null;

const claudeNames: LookNamer = async (input) => {
  client ??= new Anthropic({ apiKey: config.ai.key });
  try {
    const message = await client.beta.messages.parse({
      model: config.ai.model,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'low', format: betaZodOutputFormat(schema) },
      messages: [{ role: 'user', content: lookNamePrompt(input) }],
    });
    if (message.stop_reason === 'refusal') throw refused();
    if (!message.parsed_output) throw failed();
    return message.parsed_output;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw keyRejected();
    if (e instanceof Anthropic.RateLimitError) throw busy();
    if (e instanceof Anthropic.APIError) throw failed();
    throw e;
  }
};

/* ---------- Gemini (same model order and cool-downs as product drafts) ---------- */

let gemini: GoogleGenAI | null = null;
const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;

const geminiNames: LookNamer = async (input) => {
  gemini ??= new GoogleGenAI({ apiKey: config.ai.key });
  let lastError: unknown = null;
  for (const model of geminiModelOrder()) {
    try {
      const res = await gemini.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: lookNamePrompt(input) }] }],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: 'application/json',
          responseJsonSchema: jsonSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          httpOptions: { timeout: 20_000, retryOptions: { attempts: 1 } },
        },
      });
      if (res.promptFeedback?.blockReason || res.candidates?.[0]?.finishReason === 'SAFETY') throw refused();
      const parsed = schema.safeParse(JSON.parse(res.text ?? ''));
      if (!parsed.success) throw failed();
      markGeminiModel(model, 'good');
      return parsed.data;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof SyntaxError) throw failed();
      if (e instanceof GeminiApiError) {
        if (e.status === 401 || e.status === 403 || (e.status === 400 && /api key/i.test(e.message))) throw keyRejected();
        if (![404, 429, 500, 502, 503, 504].includes(e.status)) throw failed();
        markGeminiModel(model, e.status === 404 ? 'gone' : 'busy');
      } else markGeminiModel(model, 'busy');
      logger.info({ model, err: e instanceof Error ? e.message : String(e) }, 'Gemini model unavailable for outfit names, trying the next one');
      lastError = e;
    }
  }
  logger.warn({ err: lastError }, 'Every Gemini model failed (outfit names)');
  throw busy();
};

/* ---------- Choosing the provider ---------- */

let testNamer: LookNamer | null = null;
/** Tests swap in a fake so they never call the real API. */
export const setLookNamerForTests = (n: LookNamer | null) => {
  testNamer = n;
};

export const lookNamesAvailable = () => Boolean(testNamer) || config.ai.enabled;

export async function suggestLookNames(input: LookNameInput): Promise<LookName[]> {
  const raw = await (testNamer ?? (config.ai.provider === 'gemini' ? geminiNames : claudeNames))(input);
  return tidyLookNames(raw, input.taken);
}
