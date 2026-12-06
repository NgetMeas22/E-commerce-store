import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { body, query } from '../../lib/validate.js';
import { audit } from '../../lib/audit.js';
import { requirePermission } from '../../middleware/auth.js';
import { insightsReport } from './insights.js';

/** Krama insights in the back office (mounted at /api/admin/assistant): ratings and questions Krama couldn't answer. */
export const assistantInsightsRouter = Router();

assistantInsightsRouter.get('/report', requirePermission('reports:view'), async (req, res) => {
  const { days } = query(req, z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }));
  res.json(await insightsReport(days));
});

/** Mark gaps as fixed (all the copies of a topic at once) and thumbs-down answers as reviewed. */
assistantInsightsRouter.post('/resolve', requirePermission('reports:view'), async (req, res) => {
  const data = body(req, z.object({ gapIds: z.array(z.string().max(40)).max(500).default([]), feedbackIds: z.array(z.string().max(40)).max(100).default([]) }));
  const now = new Date();
  const [gaps, feedback] = await Promise.all([
    data.gapIds.length ? prisma.assistantGap.updateMany({ where: { id: { in: data.gapIds }, resolvedAt: null }, data: { resolvedAt: now } }) : { count: 0 },
    data.feedbackIds.length ? prisma.assistantFeedback.updateMany({ where: { id: { in: data.feedbackIds }, resolvedAt: null }, data: { resolvedAt: now } }) : { count: 0 },
  ]);
  if (gaps.count || feedback.count) {
    await audit(req, { action: 'assistant.insights_resolved', summary: `Krama insights: ${gaps.count} unanswered question(s) and ${feedback.count} rating(s) marked as handled`, metadata: { gapIds: data.gapIds, feedbackIds: data.feedbackIds } });
  }
  res.json({ gaps: gaps.count, feedback: feedback.count });
});
