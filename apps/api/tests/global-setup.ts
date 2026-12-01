import { execSync } from 'node:child_process';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://krama:krama@localhost:5432/krama_test?schema=public';

/** Migrate + re-seed the dedicated test database before the run (never touches your dev DB). */
export default function setup() {
  const env = { ...process.env, DATABASE_URL: TEST_DB };
  if (!process.env.SKIP_MIGRATE) execSync('npx prisma migrate deploy', { stdio: 'inherit', env });
  execSync('npx tsx prisma/seed.ts --force --no-demo-orders', { stdio: 'inherit', env });
}
