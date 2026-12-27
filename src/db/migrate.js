import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { config } from '../config.js';
import { getDb } from './client.js';

// Migration runner (doc 04 §4): files in migrations/ sorted lexicographically,
// each applied inside its own transaction and recorded in schema_migrations.
// Running it again is always safe — already-applied files are skipped.

const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

// Bootstrap table: the runner must know the applied state BEFORE any file
// exists, so it guarantees schema_migrations itself (same shape as 001).
const ENSURE_SCHEMA_MIGRATIONS = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );
`;

// Same convention as every timestamp column: ISO 8601 UTC with 'Z' (doc 04 §1).
const nowIsoUtc = () => new Date().toISOString();

function ensureSchemaMigrations(db) {
  db.exec(ENSURE_SCHEMA_MIGRATIONS);
}

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort() // lexicographic order == application order (doc 04 §4)
    .map((name) => ({
      name,
      sql: readFileSync(join(MIGRATIONS_DIR, name), 'utf8'),
    }));
}

function appliedRows(db) {
  return db.prepare('SELECT name, applied_at FROM schema_migrations ORDER BY id ASC').all();
}

/**
 * Applies every pending migration, each inside its own transaction, and
 * records it in schema_migrations. Returns the names applied in this run
 * (empty array when there was nothing to do → idempotent).
 */
export function runMigrations(db) {
  ensureSchemaMigrations(db);
  const files = migrationFiles();
  const applied = new Set(appliedRows(db).map((row) => row.name));

  // A recorded migration that vanished from migrations/ means history was
  // edited: refuse to run instead of silently diverging.
  for (const name of applied) {
    if (!files.some((file) => file.name === name)) {
      throw new Error(`Migración aplicada pero ausente en migrations/: ${name}`);
    }
  }

  const pending = files.filter((file) => !applied.has(file.name));
  const insert = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');
  const applyOne = db.transaction((file) => {
    db.exec(file.sql);
    insert.run(file.name, nowIsoUtc());
  });

  for (const file of pending) {
    applyOne.immediate(file); // BEGIN IMMEDIATE: never a half-applied migration.
  }
  return pending.map((file) => file.name);
}

/**
 * Distinguishes applied from pending migrations (backing for
 * `npm run migrate:status`).
 */
export function migrationStatus(db) {
  ensureSchemaMigrations(db);
  const applied = appliedRows(db);
  const appliedNames = new Set(applied.map((row) => row.name));
  const pending = migrationFiles()
    .map((file) => file.name)
    .filter((name) => !appliedNames.has(name));
  return { applied, pending };
}

// --- CLI: npm run migrate | npm run migrate:status --------------------------------

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

function printStatus(db) {
  const { applied, pending } = migrationStatus(db);
  console.log(`[migrate:status] base de datos: ${config.dbPath}`);
  console.log(`[migrate:status] aplicadas (${applied.length}):`);
  if (applied.length === 0) {
    console.log('  (ninguna)');
  }
  for (const row of applied) {
    console.log(`  - ${row.name} (aplicada el ${row.applied_at})`);
  }
  console.log(`[migrate:status] pendientes (${pending.length}):`);
  if (pending.length === 0) {
    console.log('  (ninguna)');
  }
  for (const name of pending) {
    console.log(`  - ${name}`);
  }
}

function applyPending(db) {
  const applied = runMigrations(db);
  if (applied.length === 0) {
    console.log('[migrate] No hay migraciones pendientes. Base de datos al dia.');
  } else {
    for (const name of applied) {
      console.log(`[migrate] Aplicada: ${name}`);
    }
    console.log(`[migrate] ${applied.length} migracion(es) aplicada(s) sobre ${config.dbPath}`);
  }
}

function main() {
  const command = process.argv[2];
  if (command !== undefined && command !== '--status' && command !== 'status') {
    console.error('[migrate] Uso: npm run migrate | npm run migrate:status');
    process.exitCode = 1;
    return;
  }
  const db = getDb();
  try {
    if (command === undefined) {
      applyPending(db);
    } else {
      printStatus(db);
    }
  } catch (err) {
    console.error(`[migrate] ERROR: ${err.message}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

if (isMainModule()) {
  main();
}