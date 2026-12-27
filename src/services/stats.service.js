// stats.service.js — exact definitions of doc 03 §5. Everything is computed
// on demand from the completed dates of the active year; no aggregate tables
// in v1. `ini = max(YYYY-01-01, registeredOn)`: pre-registration days are
// neutral — they never count and never sink the percentage.

import { config } from '../config.js';
import { addDays, appToday, clockFrom, daysBetweenInclusive, isBefore, maxDate } from '../lib/tz.js';
import { completedDates } from '../db/repos/stats.repo.js';
import * as usersRepo from '../db/repos/users.repo.js';

/** registeredOn = Madrid date of the UTC created_at (doc 03 §1). */
function registeredOn(db, userId, tz) {
  const user = usersRepo.findById(db, userId);
  return user ? appToday(new Date(user.created_at), tz) : null;
}

/**
 * Stats contract (doc 05 §3): { todayCompleted, streakCurrent, streakBest,
 * year: { completed, elapsed, percent } }. Nulls are impossible: a missing
 * user (never reachable behind F5's session) and a future registration both
 * collapse to all zeroes.
 */
export function getStats(db, userId, now = new Date(), tz = config.appTimezone) {
  const today = appToday(clockFrom(now)(), tz);
  const activeYear = Number(today.slice(0, 4));
  const registered = registeredOn(db, userId, tz);

  if (registered === null || isBefore(today, registered)) {
    return {
      todayCompleted: false,
      streakCurrent: 0,
      streakBest: 0,
      year: { completed: 0, elapsed: 0, percent: 0 },
    };
  }

  const ini = maxDate(`${activeYear}-01-01`, registered);
  const elapsed = daysBetweenInclusive(ini, today);

  // Active year only, and exactly [ini, today]: pre-registration days out,
  // future-dated rows (impossible via API, possible in a seeded db) out too.
  const set = new Set(
    completedDates(db, userId, activeYear).filter((d) => d >= ini && d <= today),
  );

  const todayCompleted = set.has(today);

  // Current streak: ends today (if completed) or yesterday; cut by the first
  // hole and never crossing ini (doc 03 §5).
  let streakCurrent = 0;
  let cursor = todayCompleted ? today : addDays(today, -1);
  while (cursor >= ini && set.has(cursor)) {
    streakCurrent += 1;
    cursor = addDays(cursor, -1);
  }

  // Best streak: longest run inside [ini, today] of the active year; the
  // year scoping keeps it from leaking into December of the previous year.
  let streakBest = 0;
  let run = 0;
  let prev = null;
  for (const d of set) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > streakBest) {
      streakBest = run;
    }
    prev = d;
  }

  const completed = set.size;
  const percent = elapsed > 0 ? Math.round((completed / elapsed) * 1000) / 10 : 0;

  return { todayCompleted, streakCurrent, streakBest, year: { completed, elapsed, percent } };
}