import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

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
const { runMigrations, migrationStatus } = await import('../../src/db/migrate.js');

// Table list excluding SQLite's internal bookkeeping (sqlite_sequence is
// created automatically by AUTOINCREMENT and is not part of the DDL).
function tableNames(db) {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => row.name);
}

function columnNames(db, table) {
  return db.pragma(`table_info(${table})`).map((col) => col.name);
}

// Full structural fingerprint: table set plus row counts.
function snapshot(db) {
  const tables = tableNames(db);
  const counts = {};
  for (const table of tables) {
    counts[table] = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  }
  return { tables, counts };
}

test('001-init.sql crea exactamente las tablas y columnas del doc 04 §2', () => {
  const db = createTestDb();
  assert.deepEqual(tableNames(db), ['entries', 'schema_migrations', 'users']);
  assert.deepEqual(columnNames(db, 'users'), [
    'id',
    'google_sub',
    'email',
    'name',
    'picture_url',
    'created_at',
    'last_login_at',
  ]);
  assert.deepEqual(columnNames(db, 'entries'), [
    'id',
    'user_id',
    'entry_date',
    'body',
    'created_at',
    'updated_at',
    'edit_count',
  ]);
  assert.deepEqual(columnNames(db, 'schema_migrations'), ['id', 'name', 'applied_at']);
  db.close();
});

test('aplicar migraciones dos veces = exactamente las mismas tablas (idempotente)', () => {
  const db = createTestDb();
  const before = snapshot(db);
  const applied = runMigrations(db); // second application must be a no-op
  assert.deepEqual(applied, []);
  assert.deepEqual(snapshot(db), before);
  db.close();
});

test('migrationStatus distingue aplicadas de pendientes y registra applied_at', () => {
  const raw = new Database(':memory:'); // pristine: nothing applied yet
  const empty = migrationStatus(raw);
  assert.deepEqual(empty.applied, []);
  assert.deepEqual(empty.pending, ['001-init.sql']);
  raw.close();

  const db = createTestDb();
  const status = migrationStatus(db);
  assert.deepEqual(
    status.applied.map((row) => row.name),
    ['001-init.sql'],
  );
  assert.match(status.applied[0].applied_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(status.pending, []);
  db.close();
});

test('createTestDb aplica los pragmas obligatorios (doc 04 §1)', () => {
  const db = createTestDb();
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1); // ON
  assert.equal(db.pragma('busy_timeout', { simple: true }), 5000);
  assert.equal(db.pragma('synchronous', { simple: true }), 1); // NORMAL
  // :memory: databases keep journal_mode 'memory' (WAL is meaningless there);
  // the real file is checked with `npm run migrate` (journal_mode=wal).
  assert.equal(db.pragma('journal_mode', { simple: true }), 'memory');
  db.close();
});

test('foreign_keys ON y el CHECK de body se aplican de verdad', () => {
  const db = createTestDb();
  const user = db
    .prepare(
      "INSERT INTO users (google_sub, email, name, created_at) VALUES ('sub-x', 'x@example.test', 'X', '2026-01-01T00:00:00.000Z')",
    )
    .run();

  assert.throws(
    () =>
      db
        .prepare(
          'INSERT INTO entries (user_id, entry_date, body, created_at, updated_at) VALUES (999999, ?, ?, ?, ?)',
        )
        .run('2026-01-01', 'huérfana', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
    /FOREIGN KEY/,
  );

  assert.throws(
    () =>
      db
        .prepare(
          'INSERT INTO entries (user_id, entry_date, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(
          user.lastInsertRowid,
          '2026-01-01',
          '   ',
          '2026-01-01T00:00:00.000Z',
          '2026-01-01T00:00:00.000Z',
        ),
    /CHECK/,
  );

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entries').get().n, 0);
  db.close();
});