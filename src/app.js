import express from 'express';

import { config } from './config.js';
import { getDb } from './db/client.js';
import { appToday } from './lib/tz.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import {
  createApiRateLimit,
  createAuthRateLimit,
  createWriteRateLimit,
} from './middleware/rateLimits.js';
import { createSessionMiddleware } from './middleware/session.js';
import { createApiRouter } from './routes/api.routes.js';
import { configurePassport, createAuthRouter } from './routes/auth.routes.js';
import { createSiteRouter } from './routes/site.routes.js';

/**
 * App factory with EVERY dependency injectable (doc 02 §3, prompt-05 task 3).
 * server.js asks for the default wiring (real db, data/sessions.sqlite,
 * contractual rate limits); tests inject their isolated variants — an
 * in-memory db (`createTestDb()`), a ':memory:' sessions store, tiny limits
 * and above all `deps.clock`: the one source of "hoy" the /api routes hand
 * to the F3 services as `now`. Live wall clock by default — a fresh
 * `new Date()` per read, so the day-rollover re-verifications of doc 03 §3
 * stay honest — or a frozen Date / scripted function in tests: that is the
 * race-tests road (tests/routes/api.test.js).
 */
export function buildApp(deps = {}) {
  const {
    db = getDb(),
    clock = () => new Date(),
    sessionsPath = config.sessionsPath,
    authRateLimit = createAuthRateLimit(),
    apiRateLimit = createApiRateLimit(),
    writeRateLimit = createWriteRateLimit(),
  } = deps;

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

  // /api (JSON, doc 05 §3): general 300 hits / min / IP on top of the full
  // data contract of phase 5 — session-protected, clocked by deps.clock.
  app.use('/api', apiRateLimit, createApiRouter({ db, clock, writeRateLimit }));

  // Public health endpoint for monitors (doc 05 §4): no user JSON inside.
  app.get('/healthz', (_req, res) => {
    res.json({
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
      today: appToday(new Date(), config.appTimezone),
      timeUtc: new Date().toISOString(),
    });
  });

  // Site shell + assets (prompt-06): '/', '/capsule/:year' → public/index.html.
  // Mounted after the data surface and before the 404 JSON so unknown paths
  // (e.g. /capsule/20x7) still fall through to the unified contract.
  app.use(createSiteRouter());

  // Unknown routes and unexpected errors, in the unified JSON error contract.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

/**
 * The configured name the first phases knew this factory by (F4): the very
 * same buildApp — server.js and the F4 tests keep working untouched while the
 * F5 code reaches for the injectable clock of buildApp.
 */
export function createApp(deps = {}) {
  return buildApp(deps);
}