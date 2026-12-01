import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { config } from '../../config.js';
import { HttpError } from '../../lib/http.js';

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
- If the photos are not of a sellable product, still return your best attempt and explain the problem in notes.`;

let client: Anthropic | null = null;

const claudeDraft: DraftGenerator = async ({ images, categories, hint }) => {
  client ??= new Anthropic();
  const content: Anthropic.Beta.BetaContentBlockParam[] = images.map((img) => ({
    type: 'image',
    source: { type: 'base64', media_type: img.mediaType, data: img.data.toString('base64') },
  }));
  content.push({
    type: 'text',
    text:
      `Categories (use one slug): ${categories.map((c) => `${c.slug} (${c.name})`).join(', ')}\n` +
      `Number of photos: ${images.length} (indexes 0-${images.length - 1})\n` +
      (hint ? `Note from the uploader: ${hint}\n` : '') +
      'Write the listing.',
  });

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
    if (message.stop_reason === 'refusal') {
      throw new HttpError(422, 'The AI could not describe these photos. Fill in the details yourself.', 'AI_REFUSED');
    }
    if (!message.parsed_output) throw new HttpError(502, 'The AI returned an incomplete draft. Try again.', 'AI_FAILED');
    return message.parsed_output;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new HttpError(503, 'The AI key was rejected. Check ANTHROPIC_API_KEY in apps/api/.env.', 'AI_AUTH');
    }
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'The AI is busy right now. Try again in a minute.', 'AI_RATE_LIMITED');
    if (e instanceof Anthropic.APIError) throw new HttpError(502, 'The AI service had a problem. Try again.', 'AI_FAILED');
    throw e;
  }
};

let testGenerator: DraftGenerator | null = null;
/** Tests swap in a fake generator so they never call the real API. */
export const setDraftGeneratorForTests = (g: DraftGenerator | null) => {
  testGenerator = g;
};

export const aiAvailable = () => Boolean(testGenerator) || config.ai.enabled;
export const generateDraft: DraftGenerator = (input) => (testGenerator ?? claudeDraft)(input);
