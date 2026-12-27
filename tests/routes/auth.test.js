import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// config.js valida el entorno al importarse: fija las variables ANTES de los
// imports dinámicos (mismo patrón que tests/healthz.test.js).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { createApp } = await import('../../src/app.js');
const { createTestDb } = await import('../../src/db/client.js');
const { appToday } = await import('../../src/lib/tz.js');
const { createApiRateLimit } = await import('../../src/middleware/rateLimits.js');
const { config } = await import('../../src/config.js');

// App aislada: BD :memory: + sesiones :memory: (data/ jamás se toca, README).
// Cada test arranca la suya para que los rate-limiters (todos comparten la IP
// 127.0.0.1 bajo supertest) no arrastren contadores entre tests.
function harness(overrides = {}) {
  const db = createTestDb();
  const app = createApp({ db, sessionsPath: ':memory:', ...overrides });
  return { app, db };
}

const PRODUCTION_FIXTURE = fileURLToPath(
  new URL('../fixtures/dev-login-production.mjs', import.meta.url),
);

// Windows necesita SystemRoot para un hijo sano (mismo patrón que config.test).
const BASE_ENV = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};

test('GET /api/me sin sesión → 401 {error:{code:"NOT_AUTHENTICATED"}} exacto', async () => {
  const res = await request(harness().app).get('/api/me');
  assert.equal(res.status, 401);
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.deepEqual(Object.keys(res.body.error), ['code', 'message']);
  assert.equal(res.body.error.code, 'NOT_AUTHENTICATED');
});

test('flujo dev punta a punta: dev-login → cookie → /api/me 200 → logout 204 → 401', async () => {
  const { app } = harness();
  const agent = request.agent(app);

  // 1) Entrar: login como usuario dev sembrado/creado + 303 a /
  const login = await agent.get('/auth/dev-login');
  assert.equal(login.status, 303);
  assert.equal(login.headers.location, '/');
  const cookie = login.headers['set-cookie'][0].toLowerCase();
  assert.ok(cookie.startsWith('cuotecap_sid=')); // nombre exacto del contrato
  assert.ok(cookie.includes('httponly'));
  assert.ok(cookie.includes('samesite=lax'));
  assert.ok(cookie.includes('path=/'));
  // express-session serializa la vida de 30 días como Expires (cookie.data no
  // lleva maxAge); el horizonte de 30 días exactos se fija en el test unitario
  // de sessionOptions.
  assert.ok(cookie.includes('expires='));

  // 2) Con sesión: /api/me responde el contrato completo de doc 05 §3
  const me = await agent.get('/api/me');
  assert.equal(me.status, 200);
  assert.deepEqual(Object.keys(me.body).sort(), [
    'maxChars',
    'registeredOn',
    'serverNowUtc',
    'today',
    'user',
  ]);
  assert.deepEqual(Object.keys(me.body.user).sort(), ['email', 'id', 'name', 'pictureUrl']);
  assert.equal(me.body.user.id, 1); // primer usuario de la BD :memory:
  assert.equal(me.body.user.email, 'dev@cuotecap.local');
  assert.equal(me.body.user.name, 'Dev CuoteCap');
  assert.equal(me.body.user.pictureUrl, null);
  assert.equal(me.body.today, appToday(new Date(), config.appTimezone));
  assert.match(me.body.serverNowUtc, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(me.body.registeredOn, appToday(new Date(), config.appTimezone));
  assert.equal(me.body.maxChars, config.phraseMaxChars);

  // Sesión deslizante: la segunda respuesta re-emite la cookie con un
  // Expires renovado a ahora+30d (rolling).
  assert.ok(me.headers['set-cookie'][0].toLowerCase().includes('expires='));

  // 3) Salir: 204 y la sesión muere
  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 204);

  const after = await agent.get('/api/me');
  assert.equal(after.status, 401);
  assert.equal(after.body.error.code, 'NOT_AUTHENTICATED');
});

test('registeredOn: fecha Madrid del created_at UTC — invierno y verano (doc 03 §1)', async () => {
  const { app, db } = harness();
  const agent = request.agent(app);
  assert.equal((await agent.get('/auth/dev-login')).status, 303);
  const { user } = (await agent.get('/api/me')).body;

  // SQL directo SOLO aquí: el contrato de users.repo (doc 04 §5) no incluye
  // retro-datado por diseño, y created_at define registeredOn.
  const setCreatedAt = (iso) => {
    db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(iso, user.id);
  };

  // Invierno (CET, UTC+1): 23:30Z del 4-ene son las 00:30 del 5-ene en Madrid.
  setCreatedAt('2027-01-04T23:30:00.000Z');
  assert.equal((await agent.get('/api/me')).body.registeredOn, '2027-01-05');

  // Verano (CEST, UTC+2): 22:30Z del 30-jun son las 00:30 del 1-jul en Madrid.
  setCreatedAt('2027-06-30T22:30:00.000Z');
  assert.equal((await agent.get('/api/me')).body.registeredOn, '2027-07-01');

  // Misma fecha UTC en distinto horario: la conversión no es un truncado.
  setCreatedAt('2027-06-30T01:30:00.000Z');
  assert.equal((await agent.get('/api/me')).body.registeredOn, '2027-06-30');
  db.close();
});

test('sameOrigin en /api: POST logout con Origin ajeno → 403 BAD_ORIGIN (antes del 401)', async () => {
  const res = await request(harness().app)
    .post('/api/auth/logout')
    .set('Origin', 'https://evil.example');
  assert.equal(res.status, 403); // el CSRF se rechaza ANTES que la sesión (doc 02 §6)
  assert.equal(res.body.error.code, 'BAD_ORIGIN');
});

test('sameOrigin: mutación con Origin propio llega al requireAuth (401 sin sesión)', async () => {
  const res = await request(harness().app)
    .post('/api/auth/logout')
    .set('Origin', config.baseUrl);
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'NOT_AUTHENTICATED');
});

test('GET /api/me con Origin ajeno no da BAD_ORIGIN: los GET no son mutaciones', async () => {
  const res = await request(harness().app).get('/api/me').set('Origin', 'https://evil.example');
  assert.equal(res.status, 401);
});

test('GET /auth/google → 302 a Google con scopes, state y redirect_uri (doc 05 §2)', async () => {
  const res = await request(harness().app).get('/auth/google');
  assert.equal(res.status, 302);
  const location = new URL(res.headers.location);
  assert.equal(
    `${location.protocol}//${location.host}${location.pathname}`,
    'https://accounts.google.com/o/oauth2/v2/auth',
  );
  assert.equal(location.searchParams.get('response_type'), 'code');
  assert.equal(location.searchParams.get('scope'), 'openid email profile');
  assert.equal(location.searchParams.get('redirect_uri'), 'http://127.0.0.1:3210/auth/google/callback');
  assert.ok(location.searchParams.get('state')); // state automático, con sesión
  // El state viaja en la sesión → Set-Cookie en la misma respuesta del 302.
  assert.ok(res.headers['set-cookie'][0].startsWith('cuotecap_sid='));
});

test('rate-limit /auth: las 10 primeras pasan; la 11ª → 429 RATE_LIMITED + Retry-After', async () => {
  const app = harness().app; // limiters frescos por instancia de app
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await request(app).get('/auth/dev-login')).status, 303);
  }
  const limited = await request(app).get('/auth/dev-login');
  assert.equal(limited.status, 429);
  assert.deepEqual(Object.keys(limited.body.error), ['code', 'message']);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
  const retryAfter = Number(limited.headers['retry-after']);
  assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 600);
});

test('rate-limit general /api montado: wiring con límite diminuto inyectado', async () => {
  const app = harness({ apiRateLimit: createApiRateLimit({ limit: 2, windowMs: 60_000 }) }).app;
  assert.equal((await request(app).get('/api/me')).status, 401);
  assert.equal((await request(app).get('/api/me')).status, 401);
  const limited = await request(app).get('/api/me');
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('GET /auth/dev-login responde 404 NOT_FOUND con NODE_ENV=production', () => {
  // Proceso hijo: config congela NODE_ENV en el import (patrón config.test).
  const res = spawnSync(process.execPath, [PRODUCTION_FIXTURE], {
    encoding: 'utf8',
    env: {
      ...BASE_ENV,
      NODE_ENV: 'production',
      BASE_URL: 'https://cuotecap.example.com',
      APP_TIMEZONE: 'Europe/Madrid',
      SESSION_SECRET: 'x'.repeat(48),
      GOOGLE_CLIENT_ID: 'prod-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'prod-client-secret',
    },
  });
  assert.equal(res.status, 0, `stderr: ${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim().split('\n').pop());
  assert.equal(parsed.status, 404);
  assert.equal(parsed.code, 'NOT_FOUND');
});
