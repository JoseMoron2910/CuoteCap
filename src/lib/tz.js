// Active-day helper (doc 03 §2). Node ships full-ICU, so Intl solves DST
// transitions (23h/25h days) with no extra code. Phase 3 adds the pure
// ISO-date arithmetic that both services build upon.

import { config } from '../config.js';

const MS_PER_DAY = 24 * 3600 * 1000;

/**
 * Returns the active day ("today") as an ISO date string (YYYY-MM-DD) for
 * the given timezone. The 'en-CA' locale renders exactly that shape.
 */
export function appToday(now = new Date(), tz = config.appTimezone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Milliseconds until the next day boundary (doc 03 §2): binary search of the
 * instant in [now, now+50h] (24 iterations, ~10 ms precision) where appToday
 * changes. Search invariants — `lo` always stays inside the current day and
 * `hi` is already inside the next one — so the result is guaranteed to be
 * positive and to land on a different day.
 */
export function msUntilNextDay(now = new Date(), tz = config.appTimezone) {
  const start = now.getTime();
  const today = appToday(now, tz);
  let lo = start; // appToday(lo) === today
  let hi = start + 50 * 3600 * 1000; // appToday(hi) !== today (>= 2 boundaries away)
  for (let i = 0; i < 24; i += 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (appToday(new Date(mid), tz) === today) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi - start;
}

/**
 * Normalizes the `now` argument accepted by every domain function: a Date
 * freezes one deterministic instant, a function is a live/scriptable clock,
 * and omission reads the wall clock on every call — the day-rollover
 * re-verifications of doc 03 §3 need those fresh reads to be real.
 * Clock functions must return a Date.
 */
export function clockFrom(now) {
  if (typeof now === 'function') {
    return now;
  }
  return now === undefined ? () => new Date() : () => now;
}

// entry_date is plain ISO 'YYYY-MM-DD': day arithmetic works on the calendar
// (UTC math), never on wall-clock instants — capsule days have no hour.

function toUtcMs(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(utcMs) {
  return new Date(utcMs).toISOString().slice(0, 10);
}

/** ISO date shifted by `days` (negative goes back). */
export function addDays(isoDate, days) {
  return fromUtcMs(toUtcMs(isoDate) + days * MS_PER_DAY);
}

/** Strict a < b over ISO dates (lexicographic == chronological). */
export function isBefore(a, b) {
  return a < b;
}

/** The later of two ISO dates (either one when equal). */
export function maxDate(a, b) {
  return a > b ? a : b;
}

/** Inclusive day count between two ISO dates (e.g. 2027-03-01..03-17 → 17). */
export function daysBetweenInclusive(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / MS_PER_DAY) + 1;
}
