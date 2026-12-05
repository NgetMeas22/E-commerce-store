import crypto from 'node:crypto';
import { expect } from 'vitest';
import request from 'supertest';
import { generateSync } from 'otplib';
import type { Express } from 'express';
import { outbox } from '../src/lib/mailer.js';

export const ORIGIN = 'http://localhost:3000';
export const STRONG_PASSWORD = 'Linen-Tote-Harbour-42';
export type Agent = ReturnType<typeof request.agent>;

/** A cookie-keeping client that behaves like the browser: same-origin requests carry the web Origin. */
export const browser = (app: Express) => request.agent(app).set('Origin', ORIGIN);

export const uniqueEmail = (prefix = 'u') => `${prefix}${Date.now()}${Math.random().toString(36).slice(2, 7)}@test.dev`;

export async function signedIn(app: Express, email = uniqueEmail(), name = 'Test User') {
  const agent = browser(app);
  const res = await agent.post('/api/auth/register').send({ name, email, password: STRONG_PASSWORD });
  expect(res.status).toBe(201);
  return agent;
}

export async function loginAs(app: Express, email: string, password: string) {
  const agent = browser(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return { agent, body: res.body };
}

/** Current TOTP code, or the next one (a code from an already-used time step is rejected as a replay). */
export const totp = (secret: string, stepsAhead = 0) => generateSync({ secret, epoch: Math.floor(Date.now() / 1000) + stepsAhead * 30 });

/** Value of a cookie from a response's Set-Cookie headers. */
export function cookieFrom(res: { headers: Record<string, unknown> }, name: string) {
  const list = (res.headers['set-cookie'] as string[] | undefined) ?? [];
  const hit = list.find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.split(';')[0]!.slice(name.length + 1)) : undefined;
}

/** Wait for an email to someone (some are sent after the response). */
export async function mailTo(address: string, subject: RegExp) {
  for (let i = 0; i < 50; i++) {
    const hit = [...outbox].reverse().find((m) => m.to === address && subject.test(m.subject));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`No email "${subject}" to ${address}`);
}

export const tokenFrom = (text: string) => /token=([\w-]+)/.exec(text)?.[1] ?? '';

/** Anything that can POST like supertest (an agent or `request(app)`). */
type Poster = { post(url: string): request.Test };

/** A fresh checkout safety key (what the web app sends as `Idempotency-Key`). */
export const checkoutKey = () => crypto.randomUUID();

/**
 * Place an order, then (unless `pay: false`) pay it with the demo provider: the two steps the old one-call checkout did.
 * Returns the order as the API answers after the last step.
 */
export async function placeOrder(client: Poster, body: Record<string, unknown>, { pay = true, key = checkoutKey() } = {}) {
  const placed = await client.post('/api/orders').set('Idempotency-Key', key).send(body);
  expect(placed.status).toBe(201);
  expect(placed.body.order.status).toBe('PENDING');
  if (!pay) return { order: placed.body.order, payment: placed.body.payment, placed };
  const paid = await client.post(`/api/payments/${placed.body.payment.id}/demo`).send({ outcome: 'succeed', token: placed.body.order.accessToken });
  expect(paid.status).toBe(200);
  expect(paid.body.order.status).toBe('PAID');
  return { order: paid.body.order, payment: paid.body.payment, placed };
}
