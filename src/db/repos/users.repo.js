// users repository (doc 04 §5). The db handle is the first argument so tests
// can inject their in-memory database (createTestDb); services never build
// SQL on their own.

// Same convention as every timestamp column: ISO 8601 UTC with 'Z' (doc 04 §1).
const nowIsoUtc = () => new Date().toISOString();

const COLUMNS = 'id, google_sub, email, name, picture_url, created_at, last_login_at';

const UPSERT_FROM_GOOGLE = `
  INSERT INTO users (google_sub, email, name, picture_url, created_at, last_login_at)
  VALUES (@google_sub, @email, @name, @picture_url, @now, @now)
  ON CONFLICT (google_sub) DO UPDATE SET
    email         = excluded.email,
    name          = excluded.name,
    picture_url   = excluded.picture_url,
    last_login_at = excluded.last_login_at
  RETURNING ${COLUMNS}`;

/**
 * Creates the user on first login (created_at = now UTC, doc 03 §1
 * registeredOn) or refreshes the profile and last_login_at on later logins.
 * google_sub is the stable key; created_at is never touched once set
 * (doc 04 §5).
 */
export function upsertFromGoogle(db, googleProfile) {
  const now = nowIsoUtc();
  return db.prepare(UPSERT_FROM_GOOGLE).get({
    google_sub: googleProfile.google_sub,
    email: googleProfile.email,
    name: googleProfile.name,
    picture_url: googleProfile.picture_url ?? null,
    now,
  });
}

/** Returns the full user row, or null when the id does not exist. */
export function findById(db, id) {
  const row = db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id);
  return row ?? null;
}