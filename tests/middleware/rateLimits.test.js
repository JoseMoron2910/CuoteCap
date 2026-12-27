import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const {
  API_RATE_LIMIT,
  AUTH_RATE_LIMIT,
  WRITE_RATE_LIMIT,
  createApiRateLimit,
  createAuthRateLimit,
  createWriteRateLimit,
  writeRateKey,
} = await import('../../src/middleware/rateLimits.js');

// Mini-app: nada más que el middleware bajo prueba y un endpoint tonto.
function miniApp(middleware) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(middleware);
  app.get('/ping', (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

test('constantes del contrato: /auth 10/10 min; /api 300/1 min (doc 05 §1)', () => {
  assert.deepEqual(AUTH_RATE_LIMIT, { windowMs: 10 * 60 * 1000, limit: 10 });
  assert.deepEqual(API_RATE_LIMIT, { windowMs: 60 * 1000, limit: 300 });
});

test('límite rebasado → 429 RATE_LIMITED del contrato + Retry-After', async () => {
  const app = miniApp(createAuthRateLimit({ limit: 2, windowMs: 60 * 1000 }));
  assert.equal((await request(app).get('/ping')).status, 200);
  assert.equal((await request(app).get('/ping')).status, 200);

  const limited = await request(app).get('/ping');
  assert.equal(limited.status, 429);
  assert.deepEqual(Object.keys(limited.body.error), ['code', 'message']);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  const retryAfter = Number(limited.headers['retry-after']);
  assert.ok(Number.isInteger(retryAfter), `Retry-After entero: ${retryAfter}`);
  assert.ok(retryAfter >= 1 && retryAfter <= 60, `Retry-After en 1..60s: ${retryAfter}`);
});

test('factorías con overrides: createApiRateLimit también dispara el 429', async () => {
  const app = miniApp(createApiRateLimit({ limit: 1, windowMs: 1000 }));
  assert.equal((await request(app).get('/ping')).status, 200);
  const limited = await request(app).get('/ping');
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('constantes del contrato: escrituras /api/today 60 por 5 min (doc 05 §1)', () => {
  assert.deepEqual(WRITE_RATE_LIMIT, { windowMs: 5 * 60 * 1000, limit: 60 });
});

test('writeRateKey: IP + usuario — misma IP compartida, ventanas distintas; sin passport, anon', () => {
  const withUser = (id) => ({ ip: '203.0.113.7', user: { id }, isAuthenticated: () => true });
  assert.equal(writeRateKey(withUser(1)), '203.0.113.7|1');
  assert.equal(writeRateKey(withUser(2)), '203.0.113.7|2'); // mismo NAT: ventana propia
  assert.equal(writeRateKey({ ip: '10.0.0.9' }), '10.0.0.9|anon'); // probes sin sesión
});

test('createWriteRateLimit: límite diminuto agota la ventana del IP+usuario, no la de otros', async () => {
  // Mini-app con identidad por query (?as=N) replicando el orden real de
  // montaje del limiter (tras requireAuth → req.user presente).
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, _res, next) => {
    if (req.query.as) {
      req.user = { id: Number(req.query.as) };
      req.isAuthenticated = () => true;
    }
    next();
  });
  app.use(createWriteRateLimit({ limit: 1, windowMs: 60_000 }));
  app.get('/ping', (_req, res) => {
    res.json({ ok: true });
  });

  assert.equal((await request(app).get('/ping?as=1')).status, 200);
  assert.equal((await request(app).get('/ping?as=2')).status, 200); // ventana propia con la misma IP
  const limited = await request(app).get('/ping?as=1'); // la del usuario 1, agotada
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  assert.equal((await request(app).get('/ping?as=3')).status, 200); // otro usuario: fluye
});