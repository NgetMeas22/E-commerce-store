import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ApiError as GeminiApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';

/** SVG art kinds the storefront can draw; the AI picks one as the fallback illustration. */
export const ART_KINDS = [
  'tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts',
  'sneaker', 'runner', 'boot', 'tote', 'backpack', 'crossbody', 'watch', 'cap', 'beanie', 'sunglasses', 'belt',
] as const;

export const SIZE_SYSTEMS = {
  apparel: ['XS', 'S', 'M', 'L', 'XL'],
  waist: ['28', '30', '32', '34', '36'],
  shoes: ['39', '40', '41', '42', '43', '44', '45'],
  'one-size': ['One Size'],
} as const;

export type DraftInput = {
  images: { data: Buffer; mediaType: 'image/webp' }[];
  categories: { slug: string; name: string }[];
  hint?: string;
  /** Products already in the store, so the model can say when the photos look like one of them. */
  existingProducts?: { name: string; categorySlug: string }[];
};

function draftSchema(categorySlugs: string[]) {
  return z.object({
    name: z.string().describe('Short product name, 1-3 words, no brand, e.g. "Linen Shirt"'),
    description: z.string().describe('One or two sentences in the store voice'),
    categorySlug: categorySlugs.length ? z.enum(categorySlugs as [string, ...string[]]) : z.string(),
    art: z.enum(ART_KINDS).describe('Closest illustration kind, used when a photo is unavailable'),
    material: z.string().describe('Best guess at the material; empty string if you cannot tell'),
    details: z.array(z.string()).describe('3-4 short product facts, each under 40 characters'),
    sizeSystem: z.enum(Object.keys(SIZE_SYSTEMS) as [keyof typeof SIZE_SYSTEMS, ...(keyof typeof SIZE_SYSTEMS)[]]),
    colors: z
      .array(z.object({ name: z.string().describe('Store-friendly colour name, e.g. "Sand"'), hex: z.string().describe('#RRGGBB of the product itself, not the background') }))
      .describe('One entry per distinct colourway visible across the photos'),
    images: z
      .array(z.object({ index: z.number().int(), color: z.string().describe('Name from colors that this photo shows'), alt: z.string().describe('Concise alt text') }))
      .describe('One entry per photo, in the order given'),
    notes: z.string().describe('Anything the uploader should double-check (guesses, unclear details); empty string if none'),
  });
}

export type RawDraft = z.infer<ReturnType<typeof draftSchema>>;
export type DraftGenerator = (input: DraftInput) => Promise<RawDraft>;

const SYSTEM = `You write product listings for KRAMA, a calm, premium clothing and accessories store.
You receive photos of one product that a shop owner just uploaded. Fill in the listing so the owner only has to review it and set a price.

Voice: plain and specific, no hype, no emoji, no superlatives. Examples of KRAMA descriptions:
- "The tee everything else is built around. Mid-weight organic cotton with a clean crew neck that keeps its shape wash after wash."
- "A compact sling for phone, keys and wallet. Wear it across the body or on the shoulder."

Rules:
- Describe only what the photos show or what is a safe inference. Put any guess the owner should verify (material, fit, measurements) in notes.
- Never invent prices, brand names, certifications or care claims.
- If several photos show the same product in different colours, list each colourway once and tag each photo with its colour.
- Colour hex values must describe the product, not the background or lighting.
- If the photos are not of a sellable product, still return your best attempt and explain the problem in notes.
- Name the product by what it is, not its colour ("Oxford Shirt", not "Navy Oxford Shirt"); colours go in colors.
- You get a list of products already in the store. If the photos look like one of them (the same item, perhaps in a new colour), use that product's exact name and say so in notes, e.g. "Looks like the existing Oxford Shirt in a new colour."`;

/** Existing catalogue, grouped by category and capped, for the duplicate check. */
const catalogLines = (existing: NonNullable<DraftInput['existingProducts']>) => {
  const byCategory = new Map<string, string[]>();
  for (const p of existing) byCategory.set(p.categorySlug, [...(byCategory.get(p.categorySlug) ?? []), p.name]);
  return [...byCategory].map(([slug, names]) => `  ${slug}: ${names.join(', ')}`).join('\n');
};

const instructions = ({ images, categories, hint, existingProducts }: DraftInput) =>
  `Categories (use one slug): ${categories.map((c) => `${c.slug} (${c.name})`).join(', ')}\n` +
  `Number of photos: ${images.length} (indexes 0-${images.length - 1})\n` +
  (existingProducts?.length ? `Products already in the store:\n${catalogLines(existingProducts)}\n` : '') +
  (hint ? `Note from the uploader: ${hint}\n` : '') +
  'Write the listing.';

const keyRejected = () => new HttpError(503, `The AI key was rejected. Check ${config.ai.keyVar} in apps/api/.env.`, 'AI_AUTH');
const busy = () => new HttpError(429, 'The AI is busy right now. Try again in a minute.', 'AI_RATE_LIMITED');
const failed = () => new HttpError(502, 'The AI service had a problem. Try again.', 'AI_FAILED');
const refused = () => new HttpError(422, 'The AI could not describe these photos. Fill in the details yourself.', 'AI_REFUSED');

/* ---------- Claude ---------- */

let client: Anthropic | null = null;

const claudeDraft: DraftGenerator = async (input) => {
  const { images, categories } = input;
  client ??= new Anthropic({ apiKey: config.ai.key });
  const content: Anthropic.Beta.BetaContentBlockParam[] = images.map((img) => ({
    type: 'image',
    source: { type: 'base64', media_type: img.mediaType, data: img.data.toString('base64') },
  }));
  content.push({ type: 'text', text: instructions(input) });

  try {
    const message = await client.beta.messages.parse({
      model: config.ai.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: betaZodOutputFormat(draftSchema(categories.map((c) => c.slug))) },
      messages: [{ role: 'user', content }],
    });
    if (message.stop_reason === 'refusal') throw refused();
    if (!message.parsed_output) throw new HttpError(502, 'The AI returned an incomplete draft. Try again.', 'AI_FAILED');
    return message.parsed_output;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw keyRejected();
    if (e instanceof Anthropic.RateLimitError) throw busy();
    if (e instanceof Anthropic.APIError) throw failed();
    throw e;
  }
};

/* ---------- Gemini ---------- */

let gemini: GoogleGenAI | null = null;

/** JSON Schema for Gemini's structured output (same shape as Claude's; the reply is validated with zod either way). */
function geminiSchema(schema: ReturnType<typeof draftSchema>) {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
  return json;
}

/**
 * Models to try in order. Gemini often answers "503 high demand" for its newest models, and older ones
 * close to new users (404), so a busy or missing model hands over to the next one instead of failing.
 */
const GEMINI_FALLBACKS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

/**
 * A busy model often takes 15-45 s to say so, and every draft would wait it out again. So a model that
 * failed is skipped for a while, and the model that last answered is tried first for a while.
 */
const BUSY_COOLDOWN_MS = 5 * 60_000;
const GONE_COOLDOWN_MS = 60 * 60_000;
const STICKY_MS = 15 * 60_000;
const PER_MODEL_TIMEOUT_MS = 25_000;
const coolingUntil = new Map<string, number>();
let lastGood: { model: string; until: number } | null = null;

/** Models in the order to try now. Exported for tests. */
export function geminiModelOrder(now = Date.now()) {
  const sticky = lastGood && lastGood.until > now ? lastGood.model : null;
  const all = [...new Set([sticky, config.ai.model, ...GEMINI_FALLBACKS].filter((m): m is string => !!m))];
  const ready = all.filter((m) => (coolingUntil.get(m) ?? 0) <= now);
  // Everything cooling down: try them all anyway rather than fail without asking.
  return ready.length ? ready : all;
}
export function resetGeminiModelState() {
  coolingUntil.clear();
  lastGood = null;
}
/** Record how a model did: busy/gone models rest for a while, a good one is tried first for a while. */
export function markGeminiModel(model: string, outcome: 'good' | 'busy' | 'gone', now = Date.now()) {
  if (outcome === 'good') {
    coolingUntil.delete(model);
    lastGood = { model, until: now + STICKY_MS };
    return;
  }
  coolingUntil.set(model, now + (outcome === 'gone' ? GONE_COOLDOWN_MS : BUSY_COOLDOWN_MS));
  if (lastGood?.model === model) lastGood = null;
}

const geminiDraft: DraftGenerator = async (input) => {
  gemini ??= new GoogleGenAI({ apiKey: config.ai.key });
  const schema = draftSchema(input.categories.map((c) => c.slug));
  const parts = [...input.images.map((img) => ({ inlineData: { mimeType: img.mediaType, data: img.data.toString('base64') } })), { text: instructions(input) }];
  let lastError: unknown = null;

  for (const model of geminiModelOrder()) {
    const started = Date.now();
    try {
      const res = await gemini.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: 'application/json',
          responseJsonSchema: geminiSchema(schema),
          // Describing a product photo doesn't need long deliberation; keeps drafts quick.
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          // One attempt per model: moving to the next model beats waiting out retries on a busy one.
          httpOptions: { timeout: PER_MODEL_TIMEOUT_MS, retryOptions: { attempts: 1 } },
        },
      });
      if (res.promptFeedback?.blockReason || res.candidates?.[0]?.finishReason === 'SAFETY') throw refused();
      const parsed = schema.safeParse(JSON.parse(res.text ?? ''));
      if (!parsed.success) throw new HttpError(502, 'The AI returned an incomplete draft. Try again.', 'AI_FAILED');
      markGeminiModel(model, 'good');
      const ms = Date.now() - started;
      if (model !== config.ai.model) logger.info({ model, preferred: config.ai.model, ms }, 'Gemini draft served by a fallback model');
      else logger.debug({ model, ms }, 'Gemini draft');
      return parsed.data;
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e instanceof SyntaxError) throw new HttpError(502, 'The AI returned an incomplete draft. Try again.', 'AI_FAILED');
      const ms = Date.now() - started;
      if (e instanceof GeminiApiError) {
        if (e.status === 401 || e.status === 403 || (e.status === 400 && /api key/i.test(e.message))) throw keyRejected();
        // Busy, over quota for this model, gone, or erroring: rest it for a while and try the next model.
        if ([404, 429, 500, 502, 503, 504].includes(e.status)) {
          markGeminiModel(model, e.status === 404 ? 'gone' : 'busy');
          logger.info({ model, status: e.status, ms }, 'Gemini model unavailable, trying the next one');
          lastError = e;
          continue;
        }
        throw failed();
      }
      // Timeouts and network errors: try the next model too.
      markGeminiModel(model, 'busy');
      logger.info({ model, ms, err: e instanceof Error ? e.message : String(e) }, 'Gemini model timed out or failed, trying the next one');
      lastError = e;
    }
  }
  logger.warn({ err: lastError }, 'Every Gemini model failed');
  throw lastError instanceof GeminiApiError && lastError.status === 429 ? busy() : new HttpError(503, 'The AI is very busy right now. Try again in a minute.', 'AI_BUSY');
};

/* ---------- Choosing the provider ---------- */

let testGenerator: DraftGenerator | null = null;
/** Tests swap in a fake generator so they never call the real API. */
export const setDraftGeneratorForTests = (g: DraftGenerator | null) => {
  testGenerator = g;
};

export const aiAvailable = () => Boolean(testGenerator) || config.ai.enabled;
export const generateDraft: DraftGenerator = (input) => (testGenerator ?? (config.ai.provider === 'gemini' ? geminiDraft : claudeDraft))(input);
