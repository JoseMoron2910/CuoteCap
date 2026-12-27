import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

import { config } from '../config.js';
import { runMigrations } from './migrate.js';

// SQLite access point (doc 02 §3, doc 04 §1). better-sqlite3 is synchronous:
// a single connection per process is enough, and under WAL readers never
// block the writer.

// Mandatory pragmas (doc 04 §1). In-memory databases simply stay in 'memory'
// journal mode when WAL is requested: no error, just ignored.
const PRAGMAS = [
  'journal_mode = WAL',
  'foreign_keys = ON',
  'busy_timeout = 5000',
  'synchronous = NORMAL',
];

function openDatabase(file) {
  const db = new Database(file);
  for (const pragma of PRAGMAS) {
    db.pragma(pragma);
  }
  return db;
}

let singleton = null;

/**
 * Singleton connection to the real database (data/cuotecap.db). The data
 * directory is created on first use; it is never versioned (doc 02 §3).
 */
export function getDb() {
  if (!singleton) {
    mkdirSync(dirname(config.dbPath), { recursive: true });
    singleton = openDatabase(config.dbPath);
  }
  return singleton;
}

/**
 * Test factory (doc 04 §4): a fresh in-memory database with all migrations
 * applied. Tests never touch data/ — each one gets its own isolated db.
 */
export function createTestDb() {
  const db = openDatabase(':memory:');
  runMigrations(db);
  return db;
}