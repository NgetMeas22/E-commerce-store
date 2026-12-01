#!/usr/bin/env node
/**
 * Runs before `npm run dev` / `npm run setup`. Plain Node so it behaves the same on Windows, macOS and Linux.
 * - Fails fast with a clear message when dependencies were never installed.
 * - Creates missing env files from their .env.example templates.
 * - Checks that DATABASE_URL parses (catches un-encoded special characters in the password).
 */
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];

const deps = ['node_modules/concurrently', 'node_modules/tsx', 'node_modules/next', 'apps/api/src/generated/prisma'];
if (deps.some((d) => !existsSync(join(root, d)))) {
  console.error(`\nDependencies are not installed. Run this once from the project root:\n\n    cd "${root}"\n    npm install\n`);
  process.exit(1);
}

for (const [file, example] of [
  ['apps/api/.env', 'apps/api/.env.example'],
  ['apps/web/.env.local', 'apps/web/.env.example'],
]) {
  if (!existsSync(join(root, file))) {
    copyFileSync(join(root, example), join(root, file));
    console.warn(`Created ${file} from ${example}. Review it before continuing.`);
  }
}

const envText = readFileSync(join(root, 'apps/api/.env'), 'utf8');
for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL']) {
  const raw = new RegExp(`^${key}\\s*=\\s*(.*)$`, 'm').exec(envText)?.[1]?.trim().replace(/^(['"])(.*)\1$/, '$2');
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
