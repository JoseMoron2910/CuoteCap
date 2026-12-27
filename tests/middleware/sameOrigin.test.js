import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';

// config.js valida el entorno al importarse: fija las variables ANTES de los
// imports dinámicos (mismo patrón que el resto de tests).
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { sameOrigin } = await import('../../src/middleware/sameOrigin.js');
const { config } = await import('../../src/config.js');

// Mini-app con el middleware y un endpoint PUT temporal de prueba (prompt-04:
// "endpoint stub temporal solo para el test"); las mutaciones reales llegan
// con la API de datos de F5.
function miniApp() {
  const app = express();
  app.use(sameOrigin);
  app.put('/api/stub', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/api/stub', (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

test('mutación con Origin ajeno → 403 BAD_ORIGIN del contrato', async () => {
  const res = await request(miniApp()).put('/api/stub').set('Origin', 'https://evil.example');
  assert.equal(res.status, 403);
  assert.deepEqual(Object.keys(res.body.error), ['code', 'message']);
  assert.equal(res.body.error.code, 'BAD_ORIGIN');
});

test('mutación con Origin del mismo host pero otro puerto → también ajeno', async () => {
  const res = await request(miniApp()).put('/api/stub').set('Origin', 'http://127.0.0.1:9999');
  assert.equal(res.status, 403);
});

test('mutación con Origin corrupto (null) → 403', async () => {
  const res = await request(miniApp()).put('/api/stub').set('Origin', 'null');
  assert.equal(res.status, 403);
});

test('mutación con el Origin de BASE_URL exacto → pasa el CSRF', async () => {
  const res = await request(miniApp()).put('/api/stub').set('Origin', config.baseUrl);
  assert.equal(res.status, 200);
});

test('Origin ausente: tolerado fuera de producción (tests incluidos)', async () => {
  const res = await request(miniApp()).put('/api/stub'); // supertest no manda Origin
  assert.equal(res.status, 200);
});

test('GET no es sensible a CSRF: Origin ajeno pasa y llega al handler', async () => {
  const res = await request(miniApp()).get('/api/stub').set('Origin', 'https://evil.example');
  assert.equal(res.status, 200);
});