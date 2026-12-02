import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './lib/prisma.js';
import { logger } from './lib/logger.js';

if (config.ai.misplacedKey) {
  logger.warn('ANTHROPIC_API_KEY holds a Google Gemini key. It works (Gemini is used), but rename the variable to GEMINI_API_KEY in apps/api/.env.');
}

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info(`KRAMA API listening on http://localhost:${config.port}/api${config.ai.enabled ? ` · AI drafts: ${config.ai.provider} (${config.ai.model})` : ' · AI drafts off'}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
