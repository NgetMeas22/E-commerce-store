import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { config } from './config.js';
import { logger, redactUrl } from './lib/logger.js';
import { attachSession, requireFreshAccess } from './middleware/auth.js';
import { originCheck, permissionsPolicy, requestId } from './middleware/security.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './modules/auth/routes.js';
import { catalogRouter } from './modules/catalog/routes.js';
import { looksRouter } from './modules/looks/routes.js';
import { cartRouter } from './modules/cart/routes.js';
import { wishlistRouter } from './modules/wishlist/routes.js';
import { addressesRouter } from './modules/addresses/routes.js';
import { ordersRouter } from './modules/orders/routes.js';
import { paymentsRouter } from './modules/payments/routes.js';
import { assistantRouter } from './modules/assistant/routes.js';
import { adminRouter } from './modules/admin/routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Structured request logs with a request id (also returned as X-Request-Id). No cookies, bodies or tokens are logged.
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = requestId(req as Request);
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: redactUrl(req.url ?? '') }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => !!req.url?.startsWith(config.uploads.publicPath) || req.url === '/api/health' },
    }),
  );

  app.use(
    helmet({
      // The API only serves JSON and images: nothing may run, embed it or be framed.
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
      frameguard: { action: 'deny' },
      hsts: config.isProd ? { maxAge: 63072000, includeSubDomains: true, preload: true } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(permissionsPolicy);
  // Product photos. File names are random and never reused, so they can be cached forever.
  app.use(config.uploads.publicPath, express.static(config.uploads.dir, { index: false, immutable: true, maxAge: '365d' }));
  app.use(cors({ origin: [...config.allowedOrigins], credentials: true }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());
  app.use(originCheck);
  app.use(attachSession);

  const api = express.Router();
  api.use(requireFreshAccess);
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', authRouter);
  api.use('/', catalogRouter);
  api.use('/looks', looksRouter);
  api.use('/cart', cartRouter);
  api.use('/wishlist', wishlistRouter);
  api.use('/addresses', addressesRouter);
  api.use('/orders', ordersRouter);
  api.use('/payments', paymentsRouter);
  api.use('/assistant', assistantRouter);
  api.use('/admin', adminRouter);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
