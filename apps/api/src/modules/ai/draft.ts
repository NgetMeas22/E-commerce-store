import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ApiError as GeminiApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';
import { logger } from '../../lib/logger.js';
import { LOOK_SLOTS } from '../looks/routes.js';

/** SVG art kinds the storefront can draw; the AI picks one as the fallback illustration. */
export const ART_KINDS = [
  'tee', 'ringer', 'polo', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts',
  'sneaker', 'runner', 'boot', 'tote', 'backpack', 'crossbody', 'watch', 'cap', 'beanie', 'sunglasses', 'belt', 'socks', 'scarf',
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
  /** A few saved listings from this store: the model copies their voice and length (owner edits to past drafts included). */
  examples?: { name: string; categorySlug: string; description: string; material: string | null; details: string[] }[];
  /** Colour names the store already uses, so new products reuse them and the shop's colour filter stays tidy. */
  palette?: { name: string; hex: string }[];
};

function draftSchema(categorySlugs: string[]) {
  return z.object({
    name: z.string().describe('1-3 words naming what the item is. No colour, no brand. e.g. "Oxford Shirt"'),
    description: z.string().describe('ONE plain sentence, 8-22 words: what it is, the key material or detail, how it wears'),
    categorySlug: categorySlugs.length ? z.enum(categorySlugs as [string, ...string[]]) : z.string(),
    art: z.enum(ART_KINDS).describe('Closest illustration kind, used when a photo is unavailable'),
    material: z.string().describe('1-3 words, e.g. "Cotton oxford"; empty string if you cannot tell'),
    details: z.array(z.string()).describe('Exactly 3 short facts, 2-5 words each, no full stops, e.g. "Button-down collar"'),
    sizeSystem: z.enum(Object.keys(SIZE_SYSTEMS) as [keyof typeof SIZE_SYSTEMS, ...(keyof typeof SIZE_SYSTEMS)[]]),
    slot: z.enum(LOOK_SLOTS).describe('Where it is worn in an outfit (see the slot rule)'),
    colors: z
      .array(z.object({ name: z.string().describe('Reuse a store colour name when the shade matches, else a simple common name, e.g. "Navy"'), hex: z.string().describe('#RRGGBB of the product itself, not the background') }))
      .describe('One entry per distinct colourway visible across the photos'),
    images: z
      .array(z.object({ index: z.number().int(), color: z.string().describe('Name from colors that this photo shows'), alt: z.string().describe('Short alt text, under 10 words') }))
      .describe('One entry per photo, in the order given'),
    notes: z.string().describe('At most one short sentence the owner should double-check; empty string if none'),
  });
}

export type RawDraft = z.infer<ReturnType<typeof draftSchema>>;
export type DraftGenerator = (input: DraftInput) => Promise<RawDraft>;

const SYSTEM = `You write product listings for KRAMA, a calm, premium clothing and accessories store.
You get photos of ONE product a shop owner just uploaded. Fill in the listing so the owner only reviews it and sets a price.

KEEP IT SHORT AND EASY TO SCAN
- name: 1-3 words naming what the item is. No colour, no brand. ("Oxford Shirt", "Chelsea Boot", "Canvas Tote")
- description: ONE sentence, 8-22 words. What it is, the key material or detail, how it wears.
- material: 1-3 words ("Cotton oxford", "Suede", "Recycled nylon"). Empty if you can't tell.
- details: exactly 3 facts, 2-5 words each, no full stops ("Button-down collar", "Single chest pocket", "Curved hem").
- notes: at most one short sentence to double-check. Empty if nothing.

BE ACCURATE
- Look closely before writing: collar and neckline, closures, pockets, cuffs, hem, seams, sole, hardware, texture.
- Use the precise item word: oxford vs poplin shirt, crew vs v-neck, hoodie vs sweatshirt, chino vs trouser, chelsea vs desert boot, tote vs shopper.
- Describe only what the photos show or a safe inference. Guesses about fabric, fit or measurements go in notes.
- Never invent prices, certifications, care claims or brand names. If a third-party logo or brand is visible, don't name it; write "Visible brand logo: check you can sell it." in notes.
- Colours describe the product, not the background, shadows or lighting. Reuse a name from the store's colour list when the shade matches; otherwise use a simple common name (Navy, Olive, Stone, Ecru). Hex must be the product's real colour.
- One colours entry per distinct colourway across the photos; tag every photo with its colour.
- sizeSystem: tops, knitwear, outerwear, joggers -> apparel; jeans, chinos, tailored trousers -> waist; shoes -> shoes; bags, watches, hats, sunglasses, belts -> one-size.
- slot: where it is worn in an outfit. head = hats, caps, beanies; eyes = glasses; neck = scarves, ties, necklaces; top = tees, shirts, polos, knitwear, hoodies; outer = jackets, coats, blazers, overshirts worn over a top; wrist = watches, bracelets; waist = belts; bottom = trousers, jeans, shorts, skirts; socks = socks, tights; shoes = all footwear; carry = bags.
- If the photos match a product already in the store (the same item, maybe a new colour), use that product's exact name and write "Looks like the existing <name> in a new colour." in notes.
- Match the voice and length of the store's example listings. No hype, no emoji, no superlatives or filler ("perfect", "ultimate", "elevate", "must-have", "effortless", "timeless", "staple", "versatile").
- If the photos are not of a sellable product, still return your best attempt and explain the problem in notes.`;

/** Existing catalogue, grouped by category and capped, for the duplicate check. */
const catalogLines = (existing: NonNullable<DraftInput['existingProducts']>) => {
  const byCategory = new Map<string, string[]>();
  for (const p of existing) byCategory.set(p.categorySlug, [...(byCategory.get(p.categorySlug) ?? []), p.name]);
  return [...byCategory].map(([slug, names]) => `  ${slug}: ${names.join(', ')}`).join('\n');
};

const exampleLines = (examples: NonNullable<DraftInput['examples']>) =>
  examples
    .map((e) => `  - ${e.name} (${e.categorySlug}): "${e.description}" | material: ${e.material || '-'} | details: ${e.details.slice(0, 3).join('; ')}`)
    .join('\n');

export const instructions = ({ images, categories, hint, existingProducts, examples, palette }: DraftInput) =>
  `Categories (use one slug): ${categories.map((c) => `${c.slug} (${c.name})`).join(', ')}\n` +
  `Number of photos: ${images.length} (indexes 0-${images.length - 1})\n` +
  (examples?.length ? `Saved listings from this store (copy this voice and length):\n${exampleLines(examples)}\n` : '') +
  (palette?.length ? `Store colour names: ${palette.map((c) => `${c.name} ${c.hex}`).join(', ')}\n` : '') +
  (existingProducts?.length ? `Products already in the store:\n${catalogLines(existingProducts)}\n` : '') +
  (hint ? `Note from the uploader (trust it over your guesses): ${hint}\n` : '') +
  'Write the listing. Keep it short.';

export const keyRejected = () => new HttpError(503, `The AI key was rejected. Check ${config.ai.keyVar} in apps/api/.env.`, 'AI_AUTH');
export const busy = () => new HttpError(429, 'The AI is busy right now. Try again in a minute.', 'AI_RATE_LIMITED');
export const failed = () => new HttpError(502, 'The AI service had a problem. Try again.', 'AI_FAILED');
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
  return geminiModelOrderFrom(config.ai.model, now);
}

/** The same order, starting from another preferred model (the Krama assistant has its own setting). */
export function geminiModelOrderFrom(preferred: string, now = Date.now()) {
  const sticky = lastGood && lastGood.until > now ? lastGood.model : null;
  const all = [...new Set([sticky, preferred, ...GEMINI_FALLBACKS].filter((m): m is string => !!m && !m.startsWith('claude')))];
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
