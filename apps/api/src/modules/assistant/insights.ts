import type { FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';

/**
 * What Krama learns about itself: ratings on its answers and questions it couldn't answer ("gaps"). The back office
 * shows them in a report (Krama insights) so the team can fill missing policies, products or help.
 * Nothing that identifies a person is stored: emails, phone numbers, order numbers and long digit runs are removed.
 */

export type InsightScope = 'store' | 'admin';

/** Remove details that identify people (or their money) before anything Krama hears is stored. */
export function scrub(text: string, max = 600) {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\bKR-[A-Z0-9]{5,}\b/gi, '[order]')
    .replace(/(?:\+|\b)855[\s-]?\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}\b/g, '[phone]')
    .replace(/\b0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}\b/g, '[phone]')
    .replace(/\b(?:\d[\s-]?){9,}\b/g, '[number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/* ---------- Gaps ---------- */

export const GAP_REASONS = ['policy_missing', 'product_missing', 'not_supported', 'data_missing', 'other'] as const;

export const NOTE_GAP_DECLARATION: FunctionDeclaration = {
  name: 'note_gap',
  description:
    'Call once when you cannot answer because the information is missing: a policy that is not published, a product or size the store does not carry, a feature that does not exist, data the tools do not return. Summarise the question in a few plain English words, with no names, emails, phone numbers or order numbers. The team reviews these to improve the store. Still answer the person honestly.',
  parametersJsonSchema: {
    type: 'object',
    properties: {
      topic: { type: 'string', description: 'A few English words, e.g. "return policy for sale items", "kids sizes", "delivery to Siem Reap"' },
      reason: { type: 'string', enum: [...GAP_REASONS] },
    },
    required: ['topic', 'reason'],
  },
};

export const noteGapSchema = z.object({ topic: z.string().trim().min(3).max(120), reason: z.enum(GAP_REASONS).default('other') });

/** Store a gap (once per topic per hour, so one confused visitor doesn't fill the report). */
export async function recordGap(scope: InsightScope, locale: string, raw: unknown) {
  const parsed = noteGapSchema.safeParse(raw ?? {});
  if (!parsed.success) return { error: 'Give a short topic (3-120 characters) and a reason.' };
  const topic = scrub(parsed.data.topic, 120).toLowerCase();
  if (topic.length < 3) return { error: 'Give a short topic without personal details.' };
  const recent = await prisma.assistantGap.findFirst({ where: { scope, topic, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } }, select: { id: true } });
  if (!recent) await prisma.assistantGap.create({ data: { scope, topic, reason: parsed.data.reason, locale } });
  return { noted: true };
}

/* ---------- Ratings ---------- */

export const feedbackSchema = z.object({
  scope: z.enum(['store', 'admin']),
  rating: z.union([z.literal(1), z.literal(-1)]),
  locale: z.enum(['km', 'en']).default('km'),
  question: z.string().max(2000).optional(),
  answer: z.string().max(4000).optional(),
  tools: z.array(z.string().max(40)).max(20).default([]),
});

/** A thumbs-down keeps the (scrubbed) question and answer so the team can see what went wrong; a thumbs-up keeps no text. */
export async function recordFeedback(data: z.infer<typeof feedbackSchema>) {
  const down = data.rating === -1;
  await prisma.assistantFeedback.create({
    data: {
      scope: data.scope,
      rating: data.rating,
      locale: data.locale,
      tools: data.tools,
      question: down && data.question ? scrub(data.question, 600) : null,
      answer: down && data.answer ? scrub(data.answer, 1200) : null,
    },
  });
}

/* ---------- Report ---------- */

/** Ratings and gaps over the last `days`, for the back office. */
export async function insightsReport(days: number) {
  const since = new Date(Date.now() - days * 86400_000);
  const [ratings, downs, gaps] = await Promise.all([
    prisma.assistantFeedback.groupBy({ by: ['scope', 'rating'], where: { createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.assistantFeedback.findMany({ where: { rating: -1, resolvedAt: null, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 40 }),
    prisma.assistantGap.findMany({ where: { resolvedAt: null, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 500 }),
  ]);
  const count = (scope: InsightScope | null, rating: number) =>
    ratings.filter((r) => (scope ? r.scope === scope : true) && r.rating === rating).reduce((n, r) => n + r._count._all, 0);

  // The same topic asked several times is one line with a count, most asked first.
  const grouped = new Map<string, { topic: string; scope: string; reason: string; count: number; last: Date; ids: string[] }>();
  for (const g of gaps) {
    const key = `${g.scope}:${g.topic}`;
    const row = grouped.get(key) ?? { topic: g.topic, scope: g.scope, reason: g.reason, count: 0, last: g.createdAt, ids: [] };
    row.count += 1;
    row.ids.push(g.id);
    if (g.createdAt > row.last) row.last = g.createdAt;
    grouped.set(key, row);
  }

  return {
    days,
    ratings: {
      up: count(null, 1),
      down: count(null, -1),
      store: { up: count('store', 1), down: count('store', -1) },
      admin: { up: count('admin', 1), down: count('admin', -1) },
    },
    gaps: [...grouped.values()].sort((a, b) => b.count - a.count || +b.last - +a.last).slice(0, 50),
    gapTotal: gaps.length,
    downs: downs.map((d) => ({ id: d.id, scope: d.scope, question: d.question, answer: d.answer, locale: d.locale, tools: d.tools, createdAt: d.createdAt })),
  };
}
