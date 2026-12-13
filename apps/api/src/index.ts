import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './lib/prisma.js';
import { logger } from './lib/logger.js';
import { prepareCutout } from './lib/cutout.js';
import { checkMailer } from './lib/mailer.js';
import { expireStalePayments, lateCheckCancelledPayments } from './modules/payments/service.js';
import { isLocalOrigin } from './lib/env-guard.js';

// Development mode skips Secure cookies, HSTS and the required production keys: fine on your own network, not on a live store.
const reachable = config.allowedOrigins.filter((o) => !isLocalOrigin(o));
if (!config.isProd && !config.isTest && reachable.length) {
  logger.warn(`NODE_ENV=development, but the site is reachable at ${reachable.join(', ')}. If customers use it, set NODE_ENV=production.`);
}

if (config.ai.misplacedKey) {
  logger.warn('ANTHROPIC_API_KEY holds a Google Gemini key. It works (Gemini is used), but rename the variable to GEMINI_API_KEY in apps/api/.env.');
}

// Fetch the background-removal model in the background if it isn't on disk yet (one time, ~180 MB).
prepareCutout();
void checkMailer();

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info(`KRAMA API listening on http://localhost:${config.port}/api${config.ai.enabled ? ` · AI drafts: ${config.ai.provider} (${config.ai.model})` : ' · AI drafts off'}`);
});

// Unpaid orders whose payment time ran out are cancelled and their stock released (after one last provider check).
if (config.payments.provider && config.payments.unavailableReason) logger.warn(`Checkout is closed: ${config.payments.unavailableReason}`);
else if (!config.payments.provider) {
  logger.warn(`Checkout is closed: no payment provider is configured (PAYMENT_PROVIDER).${config.isProd ? '' : ' To try checkout with test payments, set PAYMENT_PROVIDER=demo in apps/api/.env.'}`);
} else if (config.payments.provider === 'demo') logger.warn('Payments use the DEMO provider: test payments only, no money moves. Never use this in a live store.');
else if (config.payments.provider === 'bakong') {
  const b = config.payments.bakong;
  logger.info(`Payments: Bakong KHQR to ${b.accountId} via ${b.apiBase}${b.sandbox ? ' (SIT sandbox: no real money)' : ''} · ${config.payments.expiryMinutes} min to pay`);
}
// Cancelled payments a customer could still pay (a saved KHQR) are asked about once more after they expire.
const sweep = setInterval(() => {
  expireStalePayments()
    .then(() => lateCheckCancelledPayments())
    .catch((err) => logger.error({ err }, 'Payment expiry sweep failed'));
}, 60_000);
sweep.unref();

async function shutdown() {
  clearInterval(sweep);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
