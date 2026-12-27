// Sessions (doc 02 §2, doc 04 §1): express-session with a SQLite store
// (connect-sqlite3) in data/sessions.sqlite — a disposable file that is
// deliberately left out of backups (doc 04 §8: re-login is acceptable).
// The 30-day lifetime is SLIDING on both ends: `rolling: true` re-issues the
// cookie on every response and connect-sqlite3's touch() moves the store row's
// `expired` column forward in lockstep.

import { mkdirSync } from 'node:fs';

import session from 'express-session';
import connectSqlite3 from 'connect-sqlite3';

import { config } from '../config.js';

const SQLiteStore = connectSqlite3(session);

/** Thirty days in milliseconds (doc 05 §1: sliding cookie lifetime). */
export const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const isHttpsBaseUrl = (baseUrl) => new URL(baseUrl).protocol === 'https:';

/**
 * Options for express-session (prompt-04 task 2). Pure factory with config as
 * its default input so tests can assert the cookie/store contract exactly
 * without a running server.
 */
export function sessionOptions({ secret = config.sessionSecret, baseUrl = config.baseUrl, store } = {}) {
  return {
    name: 'cuotecap_sid',
    secret,
    resave: false,
    saveUninitialized: false,
    rolling: true, // sliding sessions: the 30-day countdown restarts on every response
    store,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttpsBaseUrl(baseUrl), // Secure only when served over https
      maxAge: SESSION_MAX_AGE_MS,
    },
  };
}

/**
 * Splits a sessions file path into connect-sqlite3's { dir, db } options: the
 * store composes them back as `<dir>/<db>` with forward slashes on every
 * platform. ':memory:' stays whole (in-process store for tests).
 */
export function sqliteStoreOptions(sessionsPath) {
  if (sessionsPath.includes(':memory:')) {
    return { dir: '', db: ':memory:' };
  }
  const normalized = sessionsPath.replaceAll('\\', '/');
  const slash = normalized.lastIndexOf('/');
  return { dir: normalized.slice(0, slash), db: normalized.slice(slash + 1) };
}

/**
 * Session middleware bound to its own SQLiteStore. Each app instance gets an
 * isolated store (tests pass ':memory:', production passes data/sessions.sqlite).
 */
export function createSessionMiddleware(sessionsPath = config.sessionsPath) {
  const { dir, db } = sqliteStoreOptions(sessionsPath);
  if (db !== ':memory:') {
    // A fresh clone has no data/ yet: sqlite could not open the file otherwise.
    mkdirSync(dir || '.', { recursive: true });
  }
  return session({ ...sessionOptions(), store: new SQLiteStore({ dir, db }) });
}