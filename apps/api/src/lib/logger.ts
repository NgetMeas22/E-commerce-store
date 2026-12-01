import { createRequire } from 'node:module';
import pino from 'pino';
import { config } from '../config.js';

const require = createRequire(import.meta.url);
const prettyAvailable = (() => {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
})();

/**
 * Structured JSON logs (pretty-printed in development). Credentials never reach the log:
 * cookies, auth headers and password/token fields are redacted.
 */
export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: [
      'req.headers.cookie',
      'req.headers.authorization',
      'res.headers["set-cookie"]',
      '*.password',
      '*.currentPassword',
      '*.newPassword',
      '*.token',
      '*.code',
      '*.backupCode',
    ],
    censor: '[redacted]',
  },
  ...(!config.isProd && !config.isTest && prettyAvailable
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }
    : {}),
});

/** Strip secrets from URLs before logging (guest order links carry ?token=...). */
export const redactUrl = (url: string) => url.replace(/([?&](?:token|code)=)[^&]*/gi, '$1[redacted]');
