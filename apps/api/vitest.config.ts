import 'dotenv/config';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://krama:krama@localhost:5432/krama_test?schema=public';

// The suite wipes and re-seeds its database, so refuse to point it at the dev database.
if (process.env.DATABASE_URL && TEST_DB === process.env.DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must point at a separate database from DATABASE_URL.');
}
process.env.TEST_DATABASE_URL = TEST_DB;

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 120000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DB,
      JWT_SECRET: 'test-secret',
      // Tests use a fake AI generator and a throwaway upload folder, never the real API or your photos.
      ANTHROPIC_API_KEY: '',
      GEMINI_API_KEY: '',
      AI_PROVIDER: '',
      // Checkout uses the simulated provider in tests, whatever apps/api/.env says.
      PAYMENT_PROVIDER: 'demo',
      PAYMENT_EXPIRY_MINUTES: '15',
      // Never the real Bakong account or token (its requests are limited per day); the Bakong tests stub fetch.
      BAKONG_ACCOUNT_ID: '',
      BAKONG_API_TOKEN: '',
      BAKONG_API_BASE: 'http://127.0.0.1:9',
      UPLOAD_DIR: path.join(os.tmpdir(), 'krama-test-uploads'),
    },
    globalSetup: './tests/global-setup.ts',
  },
});
