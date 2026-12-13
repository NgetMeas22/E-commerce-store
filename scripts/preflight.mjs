#!/usr/bin/env node
/**
 * Runs before `npm run dev` / `npm run setup`. Plain Node so it behaves the same on Windows, macOS and Linux.
 * - Fails fast with a clear message when dependencies were never installed.
 * - Creates missing env files from their .env.example templates, with fresh random secrets in the API's.
 * - Checks that DATABASE_URL parses (catches un-encoded special characters in the password).
 * - Points out the settings the API refuses to start without (NODE_ENV, a real JWT_SECRET).
 */
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];

const deps = ['node_modules/concurrently', 'node_modules/tsx', 'node_modules/next', 'apps/api/src/generated/prisma'];
if (deps.some((d) => !existsSync(join(root, d)))) {
  console.error(`\nDependencies are not installed. Run this once from the project root:\n\n    cd "${root}"\n    npm install\n`);
  process.exit(1);
}

// The example's placeholder secret is refused by the API, so a new local .env gets its own random keys.
const EXAMPLE_SECRET = 'replace-with-a-long-random-string';
if (!existsSync(join(root, 'apps/api/.env'))) {
  const text = readFileSync(join(root, 'apps/api/.env.example'), 'utf8')
    .replace(`JWT_SECRET="${EXAMPLE_SECRET}"`, `JWT_SECRET="${randomBytes(48).toString('base64url')}"`)
    .replace(/^DATA_ENCRYPTION_KEY=""$/m, `DATA_ENCRYPTION_KEY="${randomBytes(32).toString('base64')}"`);
  writeFileSync(join(root, 'apps/api/.env'), text);
  console.warn('Created apps/api/.env from apps/api/.env.example, with new random secrets. Review it before continuing.');
}
if (!existsSync(join(root, 'apps/web/.env.local'))) {
  copyFileSync(join(root, 'apps/web/.env.example'), join(root, 'apps/web/.env.local'));
  console.warn('Created apps/web/.env.local from apps/web/.env.example. Review it before continuing.');
}

const envText = readFileSync(join(root, 'apps/api/.env'), 'utf8');
const envValue = (key) => new RegExp(`^${key}\\s*=\\s*(.*)$`, 'm').exec(envText)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2');

if (!process.env.NODE_ENV && !envValue('NODE_ENV')) problems.push('NODE_ENV is not set. Add NODE_ENV=development (or production on a live store).');
const secret = process.env.JWT_SECRET || envValue('JWT_SECRET');
if (!secret || secret === EXAMPLE_SECRET) {
  problems.push(
    `JWT_SECRET is ${secret ? 'still the example value' : 'not set'}. Put a random one in its place, made with:\n` +
      `      node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`,
  );
}

for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL']) {
  const raw = envValue(key);
  if (!raw) {
    if (key === 'DATABASE_URL') problems.push('apps/api/.env has no DATABASE_URL.');
    continue;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    problems.push(`${key} is not a valid URL.`);
    continue;
  }
  if (!url.pathname.replace('/', '')) problems.push(`${key} has no database name (…:5432/<database>?schema=public).`);
  // A raw @, #, / or ? in the password shifts the host/path, so the parsed host stops looking like a host.
  if (/[@#/?]/.test(decodeURIComponent(url.hostname)) || raw.split('@').length > 2) {
    problems.push(`${key} looks malformed. URL-encode special characters in the password (@ → %40, # → %23, / → %2F, ? → %3F).`);
  }
}

if (problems.length) {
  console.error('\napps/api/.env needs attention:\n' + problems.map((p) => `  - ${p}`).join('\n') + '\n');
  process.exit(1);
}
