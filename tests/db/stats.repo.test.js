import { test } from 'node:test';
import assert from 'node:assert/strict';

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
const { upsertFromGoogle } = await import('../../src/db/repos/users.repo.js');
const { upsertToday } = await import('../../src/db/repos/entries.repo.js');
const { completedDates, countCompletedBetween } = await import('../../src/db/repos/stats.repo.js');

function seedUser(db, n) {
  return upsertFromGoogle(db, {
    google_sub: `sub-${n}`,
    email: `user${n}@example.test`,
    name: `User ${n}`,
    picture_url: null,
  });
}

test('stats.repo se apoya en completedDates (doc 04 §5, doc 03 §5)', () => {
  const db = createTestDb();
  const user = seedUser(db, 1);
  upsertToday(db, user.id, '2025-11-30', 'a');
  upsertToday(db, user.id, '2026-01-01', 'b');
  upsertToday(db, user.id, '2026-01-02', 'c');
  assert.deepEqual(completedDates(db, user.id, 2026), ['2026-01-01', '2026-01-02']);
  assert.deepEqual(completedDates(db, user.id, 2025), ['2025-11-30']);
  db.close();
});

test('countCompletedBetween cuenta bien el rango y por usuario (aislado)', () => {
  const db = createTestDb();
  const user = seedUser(db, 1);
  const other = seedUser(db, 2);
  upsertToday(db, user.id, '2025-11-30', 'a');
  upsertToday(db, user.id, '2026-01-01', 'b');
  upsertToday(db, user.id, '2026-01-02', 'c');

  assert.equal(countCompletedBetween(db, user.id, '2026-01-01', '2026-12-31'), 2);
  assert.equal(countCompletedBetween(db, user.id, '2025-01-01', '2026-12-31'), 3);
  assert.equal(countCompletedBetween(db, user.id, '2026-01-03', '2026-12-31'), 0);
  assert.equal(countCompletedBetween(db, other.id, '2025-01-01', '2026-12-31'), 0);
  db.close();
});