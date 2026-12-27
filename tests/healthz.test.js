import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

// Test environment for the imported app. Must run before the dynamic
// import: src/config.js validates the environment at module load.
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { app } = await import('../src/app.js');

test('GET /healthz → 200 { ok: true } with ISO "today"', async () => {
  const res = await request(app).get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.match(res.body.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(Number.isInteger(res.body.uptimeSec), true);
  assert.equal(typeof res.body.timeUtc, 'string');
  assert.ok(res.body.timeUtc.endsWith('Z'));
});

test('GET /healthz computes "today" in APP_TIMEZONE (Europe/Madrid)', async () => {
  const res = await request(app).get('/healthz');
  const expected = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  assert.equal(res.body.today, expected);
});

test('unknown route → 404 in the JSON error contract', async () => {
  const res = await request(app).get('/no-such-route');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.ok(res.body.error.message.length > 0);
});
