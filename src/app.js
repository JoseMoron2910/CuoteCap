import express from 'express';

import { config } from './config.js';
import { getDb } from './db/client.js';
import { appToday } from './lib/tz.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { createApiRateLimit, createAuthRateLimit } from './middleware/rateLimits.js';
import { createSessionMiddleware } from './middleware/session.js';
import { createApiRouter } from './routes/api.routes.js';
import { configurePassport, createAuthRouter } from './routes/auth.routes.js';

/**
 * App factory (doc 02 §3). server.js asks for the default wiring (real db,
 * data/sessions.sqlite, contractual rate limits); tests inject their isolated
 * variants — an in-memory db (`createTestDb()`), a ':memory:' sessions store
 * and tiny limits — so no test ever touches data/ (README).
 */
export function createApp({
  db = getDb(),
  sessionsPath = config.sessionsPath,
  authRateLimit = createAuthRateLimit(),
  apiRateLimit = createApiRateLimit(),
} = {}) {
  const app = express();

  // Production runs behind Nginx: trust exactly one proxy hop.
  app.set('trust proxy', 1);

  // One daily phrase per request; 64kb is plenty and blocks abuse.
  app.use(express.json({ limit: '64kb' }));

  // Sessions first, then passport reading them (doc 02 §6).
  app.use(createSessionMiddleware(sessionsPath));
  const authenticator = configurePassport(db);
  app.use(authenticator.initialize());
  app.use(authenticator.session());

  // /auth (HTML redirects, doc 05 §2): 10 hits / 10 min / IP (doc 05 §1).
  app.use('/auth', authRateLimit, createAuthRouter({ db, authenticator }));

  // /api (JSON, doc 05 §3): general 300 hits / min / IP (doc 05 §1); the
  // scaffold (sameOrigin + requireAuth) lives inside the router.
  app.use('/api', apiRateLimit, createApiRouter());

  // Public health endpoint for monitors (doc 05 §4): no user JSON inside.
  app.get('/healthz', (_req, res) => {
    res.json({
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
      today: appToday(new Date(), config.appTimezone),
      timeUtc: new Date().toISOString(),
    });
  });

  // Unknown routes and unexpected errors, in the unified JSON error contract.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}