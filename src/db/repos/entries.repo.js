// entries repository (doc 04 §5). EVERY query is scoped by user_id: user
// isolation is structural, not accidental (doc 04 §6). The db handle is the
// first argument so tests can inject their in-memory database (createTestDb);
// services never build SQL on their own.

// Same convention as every timestamp column: ISO 8601 UTC with 'Z' (doc 04 §1).
const nowIsoUtc = () => new Date().toISOString();

const COLUMNS = 'id, user_id, entry_date, body, created_at, updated_at, edit_count';

const UPSERT = `
  INSERT INTO entries (user_id, entry_date, body, created_at, updated_at, edit_count)
  VALUES (@user_id, @entry_date, @body, @now, @now, 1)
  ON CONFLICT (user_id, entry_date) DO UPDATE SET
    body       = excluded.body,
    updated_at = excluded.updated_at,
    edit_count = entries.edit_count + 1`;

/**
 * Raw upsert for callers that already own the transaction (phase 3, doc 02 §6):
 * capsule.service computes `today` INSIDE its own BEGIN IMMEDIATE and calls
 * this from within it. No transaction is opened here; `nowIso` is the
 * writing instant as ISO 8601 UTC. Returns the resulting row.
 */
export function upsertWithinTransaction(db, userId, date, body, nowIso) {
  db.prepare(UPSERT).run({ user_id: userId, entry_date: date, body, now: nowIso });
  return db
    .prepare(`SELECT ${COLUMNS} FROM entries WHERE user_id = ? AND entry_date = ?`)
    .get(userId, date);
}

/**
 * Creates or updates the entry of `date` for `userId` (doc 04 §5, doc 03 §3).
 * The whole write runs inside BEGIN IMMEDIATE so phase 3 can add the
 * day-rollover re-check inside the same transaction. Updating touches
 * updated_at and increments edit_count; created_at stays untouched.
 * Enforcing "date == today" is the service's job (phase 3), not the repo's.
 * Returns the resulting row.
 */
export function upsertToday(db, userId, date, body) {
  const now = nowIsoUtc();
  const upsert = db.transaction(() =>
    upsertWithinTransaction(db, userId, date, body, now),
  );
  return upsert.immediate();
}

/** The entry row for user+date, or null when the user has none for that day. */
export function getByDate(db, userId, date) {
  const row = db
    .prepare(`SELECT ${COLUMNS} FROM entries WHERE user_id = ? AND entry_date = ?`)
    .get(userId, date);
  return row ?? null;
}

// entry_date is TEXT ISO 'YYYY-MM-DD', so a year range is a string range and
// the UNIQUE(user_id, entry_date) index covers it (doc 04 §3).
function yearRange(year) {
  return [`${year}-01-01`, `${year}-12-31`];
}

/** All entries of the user within the year, ascending by date (doc 04 §5). */
export function listYear(db, userId, year) {
  const [from, to] = yearRange(year);
  return db
    .prepare(
      `SELECT ${COLUMNS} FROM entries
       WHERE user_id = ? AND entry_date BETWEEN ? AND ?
       ORDER BY entry_date ASC`,
    )
    .all(userId, from, to);
}

/** Ascending list of completed dates ('YYYY-MM-DD') within the year (doc 04 §5). */
export function completedDates(db, userId, year) {
  const [from, to] = yearRange(year);
  return db
    .prepare(
      'SELECT entry_date FROM entries WHERE user_id = ? AND entry_date BETWEEN ? AND ? ORDER BY entry_date ASC',
    )
    .all(userId, from, to)
    .map((row) => row.entry_date);
}

/** Whether the user has an entry for the given date. */
export function exists(db, userId, date) {
  const row = db
    .prepare('SELECT 1 FROM entries WHERE user_id = ? AND entry_date = ?')
    .get(userId, date);
  return row !== undefined;
}

/** Deletes the user's entry for the date; true when a row was removed. */
export function deleteByDate(db, userId, date) {
  const info = db
    .prepare('DELETE FROM entries WHERE user_id = ? AND entry_date = ?')
    .run(userId, date);
  return info.changes > 0;
}

/** Ascending years in which the user has at least one entry (empty → []). */
export function distinctYears(db, userId) {
  return db
    .prepare(
      'SELECT DISTINCT substr(entry_date, 1, 4) AS year FROM entries WHERE user_id = ? ORDER BY year ASC',
    )
    .all(userId)
    .map((row) => Number(row.year));
}