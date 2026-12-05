import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config.js';
import { body } from '../../lib/validate.js';
import { HttpError } from '../../lib/http.js';
import { ASSISTANT_NAME, assistantAvailable, reply } from './agent.js';

/**
 * Krama, the customer shopping assistant (Phase 1: read-only). It can search products, explain sizes and outfits,
 * track orders and quote store facts; it cannot change anything. Conversations are not stored: the browser keeps
 * them and sends the last few turns with each message. Only metadata (tools used, timing) is logged.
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
  res.json({ reply: result.reply, products: result.products });
});
