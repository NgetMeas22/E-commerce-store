import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const isProd = process.env.NODE_ENV === 'production';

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
} as const;
