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
const { upsertFromGoogle } = await import('../../src/db/repos/users.repo.js');
const {
  upsertToday,
  getByDate,
  deleteByDate,
  listYear,
  completedDates,
  exists,
  distinctYears,
} = await import('../../src/db/repos/entries.repo.js');

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function seedUser(db, n) {
  return upsertFromGoogle(db, {
    google_sub: `sub-${n}`,
    email: `user${n}@example.test`,
    name: `User ${n}`,
    picture_url: null,
  });
}

function freshDb() {
  const db = createTestDb();
  return { db, userA: seedUser(db, 1), userB: seedUser(db, 2) };
}

function countEntries(db) {
  return db.prepare('SELECT COUNT(*) AS n FROM entries').get().n;
}

test('upsertToday crea la entrada (edit_count=1, timestamps UTC, created=updated)', () => {
  const { db, userA } = freshDb();
  const row = upsertToday(db, userA.id, '2026-03-14', 'Mi primera frase');
  assert.equal(row.user_id, userA.id);
  assert.equal(row.entry_date, '2026-03-14');
  assert.equal(row.body, 'Mi primera frase');
  assert.equal(row.edit_count, 1);
  assert.match(row.created_at, ISO_UTC);
  assert.equal(row.updated_at, row.created_at);
  assert.equal(getByDate(db, userA.id, '2026-03-14').body, 'Mi primera frase');
  assert.equal(exists(db, userA.id, '2026-03-14'), true);
  assert.equal(countEntries(db), 1);
  db.close();
});

test('upsertToday sobre fecha existente actualiza: edit_count=2 y updated_at cambia', async () => {
  const { db, userA } = freshDb();
  const first = upsertToday(db, userA.id, '2026-03-14', 'v1');
  await sleep(5); // >=1ms of distance => a different ISO timestamp
  const second = upsertToday(db, userA.id, '2026-03-14', 'v2 corregida');

  assert.equal(second.edit_count, 2); // edit_count += 1 on every save
  assert.equal(second.body, 'v2 corregida');
  assert.equal(second.created_at, first.created_at); // creation timestamps freeze
  assert.notEqual(second.updated_at, first.updated_at); // updated_at is touched
  assert.ok(second.updated_at > first.created_at);
  assert.equal(countEntries(db), 1); // upsert: no duplicate row
  db.close();
});

test('INSERT directo duplicado (usuario+fecha) viola la UNIQUE y es rechazado', () => {
  const { db, userA } = freshDb();
  upsertToday(db, userA.id, '2026-03-14', 'única');
  assert.throws(
    () =>
      db
        .prepare(
          'INSERT INTO entries (user_id, entry_date, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(
          userA.id,
          '2026-03-14',
          'duplicada',
          '2026-01-01T00:00:00.000Z',
          '2026-01-01T00:00:00.000Z',
        ),
    /UNIQUE/,
  );
  // R1 stays intact: still exactly one row for that user+date.
  assert.equal(getByDate(db, userA.id, '2026-03-14').body, 'única');
  assert.equal(countEntries(db), 1);
  db.close();
});

test('body en blanco activa el CHECK de BD y la transacción hace rollback', () => {
  const { db, userA } = freshDb();
  assert.throws(() => upsertToday(db, userA.id, '2026-03-14', '   '), /CHECK/);
  assert.equal(exists(db, userA.id, '2026-03-14'), false); // nothing leaked
  assert.equal(countEntries(db), 0);
  db.close();
});

test('listYear y completedDates devuelven solo el año pedido, en orden asc', () => {
  const { db, userA } = freshDb();
  upsertToday(db, userA.id, '2024-12-31', 'víspera');
  upsertToday(db, userA.id, '2025-01-01', 'a');
  upsertToday(db, userA.id, '2025-07-15', 'b');
  upsertToday(db, userA.id, '2025-12-31', 'c');
  upsertToday(db, userA.id, '2026-02-10', 'd');

  const rows = listYear(db, userA.id, 2025);
  assert.deepEqual(
    rows.map((row) => row.entry_date),
    ['2025-01-01', '2025-07-15', '2025-12-31'],
  );
  assert.ok(rows.every((row) => row.body.length > 0));
  assert.deepEqual(completedDates(db, userA.id, 2025), [
    '2025-01-01',
    '2025-07-15',
    '2025-12-31',
  ]);
  assert.deepEqual(completedDates(db, userA.id, 2024), ['2024-12-31']);
  assert.deepEqual(listYear(db, userA.id, 2030), []);
  assert.deepEqual(completedDates(db, userA.id, 2030), []);
  db.close();
});

test('distinctYears devuelve los años con entradas, asc; vacío sin entradas', () => {
  const { db, userA, userB } = freshDb();
  assert.deepEqual(distinctYears(db, userA.id), []);
  upsertToday(db, userA.id, '2024-12-31', 'x');
  upsertToday(db, userA.id, '2025-01-01', 'y');
  upsertToday(db, userA.id, '2026-05-05', 'z');
  assert.deepEqual(distinctYears(db, userA.id), [2024, 2025, 2026]);
  assert.deepEqual(distinctYears(db, userB.id), []); // isolation applies here too
  db.close();
});

test('deleteByDate borra solo la fila usuario+fecha y devuelve false si no existe', () => {
  const { db, userA, userB } = freshDb();
  upsertToday(db, userA.id, '2026-03-14', 'mía');
  upsertToday(db, userA.id, '2026-03-15', 'otra');

  assert.equal(deleteByDate(db, userB.id, '2026-03-14'), false); // B cannot touch A's
  assert.equal(exists(db, userA.id, '2026-03-14'), true);

  assert.equal(deleteByDate(db, userA.id, '2026-03-14'), true);
  assert.equal(exists(db, userA.id, '2026-03-14'), false);
  assert.equal(getByDate(db, userA.id, '2026-03-14'), null);
  assert.equal(deleteByDate(db, userA.id, '2026-03-14'), false); // already gone
  assert.equal(getByDate(db, userA.id, '2026-03-15').body, 'otra'); // sibling intact
  db.close();
});

test('aislamiento: el usuario B jamás ve filas de A', () => {
  const { db, userA, userB } = freshDb();
  upsertToday(db, userA.id, '2026-03-14', 'secreta de A');

  assert.equal(getByDate(db, userB.id, '2026-03-14'), null);
  assert.equal(exists(db, userB.id, '2026-03-14'), false);
  assert.deepEqual(listYear(db, userB.id, 2026), []);
  assert.deepEqual(completedDates(db, userB.id, 2026), []);

  // B writes their own entry for the same date: UNIQUE is per user+date, so
  // two users can be completed on the same day.
  const rowB = upsertToday(db, userB.id, '2026-03-14', 'propia de B');
  assert.equal(rowB.edit_count, 1);
  assert.equal(countEntries(db), 2);
  assert.equal(getByDate(db, userB.id, '2026-03-14').body, 'propia de B');
  assert.equal(getByDate(db, userA.id, '2026-03-14').body, 'secreta de A');
  assert.deepEqual(completedDates(db, userB.id, 2026), ['2026-03-14']);
  assert.deepEqual(completedDates(db, userA.id, 2026), ['2026-03-14']);
  db.close();
});