/**
 * Demo data includes accounts whose passwords are public (README, sign-in page), so it must never reach a live store
 * by accident. Scripts that create demo data call this first. ALLOW_DEMO_DATA=true is for a public demo site only.
 */
export function refuseDemoDataInProduction(what: string, env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== 'production' || env.ALLOW_DEMO_DATA === 'true') return;
  console.error(
    `Refusing to ${what}: NODE_ENV=production, and the demo accounts have public passwords.\n` +
      'For a live store, create the owner account with `npm run admin:create -- --email you@example.com --name "Your Name"`.\n' +
      'For a public demo site only, set ALLOW_DEMO_DATA=true.',
  );
  process.exit(1);
}
