import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { body } from '../../lib/validate.js';
import { HttpError } from '../../lib/http.js';
import { can } from '../../lib/permissions.js';
import { requirePermission } from '../../middleware/auth.js';
import { ASSISTANT_NAME, assistantAvailable, reply } from './agent.js';
import { adminReply } from './admin-agent.js';
import { feedbackSchema, recordFeedback } from './insights.js';

/**
 * Krama, the assistant.
 * - POST /chat: customers (read-only: products, sizes, outfits, their orders, store facts).
 * - POST /admin/chat: the KRAMA team, with tools limited to their role; changes come back as proposals they confirm.
 * - POST /feedback: a thumbs up or down on an answer.
 * Conversations are not stored: the browser keeps them and sends the last few turns with each message. Only metadata
 * (tools used, timing) is logged; a thumbs-down keeps that one question and answer, with personal details removed.
 */
export const assistantRouter = Router();

const tooMany = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });
const perMinute = rateLimit({
  windowMs: 60_000,
  limit: config.isTest ? 1000 : 12,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: tooMany(`You're sending messages to ${ASSISTANT_NAME} very quickly. Wait a moment and try again.`),
});
const perDay = rateLimit({
  windowMs: 24 * 60 * 60_000,
  limit: config.isTest ? 10_000 : 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: tooMany(`${ASSISTANT_NAME} has answered a lot of messages from you today. Please come back tomorrow, or talk to a person.`),
});

assistantRouter.get('/status', (_req, res) => {
  res.json({ enabled: assistantAvailable(), name: ASSISTANT_NAME, support: config.assistant.support });
});

const chatSchema = z.object({
  locale: z.enum(['km', 'en']).default('km'),
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1, 'Write a message').max(1000, 'Keep messages under 1,000 characters') }))
    .min(1, 'Write a message')
    .max(16)
    .refine((m) => m[m.length - 1]?.role === 'user', 'The last message must be from you')
    .refine((m) => m.reduce((n, x) => n + x.text.length, 0) <= 8000, 'This conversation is too long. Start a new chat.'),
});

assistantRouter.post('/chat', perDay, perMinute, async (req, res) => {
  if (!assistantAvailable()) throw new HttpError(503, `${ASSISTANT_NAME} is not available right now.`, 'ASSISTANT_OFF');
  const data = body(req, chatSchema);
  const started = Date.now();
  const result = await reply({ messages: data.messages, locale: data.locale, userId: req.auth?.userId ?? null });
  req.log.info({ tools: result.tools, cards: result.products.length, ms: Date.now() - started, signedIn: !!req.auth }, 'Krama replied');
  res.json({ reply: result.reply, products: result.products, tools: result.tools });
});

const teamPerMinute = rateLimit({ windowMs: 60_000, limit: config.isTest ? 1000 : 20, standardHeaders: 'draft-8', legacyHeaders: false, message: tooMany('Too many messages to Krama. Wait a moment and try again.') });
const teamPerDay = rateLimit({ windowMs: 24 * 60 * 60_000, limit: config.isTest ? 10_000 : 600, standardHeaders: 'draft-8', legacyHeaders: false, message: tooMany('Krama has answered a lot of messages today. Please try again tomorrow.') });

assistantRouter.post('/admin/chat', requirePermission('admin:access'), teamPerDay, teamPerMinute, async (req, res) => {
  if (!assistantAvailable()) throw new HttpError(503, `${ASSISTANT_NAME} is not available right now.`, 'ASSISTANT_OFF');
  const data = body(req, chatSchema);
  const started = Date.now();
  const { user } = req.auth!;
  const result = await adminReply({ messages: data.messages, locale: data.locale, user: { id: user.id, role: user.role, name: user.name } });
  req.log.info({ tools: result.tools, actions: result.actions.map((a) => a.kind), ms: Date.now() - started, role: user.role }, 'Krama (team) replied');
  res.json({ reply: result.reply, actions: result.actions, tools: result.tools });
});

const feedbackLimit = rateLimit({ windowMs: 60_000, limit: config.isTest ? 1000 : 30, standardHeaders: 'draft-8', legacyHeaders: false, message: tooMany('Thanks! That is enough feedback for a moment.') });

assistantRouter.post('/feedback', feedbackLimit, async (req, res) => {
  const data = body(req, feedbackSchema);
  // Ratings on the team assistant come only from the team.
  if (data.scope === 'admin' && !(req.auth && can(req.auth.user.role, 'admin:access'))) throw new HttpError(403, 'Not allowed', 'FORBIDDEN');
  await recordFeedback(data);
  res.status(201).json({ ok: true });
});
