import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const isProd = process.env.NODE_ENV === 'production';
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET', isProd ? undefined : 'dev-only-secret'),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
  cookieName: 'rail_session',
  sessionDays: 14,
  shipping: { flatCents: 800, freeOverCents: 15000 },
  taxRate: 0.07,
  uploads: {
    /** Where processed product photos are written. Served at /api/uploads. */
    dir: path.resolve(apiRoot, process.env.UPLOAD_DIR ?? 'uploads'),
    publicPath: '/api/uploads',
    maxFileBytes: 12 * 1024 * 1024,
    maxFiles: 8,
  },
  ai: {
    /** AI product drafts are enabled when an Anthropic API key is set. */
    enabled: Boolean(process.env.ANTHROPIC_API_KEY),
    model: process.env.AI_MODEL ?? 'claude-opus-5-5',
  },
} as const;
