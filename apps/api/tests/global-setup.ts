import { execSync } from 'node:child_process';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://rail:rail@localhost:5432/rail_test?schema=public';

/** Migrate + re-seed the dedicated test database before the run (never touches your dev DB). */
export default function setup() {
  const env = { ...process.env, DATABASE_URL: TEST_DB };
  if (!process.env.SKIP_MIGRATE) execSync('npx prisma migrate deploy', { stdio: 'inherit', env });
  execSync('npx tsx prisma/seed.ts --force', { stdio: 'inherit', env });
}
