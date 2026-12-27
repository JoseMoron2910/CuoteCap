import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

// config.js validates the environment at import time (doc 02 §5): set the
// required variables BEFORE the dynamic imports (same pattern as
// tests/healthz.test.js). dotenv never overrides variables already set.
process.env.NODE_ENV = 'test';
process.env.BASE_URL = 'http://127.0.0.1:3210';
process.env.APP_TIMEZONE = 'Europe/Madrid';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { createTestDb } = await import('../../src/db/client.js');
const { upsertFromGoogle, findById } = await import('../../src/db/repos/users.repo.js');

const PROFILE = {
  google_sub: 'google-sub-123',
  email: 'dev@cuotecap.local',
  name: 'Dev',
  picture_url: 'https://example.test/me.png',
};

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

test('upsertFromGoogle crea el usuario la primera vez (created_at UTC, un solo login)', () => {
  const db = createTestDb();
  const user = upsertFromGoogle(db, PROFILE);
  assert.equal(user.google_sub, PROFILE.google_sub);
  assert.equal(user.email, PROFILE.email);
  assert.equal(user.name, PROFILE.name);
  assert.equal(user.picture_url, PROFILE.picture_url);
  assert.match(user.created_at, ISO_UTC); // doc 04 §1: UTC ISO 8601 with 'Z'
  assert.equal(user.last_login_at, user.created_at); // the insert is the first login
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  db.close();
});

test('re-login actualiza perfil + last_login_at sin duplicar ni tocar created_at', async () => {
  const db = createTestDb();
  const first = upsertFromGoogle(db, PROFILE);
  await sleep(5); // >=1ms of distance => a different ISO timestamp
  const second = upsertFromGoogle(db, {
    ...PROFILE,
    name: 'Dev Actualizado',
    picture_url: null,
  });

  assert.equal(second.id, first.id); // same row, no duplicate
  assert.equal(second.created_at, first.created_at); // created_at is immutable
  assert.equal(second.name, 'Dev Actualizado');
  assert.equal(second.picture_url, null);
  assert.notEqual(second.last_login_at, first.last_login_at);
  // ISO 8601 UTC strings compare chronologically (doc 04 §1).
  assert.ok(second.last_login_at > first.last_login_at);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  db.close();
});

test('picture_url ausente se guarda como NULL sin romper el upsert', () => {
  const db = createTestDb();
  const incompleteProfile = { ...PROFILE, google_sub: 'no-pic-sub' };
  delete incompleteProfile.picture_url; // Google did not send a picture
  const user = upsertFromGoogle(db, incompleteProfile);
  const stored = findById(db, user.id);
  assert.equal(stored.picture_url, null);
  db.close();
});

test('findById devuelve la fila completa o null si no existe', () => {
  const db = createTestDb();
  const user = upsertFromGoogle(db, PROFILE);
  const found = findById(db, user.id);
  assert.equal(found.id, user.id);
  assert.equal(found.google_sub, PROFILE.google_sub);
  assert.equal(findById(db, 999_999), null);
  db.close();
});

test('email es UNIQUE: otro google_sub con el mismo email lanza', () => {
  const db = createTestDb();
  upsertFromGoogle(db, PROFILE);
  assert.throws(() => upsertFromGoogle(db, { ...PROFILE, google_sub: 'otro-sub' }), /UNIQUE/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  db.close();
});