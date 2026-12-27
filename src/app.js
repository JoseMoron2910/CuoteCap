import express from 'express';
import { config } from './config.js';
import { appToday } from './lib/tz.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

// Exported for supertest: no listening socket is opened here (see server.js).
export const app = express();

// Production runs behind Nginx: trust exactly one proxy hop.
app.set('trust proxy', 1);

// One daily phrase per request; 64kb is plenty and blocks abuse.
app.use(express.json({ limit: '64kb' }));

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
