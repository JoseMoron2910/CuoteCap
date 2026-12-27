// stats repository (doc 04 §5): in v1 all stats are computed on top of
// completedDates + the streak/percentage math that lives in stats.service.js
// (phase 3, doc 03 §5). Only trivial SQL aggregation helpers belong here.

export { completedDates } from './entries.repo.js';

/**
 * Trivial aggregation (doc 03 §5): how many completed days the user has in
 * [fromDate, toDate] — e.g. % of year needs a range that starts at
 * registeredOn instead of January 1st.
 */
export function countCompletedBetween(db, userId, fromDate, toDate) {
  const row = db
    .prepare(
      'SELECT COUNT(*) AS completed FROM entries WHERE user_id = ? AND entry_date BETWEEN ? AND ?',
    )
    .get(userId, fromDate, toDate);
  return row.completed;
}