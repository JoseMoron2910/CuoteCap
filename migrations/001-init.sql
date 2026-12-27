-- 001-init.sql — Esquema inicial de CuoteCap (docs/04-modelo-de-datos.md §2).
-- entry_date es TEXT ISO 'YYYY-MM-DD' (orden lexicográfico == cronológico).
-- created_at/updated_at son TEXT ISO 8601 UTC con 'Z'.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub    TEXT NOT NULL UNIQUE,   -- subject estable de Google (nunca el email como clave)
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  picture_url   TEXT,
  created_at    TEXT NOT NULL,          -- UTC; define registeredOn (doc 03 §1)
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date TEXT    NOT NULL,          -- YYYY-MM-DD (día CÁPSULA, en APP_TIMEZONE)
  body       TEXT    NOT NULL CHECK (length(trim(body)) > 0),
  created_at TEXT    NOT NULL,          -- UTC ISO 8601
  updated_at TEXT    NOT NULL,          -- UTC ISO 8601
  edit_count INTEGER NOT NULL DEFAULT 1,
  UNIQUE (user_id, entry_date)          -- R1: una frase por usuario y día
);

-- Nota (doc 04 §2): no hay tabla capsules; el año de una cápsula es el
-- prefijo de entry_date y su estado es función del reloj (doc 03 §4).
-- El UNIQUE(user_id, entry_date) crea el único índice de v1 (doc 04 §3).