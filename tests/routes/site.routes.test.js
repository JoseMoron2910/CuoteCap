// F6 (prompt-06 t1): la cáscara HTML — el MISMO index.html en '/' y en
// '/capsule/:year', los assets estáticos de public/ y la caída al 404 JSON
// unificado para años que no son 4 dígitos. La cáscara es pública y no habla
// de usuarios: el browser client (app.js) decide la vista con /api/me.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

// config.js valida el entorno al importarse: fijar variables ANTES de los
// imports dinámicos (mismo patrón que tests/routes/api.test.js).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { buildApp } = await import('../../src/app.js');
const { createTestDb } = await import('../../src/db/client.js');

function harness(overrides = {}) {
  const db = createTestDb();
  const app = buildApp({ db, sessionsPath: ':memory:', ...overrides });
  return { app, db };
}

function assertApiError(res, status, code) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body), ['error']);
  assert.equal(res.body.error.code, code);
  assert.ok(res.body.error.message.length > 0);
}

test('GET / devuelve la cáscara HTML pública de la landing (sin sesión)', async () => {
  const { app, db } = harness();
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'] ?? '', /text\/html/);
  assert.equal(res.headers['cache-control'], 'no-cache'); // deploy visible ya
  assert.match(res.text, /<html lang="es">/); // doc 06 §6
  assert.match(res.text, /href="\/auth\/google"/); // 「Entrar con Google」
  assert.match(res.text, /type="module" src="\/app\.js"/); // ESM vanilla
  db.close();
});

test('GET /capsule/:year sirve EXACTAMENTE la misma cáscara (la vista la decide el cliente)', async () => {
  const { app, db } = harness();
  const root = await request(app).get('/');
  const capsule = await request(app).get('/capsule/2026');
  assert.equal(capsule.status, 200);
  assert.equal(capsule.text, root.text);
  db.close();
});

test('años que no son 4 dígitos caen al 404 del contrato unificado, nunca al HTML', async () => {
  const { app, db } = harness();
  for (const path of ['/capsule/20x7', '/capsule/202', '/capsule/2026-x']) {
    assertApiError(await request(app).get(path), 404, 'NOT_FOUND');
  }
  db.close();
});

test('assets estáticos: /styles.css y /app.js se sirven con su content-type', async () => {
  const { app, db } = harness();
  const css = await request(app).get('/styles.css');
  assert.equal(css.status, 200);
  assert.match(css.headers['content-type'] ?? '', /text\/css/);
  assert.match(css.text, /prefers-color-scheme/); // tema auto claro/oscuro
  const js = await request(app).get('/app.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'] ?? '', /javascript/);
  db.close();
});

test('API y cáscara conviven: /healthz ok y /api/me sigue dando 401 JSON', async () => {
  const { app, db } = harness();
  const health = await request(app).get('/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assertApiError(await request(app).get('/api/me'), 401, 'NOT_AUTHENTICATED');
  db.close();
});